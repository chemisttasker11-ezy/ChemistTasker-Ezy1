use std::{
    collections::BTreeMap,
    fs,
    io::ErrorKind,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant},
};

use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use ed25519_dalek::{Signer, SigningKey};
use keyring::{Entry, Error as KeyringError};
use rand_core::{OsRng, RngCore};
use reqwest::StatusCode;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

const KEYRING_SERVICE: &str = "com.chemisttasker.kiosk";
const PROTOCOL_VERSION: i64 = 1;
static SECRET_INIT_LOCK: Mutex<()> = Mutex::new(());
static PAIRING_STATE_LOCK: Mutex<()> = Mutex::new(());
const PAIRING_CHANGED: &str = "The kiosk pairing changed while this request was running.";
const DEVICE_REVOKED: &str = "KIOSK_REVOKED: This kiosk registration has been revoked.";

struct RuntimeState {
    boot_session_id: String,
    boot_started: Instant,
    sync_lock: tokio::sync::Mutex<()>,
    capture_lock: tokio::sync::Mutex<()>,
    pairing_flight: PairingFlight,
}

#[derive(Default)]
struct PairingFlight(AtomicBool);

struct PairingReservation<'a>(&'a AtomicBool);

impl PairingFlight {
    fn reserve(&self) -> Result<PairingReservation<'_>, String> {
        self.0
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .map(|_| PairingReservation(&self.0))
            .map_err(|_| "Pairing is already in progress. Wait for it to finish before retrying.".to_string())
    }
}

impl Drop for PairingReservation<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

#[derive(Serialize)]
struct DeviceIdentity {
    public_signing_key: String,
    paired: bool,
    installation_id: Option<String>,
    pharmacy_id: Option<i64>,
    pharmacy_name: Option<String>,
    pharmacy_timezone: Option<String>,
}

#[derive(Serialize)]
struct LocalEventReceipt {
    event_id: String,
    device_seq: i64,
    event_hash: String,
    queued: bool,
    captured_at: String,
}

#[derive(Serialize)]
struct OfflinePinReceipt {
    action: String,
    worker_id: i64,
    worker_name: String,
    event: LocalEventReceipt,
    recovered: bool,
}

#[derive(Deserialize)]
struct PairResponse {
    installation_id: String,
    device_token: String,
    pharmacy_id: i64,
    pharmacy_name: String,
    #[serde(default, deserialize_with = "deserialize_pharmacy_timezone")]
    pharmacy_timezone: PharmacyTimezoneUpdate,
    server_time: String,
    max_offline_hours: i64,
}

#[derive(Deserialize)]
struct EnrollmentResponse {
    worker_id: i64,
    worker_name: String,
    pharmacy_id: i64,
    is_clocked_in: bool,
    is_on_break: bool,
    verified_at: String,
    offline_valid_until: String,
    #[serde(default)]
    credential_generation: String,
    #[serde(default)]
    supports_signed_credential_generation: bool,
    #[serde(default)]
    extended_offline_valid_until: Option<String>,
}

#[derive(Deserialize)]
struct ConfigResponse {
    device_id: String,
    #[serde(default)]
    pharmacy_id: Option<i64>,
    #[serde(default, deserialize_with = "deserialize_pharmacy_timezone")]
    pharmacy_timezone: PharmacyTimezoneUpdate,
    server_time: String,
    max_offline_hours: i64,
    #[serde(default)]
    offline_extension_enabled: bool,
}

// Only the authenticated, matching server response can update this display metadata.
#[derive(Default)]
enum PharmacyTimezoneUpdate {
    #[default]
    Preserve,
    Clear,
    Set(String),
}

impl PharmacyTimezoneUpdate {
    fn replacement(&self) -> Option<Option<&str>> {
        match self {
            Self::Preserve => None,
            Self::Clear => Some(None),
            Self::Set(value) => Some(Some(value.as_str())),
        }
    }
}

fn deserialize_pharmacy_timezone<'de, D>(deserializer: D) -> Result<PharmacyTimezoneUpdate, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let value = Value::deserialize(deserializer)?;
    Ok(match value {
        Value::Null => PharmacyTimezoneUpdate::Clear,
        // The server resolves the actual IANA ID. Reject malformed labels
        // without making an additive field break pairing or sync.
        Value::String(zone)
            if !zone.is_empty()
                && zone.len() <= 255
                && zone.split('/').all(|part| {
                    !part.is_empty()
                        && part != "."
                        && part != ".."
                        && part.bytes().all(|c| {
                            c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'+' | b'.')
                        })
                }) => PharmacyTimezoneUpdate::Set(zone),
        _ => PharmacyTimezoneUpdate::Preserve,
    })
}

#[derive(Deserialize, Serialize)]
struct KioskQrResponse {
    qr_token: String,
    expires_at: String,
    pharmacy_id: i64,
    pharmacy_name: String,
    refresh_interval_seconds: i64,
}

#[derive(Deserialize, Serialize)]
struct SyncResponse {
    device_id: String,
    acknowledged_through: i64,
    server_time: String,
    results: Vec<Value>,
    #[serde(default)]
    max_offline_hours: Option<i64>,
    #[serde(default, skip_serializing)]
    pharmacy_id: Option<i64>,
    #[serde(default, skip_serializing)]
    offline_extension_enabled: bool,
    #[serde(default)]
    device_revoked: bool,
}

fn storage_scope() -> &'static str {
    if cfg!(debug_assertions) {
        "development"
    } else if option_env!("KIOSK_BUILD_PROFILE") == Some("acceptance") {
        "acceptance"
    } else {
        "production"
    }
}

fn keyring_entry(account: &str) -> Result<Entry, String> {
    let environment = storage_scope();
    Entry::new(KEYRING_SERVICE, &format!("{environment}:{account}"))
        .map_err(|error| error.to_string())
}

fn load_secret(account: &str) -> Result<Option<Vec<u8>>, String> {
    let entry = keyring_entry(account)?;
    match entry.get_password() {
        Ok(encoded) => BASE64
            .decode(encoded)
            .map(Some)
            .map_err(|error| format!("Stored {account} is corrupt: {error}")),
        Err(KeyringError::NoEntry) => Ok(None),
        Err(error) => Err(format!(
            "Secure storage is unavailable for {account}: {error}"
        )),
    }
}

fn load_or_initialize_secret(
    account: &str,
    bytes: usize,
    may_initialize: bool,
) -> Result<Vec<u8>, String> {
    let _guard = SECRET_INIT_LOCK
        .lock()
        .map_err(|_| "Secure-storage initialization lock is poisoned".to_string())?;
    if let Some(secret) = load_secret(account)? {
        return Ok(secret);
    }
    if !may_initialize {
        return Err(format!(
            "RECOVERY_REQUIRED: {account} is missing for existing kiosk data"
        ));
    }
    let mut secret = vec![0_u8; bytes];
    OsRng.fill_bytes(&mut secret);
    keyring_entry(account)?
        .set_password(&BASE64.encode(&secret))
        .map_err(|error| error.to_string())?;
    Ok(secret)
}

fn table_has_rows(connection: &Connection, table: &str) -> Result<bool, String> {
    connection
        .query_row(
            &format!("SELECT EXISTS(SELECT 1 FROM {table} LIMIT 1)"),
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())
}

fn signing_key(connection: &Connection) -> Result<SigningKey, String> {
    let may_initialize = !table_has_rows(connection, "device_config")?;
    signing_key_from_secret(load_or_initialize_secret("device-signing-key", 32, may_initialize)?)
}

fn signing_key_from_secret(bytes: Vec<u8>) -> Result<SigningKey, String> {
    let seed: [u8; 32] = bytes
        .try_into()
        .map_err(|_| "Stored signing key has an invalid length".to_string())?;
    Ok(SigningKey::from_bytes(&seed))
}

fn open_database(app: &AppHandle) -> Result<Connection, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    // Development installations historically used the root directory.
    let directory = if cfg!(debug_assertions) {
        directory
    } else {
        directory.join(storage_scope())
    };
    fs::create_dir_all(&directory).map_err(|error| error.to_string())?;
    let database_path = directory.join("kiosk.db");
    let database_key = load_or_initialize_secret("database-key", 32, !database_path.exists())?;
    let mut connection = Connection::open(database_path).map_err(|error| error.to_string())?;
    connection
        .execute_batch(&format!(
            "PRAGMA key = \"x'{}'\"; PRAGMA cipher_memory_security = ON; PRAGMA foreign_keys = ON;",
            hex::encode(database_key)
        ))
        .map_err(|error| error.to_string())?;
    let cipher_version: String = connection
        .query_row("PRAGMA cipher_version", [], |row| row.get(0))
        .map_err(|error| format!("SQLCipher is required but unavailable: {error}"))?;
    if cipher_version.trim().is_empty() {
        return Err("SQLCipher is required but reported no version".to_string());
    }
    connection
        .query_row("SELECT COUNT(*) FROM sqlite_master", [], |row| {
            row.get::<_, i64>(0)
        })
        .map_err(|error| format!("Encrypted kiosk database could not be opened: {error}"))?;
    initialize_local_schema(&mut connection)?;
    Ok(connection)
}

fn initialize_local_schema(connection: &mut Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "
            CREATE TABLE IF NOT EXISTS device_config (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                installation_id TEXT NOT NULL,
                pharmacy_id INTEGER NOT NULL,
                pharmacy_name TEXT NOT NULL,
                api_base_url TEXT NOT NULL,
                app_version TEXT NOT NULL,
                pharmacy_timezone TEXT
            );
            CREATE TABLE IF NOT EXISTS local_state (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS attendance_event (
                event_id TEXT PRIMARY KEY,
                local_request_id TEXT,
                device_seq INTEGER NOT NULL UNIQUE,
                payload_json TEXT NOT NULL,
                event_hash TEXT NOT NULL,
                signature TEXT NOT NULL,
                sync_status TEXT NOT NULL DEFAULT 'PENDING',
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sync_receipt (
                device_seq INTEGER PRIMARY KEY,
                event_id TEXT,
                result_json TEXT,
                acknowledged_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS clock_anchor (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                server_utc TEXT NOT NULL,
                boot_session_id TEXT NOT NULL,
                monotonic_elapsed_ms INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS dashboard_guard (
                singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
                pin_hash TEXT NOT NULL,
                failed_attempts INTEGER NOT NULL DEFAULT 0,
                locked_until TEXT
            );
            CREATE TABLE IF NOT EXISTS worker_credential (
                employee_id INTEGER PRIMARY KEY,
                identifier TEXT NOT NULL UNIQUE,
                display_name TEXT NOT NULL,
                pin_hash TEXT NOT NULL,
                failed_attempts INTEGER NOT NULL DEFAULT 0,
                locked_until TEXT,
                enrolled_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS worker_local_state (
                employee_id INTEGER PRIMARY KEY,
                is_clocked_in INTEGER NOT NULL DEFAULT 0,
                is_on_break INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS capture_request (
                request_id TEXT PRIMARY KEY,
                identifier_hash TEXT NOT NULL,
                requested_action TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'PREPARED',
                employee_id INTEGER,
                event_id TEXT,
                created_at TEXT NOT NULL,
                completed_at TEXT
            );
            CREATE TABLE IF NOT EXISTS local_schema_migration (
                version INTEGER PRIMARY KEY,
                applied_at TEXT NOT NULL
            );
            ",
        )
        .map_err(|error| error.to_string())?;
    ensure_pharmacy_timezone_column(connection)?;
    ensure_column(&connection, "sync_receipt", "event_id", "TEXT")?;
    ensure_column(&connection, "sync_receipt", "result_json", "TEXT")?;
    ensure_column(&connection, "attendance_event", "local_request_id", "TEXT")?;
    ensure_column(
        &connection,
        "worker_local_state",
        "is_on_break",
        "INTEGER NOT NULL DEFAULT 0",
    )?;
    ensure_column(
        &connection,
        "worker_credential",
        "server_verified_at",
        "TEXT",
    )?;
    ensure_column(
        &connection,
        "worker_credential",
        "offline_valid_until",
        "TEXT",
    )?;
    ensure_column(
        &connection,
        "worker_credential",
        "credential_generation",
        "TEXT",
    )?;
    ensure_column(
        &connection,
        "worker_credential",
        "supports_signed_credential_generation",
        "INTEGER NOT NULL DEFAULT 0",
    )?;
    ensure_column(
        &connection,
        "worker_local_state",
        "needs_reconciliation",
        "INTEGER NOT NULL DEFAULT 0",
    )?;
    connection
        .execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS attendance_event_local_request
             ON attendance_event(local_request_id) WHERE local_request_id IS NOT NULL",
            [],
        )
        .map_err(|error| error.to_string())?;
    migrate_local_schema(connection)
}

fn migrate_local_schema(connection: &mut Connection) -> Result<(), String> {
    let transaction = connection
        .transaction()
        .map_err(|error| error.to_string())?;
    let applied: bool = transaction
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM local_schema_migration WHERE version = 1)",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if !applied {
        // Kiosk 3 had no receipt-confirmed state. Preserve duplicate historical
        // committed requests as evidence rather than making startup fail.
        transaction
            .execute(
                "UPDATE capture_request SET status = 'LEGACY_COMMITTED'
                 WHERE status = 'COMMITTED' AND (identifier_hash, requested_action) IN (
                   SELECT identifier_hash, requested_action FROM capture_request
                   WHERE status = 'COMMITTED'
                   GROUP BY identifier_hash, requested_action HAVING COUNT(*) > 1
                 )",
                [],
            )
            .map_err(|error| error.to_string())?;
        transaction
            .execute_batch(
                "DROP INDEX IF EXISTS capture_request_pending_lookup;
                 CREATE UNIQUE INDEX capture_request_pending_lookup
                 ON capture_request(identifier_hash, requested_action)
                 WHERE status IN ('PREPARED', 'COMMITTED');",
            )
            .map_err(|error| error.to_string())?;
        transaction
            .execute(
                "INSERT INTO local_schema_migration(version, applied_at) VALUES (1, ?1)",
                [Utc::now().to_rfc3339()],
            )
            .map_err(|error| error.to_string())?;
    }
    transaction.commit().map_err(|error| error.to_string())
}

fn capture_identifier_hash(identifier: &str) -> String {
    hex::encode(Sha256::digest(identifier.trim().to_lowercase().as_bytes()))
}

#[tauri::command]
async fn prepare_capture_request(
    app: AppHandle,
    runtime: State<'_, RuntimeState>,
    identifier: String,
    requested_action: String,
) -> Result<String, String> {
    let _guard = runtime.capture_lock.lock().await;
    let connection = open_database(&app)?;
    prepare_capture_request_from(&connection, &identifier, &requested_action)
}

fn prepare_capture_request_from(
    connection: &Connection,
    identifier: &str,
    requested_action: &str,
) -> Result<String, String> {
    if identifier.trim().is_empty()
        || !["CLOCK_IN", "CLOCK_OUT", "BREAK_START", "BREAK_END"].contains(&requested_action)
    {
        return Err("A worker identifier and attendance action are required".to_string());
    }
    let hash = capture_identifier_hash(identifier);
    if let Some(request_id) = connection
        .query_row(
            "SELECT request_id FROM capture_request
             WHERE identifier_hash = ?1 AND requested_action = ?2
               AND status IN ('PREPARED', 'COMMITTED')
             ORDER BY created_at DESC LIMIT 1",
            params![hash, requested_action],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|error| error.to_string())?
    {
        return Ok(request_id);
    }
    let request_id = Uuid::new_v4().to_string();
    connection
        .execute(
            "INSERT INTO capture_request
             (request_id, identifier_hash, requested_action, created_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![request_id, hash, requested_action, Utc::now().to_rfc3339()],
        )
        .map_err(|error| error.to_string())?;
    Ok(request_id)
}

#[tauri::command]
fn confirm_capture_receipt(
    app: AppHandle,
    request_id: String,
    event_id: String,
) -> Result<(), String> {
    let connection = open_database(&app)?;
    let status: Option<String> = connection
        .query_row(
            "SELECT status FROM capture_request WHERE request_id = ?1 AND event_id = ?2",
            params![request_id, event_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    if status.as_deref() == Some("COMMITTED") {
        connection
            .execute(
                "UPDATE capture_request SET status = 'RECEIPT_CONFIRMED' WHERE request_id = ?1",
                [request_id],
            )
            .map_err(|error| error.to_string())?;
    } else if status.as_deref() != Some("RECEIPT_CONFIRMED") {
        return Err("Capture receipt could not be confirmed".to_string());
    }
    Ok(())
}

fn has_pharmacy_timezone_column(connection: &Connection) -> Result<bool, String> {
    connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('device_config') WHERE name = 'pharmacy_timezone')",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())
}

fn install_pharmacy_timezone_column(connection: &mut Connection) -> Result<(), String> {
    // Startup sync and a status call may both have seen the legacy schema.
    // Acquire a write reservation before rechecking so ALTER runs only once.
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    ensure_column(&transaction, "device_config", "pharmacy_timezone", "TEXT")?;
    transaction.commit().map_err(|error| error.to_string())
}

fn ensure_pharmacy_timezone_column(connection: &mut Connection) -> Result<(), String> {
    if has_pharmacy_timezone_column(connection)? {
        return Ok(());
    }
    install_pharmacy_timezone_column(connection)
}

fn ensure_column(
    connection: &Connection,
    table: &str,
    column: &str,
    definition: &str,
) -> Result<(), String> {
    let mut statement = connection
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(|error| error.to_string())?;
    let names = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?;
    for name in names {
        if name.map_err(|error| error.to_string())? == column {
            return Ok(());
        }
    }
    connection
        .execute(
            &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
            [],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn config_value(connection: &Connection, key: &str) -> Result<Option<String>, String> {
    connection
        .query_row(
            "SELECT value FROM local_state WHERE key = ?1",
            [key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())
}

fn set_config_value(connection: &Connection, key: &str, value: &str) -> Result<(), String> {
    connection
        .execute(
            "INSERT INTO local_state(key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn mark_device_revoked(connection: &Connection) -> Result<(), String> {
    set_config_value(connection, "device_revoked", "1")?;
    clear_worker_extensions(connection)?;
    // A known revocation cannot be undone for this pairing's extra mode.
    // Existing disconnect/re-pair cleanup removes this local marker.
    set_config_value(connection, "offline_extension_revoked", "1")
}

// Total elapsed time from successful online verification, not extra lease hours.
const MAX_EXTENDED_OFFLINE_HOURS: i64 = 72;
const EXTRA_OFFLINE_UNAVAILABLE: &str = "Extended offline attendance is unavailable. Reconnect to verify the kiosk and worker.";

fn clear_worker_extensions(connection: &Connection) -> Result<(), String> {
    connection
        .execute("DELETE FROM local_state WHERE key GLOB 'extended_offline_worker:*'", [])
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn parse_expiry(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value).ok().map(|value| value.with_timezone(&Utc))
}

fn remember_extension_policy(
    connection: &Connection,
    observed_at: &str,
    enabled: bool,
) -> Result<bool, String> {
    let observed = parse_expiry(observed_at).ok_or_else(|| EXTRA_OFFLINE_UNAVAILABLE.to_string())?;
    let previous = config_value(connection, "offline_extension_policy_at")?
        .as_deref().and_then(parse_expiry);
    let revoked = config_value(connection, "offline_extension_revoked")?.as_deref() == Some("1");
    let enabled = enabled && !revoked;
    let mut disabled_at = config_value(connection, "offline_extension_disabled_at")?
        .as_deref().and_then(parse_expiry);
    // Remember the newest negative observation independently: a delayed
    // worker grant must not cross an intervening opt-out even when the site
    // has subsequently enabled the feature again.
    if !enabled && disabled_at.is_none_or(|disabled| disabled < observed) {
        set_config_value(connection, "offline_extension_disabled_at", observed_at)?;
        disabled_at = Some(observed);
    }
    if previous.is_none_or(|previous| previous < observed || previous == observed && !enabled) {
        if !enabled {
            clear_worker_extensions(connection)?;
        }
        set_config_value(connection, "offline_extension_policy_at", observed_at)?;
        set_config_value(connection, "offline_extension_enabled", if enabled { "1" } else { "0" })?;
    }
    let currently_enabled = config_value(connection, "offline_extension_enabled")?.as_deref() == Some("1");
    Ok(enabled && currently_enabled && disabled_at.is_none_or(|disabled| disabled < observed))
}

fn remember_bound_extension_policy(
    connection: &Connection,
    pairing: &KioskPairing,
    response_pharmacy_id: Option<i64>,
    observed_at: &str,
    enabled: bool,
) -> Result<bool, String> {
    let matching_site = response_pharmacy_id == Some(pairing.pharmacy_id);
    if enabled && !matching_site {
        // An affirmative result outside the current site can never carry an
        // extension. Suspend extra privileges without touching normal limits.
        clear_worker_extensions(connection)?;
        set_config_value(connection, "offline_extension_enabled", "0")?;
    }
    remember_extension_policy(connection, observed_at, enabled && matching_site)
}

fn remember_sync_extension_policy(
    connection: &Connection,
    pairing: &KioskPairing,
    receipt: &SyncResponse,
) -> Result<(), String> {
    if receipt.max_offline_hours.is_some() || receipt.offline_extension_enabled {
        // A positive advertisement without its ordinary authenticated device
        // policy is incomplete. Do not let it preserve an extra cached lease.
        let site = receipt.max_offline_hours.and(receipt.pharmacy_id);
        remember_bound_extension_policy(connection, pairing, site, &receipt.server_time,
                                        receipt.offline_extension_enabled)?;
    }
    Ok(())
}

fn fixed_extension_expiry(
    issued_at: &str,
    normal_until: &str,
    extended_until: &str,
) -> Option<DateTime<Utc>> {
    let issued = parse_expiry(issued_at)?;
    let normal = parse_expiry(normal_until)?;
    let extended = parse_expiry(extended_until)?;
    let ceiling = issued.checked_add_signed(ChronoDuration::hours(MAX_EXTENDED_OFFLINE_HOURS))?;
    (issued < normal && normal < extended && extended <= ceiling).then_some(extended)
}

#[derive(Deserialize, Serialize)]
struct WorkerExtension {
    installation_id: String,
    pharmacy_id: i64,
    pairing_generation: Option<String>,
    credential_generation: String,
    issued_at: String,
    extended_until: String,
}

fn worker_extension_key(worker_id: i64) -> String {
    format!("extended_offline_worker:{worker_id}")
}

fn worker_extension_denial_key(worker_id: i64) -> String {
    format!("extended_offline_denied:{worker_id}")
}

fn remember_worker_extension(
    connection: &Connection,
    pairing: &KioskPairing,
    enrollment: &EnrollmentResponse,
) -> Result<(), String> {
    let eligible = enrollment.extended_offline_valid_until.as_deref().filter(|expiry| {
        fixed_extension_expiry(&enrollment.verified_at, &enrollment.offline_valid_until, expiry).is_some()
    });
    let enabled = remember_extension_policy(connection, &enrollment.verified_at, eligible.is_some())?;
    let key = worker_extension_key(enrollment.worker_id);
    let issued = parse_expiry(&enrollment.verified_at).ok_or_else(|| EXTRA_OFFLINE_UNAVAILABLE.to_string())?;
    let newer_grant = config_value(connection, &key)?.and_then(|raw| {
        serde_json::from_str::<WorkerExtension>(&raw).ok()
    }).and_then(|grant| parse_expiry(&grant.issued_at)).is_some_and(|existing| existing > issued);
    if newer_grant {
        return Ok(());
    }
    let denied = config_value(connection, &worker_extension_denial_key(enrollment.worker_id))?
        .as_deref().and_then(parse_expiry).is_some_and(|denied| denied >= issued);
    if let Some(extended_until) = eligible.filter(|_| enabled && !denied) {
        let grant = WorkerExtension {
            installation_id: pairing.installation_id.clone(),
            pharmacy_id: pairing.pharmacy_id,
            pairing_generation: pairing.generation.clone(),
            credential_generation: enrollment.credential_generation.clone(),
            issued_at: enrollment.verified_at.clone(),
            extended_until: extended_until.to_string(),
        };
        set_config_value(connection, &key, &serde_json::to_string(&grant).map_err(|error| error.to_string())?)?;
    } else {
        connection.execute("DELETE FROM local_state WHERE key = ?1", [key])
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

fn extended_time(wall: DateTime<Utc>, trusted: Option<DateTime<Utc>>) -> Option<DateTime<Utc>> {
    let trusted = trusted?;
    // Mirror the existing ingest drift tolerance, but do not let the less
    // advanced of the two clocks extend this additional window.
    ((wall - trusted).abs() <= ChronoDuration::minutes(5)).then_some(wall.max(trusted))
}

fn allow_worker_extension(
    connection: &Connection,
    pairing: &KioskPairing,
    worker_id: i64,
    credential_generation: Option<&str>,
    verified_at: Option<&str>,
    normal_until: Option<&str>,
    now: DateTime<Utc>,
) -> Result<(), String> {
    let key = worker_extension_key(worker_id);
    let missing = || EXTRA_OFFLINE_UNAVAILABLE.to_string();
    let grant: WorkerExtension = serde_json::from_str(&config_value(connection, &key)?.ok_or_else(missing)?)
        .map_err(|_| missing())?;
    if grant.installation_id != pairing.installation_id || grant.pharmacy_id != pairing.pharmacy_id
        || grant.pairing_generation != pairing.generation
        || Some(grant.credential_generation.as_str()) != credential_generation
        || grant.credential_generation.is_empty()
    {
        return Err(missing());
    }
    let verified_at = verified_at.ok_or_else(missing)?;
    let issued = parse_expiry(verified_at).ok_or_else(missing)?;
    if parse_expiry(&grant.issued_at) != Some(issued) {
        return Err(missing());
    }
    for key in ["offline_extension_disabled_at".to_string(), worker_extension_denial_key(worker_id)] {
        if config_value(connection, &key)?.as_deref().and_then(parse_expiry)
            .is_some_and(|denied| denied >= issued)
        {
            return Err(missing());
        }
    }
    let expiry = fixed_extension_expiry(verified_at, normal_until.ok_or_else(missing)?, &grant.extended_until)
        .ok_or_else(missing)?;
    if now < issued || now >= expiry {
        return Err(missing());
    }
    Ok(())
}

fn refresh_device_authorization(
    connection: &Connection,
    server_time: &str,
    max_offline_hours: i64,
) -> Result<(), String> {
    require_not_revoked(connection)?;
    if max_offline_hours <= 0 {
        return Err("Kiosk offline authorization policy is invalid".to_string());
    }
    let verified = DateTime::parse_from_rfc3339(server_time)
        .map_err(|_| "Server authorization timestamp is invalid".to_string())?
        .with_timezone(&Utc);
    let valid_until = verified + ChronoDuration::hours(max_offline_hours);
    set_config_value(connection, "device_authorized_until", &valid_until.to_rfc3339())?;
    set_config_value(connection, "device_revoked", "0")
}

fn refresh_device_authorization_until(
    connection: &Connection,
    valid_until: &str,
) -> Result<(), String> {
    require_not_revoked(connection)?;
    let parsed = DateTime::parse_from_rfc3339(valid_until)
        .map_err(|_| "Device authorization expiry is invalid".to_string())?
        .with_timezone(&Utc);
    set_config_value(connection, "device_authorized_until", &parsed.to_rfc3339())?;
    set_config_value(connection, "device_revoked", "0")
}

fn require_not_revoked(connection: &Connection) -> Result<(), String> {
    if config_value(connection, "device_revoked")?.as_deref() == Some("1") {
        return Err(DEVICE_REVOKED.to_string());
    }
    Ok(())
}

fn ensure_device_offline_authorized(connection: &Connection) -> Result<(), String> {
    require_not_revoked(connection)?;
    let valid_until = config_value(connection, "device_authorized_until")?
        .ok_or_else(|| "Kiosk authorization expired; reconnect before recording offline attendance.".to_string())?;
    let parsed = DateTime::parse_from_rfc3339(&valid_until)
        .map_err(|_| "Stored kiosk authorization is invalid".to_string())?
        .with_timezone(&Utc);
    if parsed <= Utc::now() {
        return Err("Kiosk authorization expired; reconnect before recording offline attendance.".to_string());
    }
    Ok(())
}

fn pending_event_count(connection: &Connection) -> Result<i64, String> {
    connection
        .query_row(
            "SELECT COUNT(*) FROM attendance_event WHERE sync_status = 'PENDING'",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())
}

fn delete_keyring_credential(account: &str) -> Result<(), String> {
    match keyring_entry(account)?.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(error) => Err(format!("Could not clear secure {account}: {error}")),
    }
}

const PAIRING_CLEANUP_PENDING: &str = "pairing_cleanup_pending";
const PAIRING_CREDENTIALS: [&str; 4] = [
    "device-token",
    "device-signing-key",
    "worker-pin-pepper",
    "dashboard-pin-pepper",
];

// The caller holds the pairing lock and SQLite write transaction. A failed
// or interrupted keyring deletion leaves committed cleanup work for retry.
fn complete_pairing_cleanup(
    connection: &Connection,
    mut delete: impl FnMut(&str) -> Result<(), String>,
) -> Result<(), String> {
    if config_value(connection, PAIRING_CLEANUP_PENDING)?.as_deref() != Some("1") {
        return Ok(());
    }
    if table_has_rows(connection, "device_config")? {
        return Err("RECOVERY_REQUIRED: Kiosk pairing cleanup needs review.".to_string());
    }
    for account in PAIRING_CREDENTIALS {
        delete(account)?;
    }
    connection
        .execute("DELETE FROM local_state WHERE key = ?1", [PAIRING_CLEANUP_PENDING])
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn finish_pairing_cleanup(connection: &mut Connection) -> Result<(), String> {
    if config_value(connection, PAIRING_CLEANUP_PENDING)?.as_deref() != Some("1") {
        return Ok(());
    }
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    complete_pairing_cleanup(&transaction, delete_keyring_credential)?;
    transaction.commit().map_err(|error| error.to_string())
}

fn commit_pairing_with_token(
    read: impl FnOnce() -> Result<Option<String>, String>,
    mut write: impl FnMut(Option<&str>) -> Result<(), String>,
    commit: impl FnOnce() -> Result<(), String>,
    new_token: &str,
) -> Result<(), String> {
    // SQLite and the OS keyring cannot share a transaction. Keep the previous
    // entry until the SQL transaction commits, and compensate on a reported
    // failure. A process exit in between leaves the original pending attempt
    // in SQLite so normal same-attempt server recovery can supply the token.
    let previous = read()?;
    if let Err(error) = write(Some(new_token)).and_then(|_| commit()) {
        if write(previous.as_deref()).is_err() {
            return Err("RECOVERY_REQUIRED: Could not restore the kiosk credential after setup failed. Retry the same pairing attempt.".to_string());
        }
        return Err(error);
    }
    Ok(())
}

fn sorted_json(value: Value) -> Value {
    match value {
        Value::Object(map) => {
            let sorted: BTreeMap<String, Value> = map
                .into_iter()
                .map(|(key, child)| (key, sorted_json(child)))
                .collect();
            Value::Object(sorted.into_iter().collect())
        }
        Value::Array(items) => Value::Array(items.into_iter().map(sorted_json).collect()),
        scalar => scalar,
    }
}

fn canonical_json(value: Value) -> Result<String, String> {
    serde_json::to_string(&sorted_json(value)).map_err(|error| error.to_string())
}

fn validated_api_base_url(value: &str) -> Result<String, String> {
    let parsed = reqwest::Url::parse(value).map_err(|_| "Kiosk API URL is invalid".to_string())?;
    let local_development = parsed.scheme() == "http"
        && matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "::1"));
    if parsed.scheme() != "https" && !local_development {
        return Err("Kiosk API must use HTTPS outside local development".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Kiosk API URL must not contain credentials".to_string());
    }
    let trimmed = value.trim_end_matches('/');
    if !trimmed.ends_with("/api/v1") {
        return Err("Kiosk API URL must use the canonical /api/v1 root".to_string());
    }
    Ok(trimmed.to_string())
}

fn kiosk_api_url(base: &str, suffix: &str) -> Result<String, String> {
    let canonical = validated_api_base_url(base)?;
    Ok(format!(
        "{}/{}",
        canonical.trim_end_matches('/'),
        suffix.trim_start_matches('/')
    ))
}

fn restricted_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|error| error.to_string())
}

#[derive(PartialEq, Eq)]
struct KioskPairing {
    api_base_url: String,
    app_version: String,
    installation_id: String,
    pharmacy_id: i64,
    generation: Option<String>,
}

fn current_pairing(connection: &Connection) -> Result<Option<KioskPairing>, String> {
    connection
        .query_row(
            "SELECT api_base_url, app_version, installation_id, pharmacy_id,
                    (SELECT value FROM local_state WHERE key = 'pairing_generation')
             FROM device_config WHERE singleton = 1",
            [],
            |row| Ok(KioskPairing {
                api_base_url: row.get(0)?,
                app_version: row.get(1)?,
                installation_id: row.get(2)?,
                pharmacy_id: row.get(3)?,
                generation: row.get(4)?,
            }),
        )
        .optional()
        .map_err(|error| error.to_string())
}

fn require_current_pairing(
    connection: &Connection,
    expected: &KioskPairing,
) -> Result<(), String> {
    if current_pairing(connection)?.as_ref() != Some(expected) {
        return Err(PAIRING_CHANGED.to_string());
    }
    Ok(())
}

fn pairing_state_guard() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    PAIRING_STATE_LOCK.lock().map_err(|error| error.to_string())
}

fn matching_pairing_token(connection: &Connection, expected: &KioskPairing) -> Result<String, String> {
    require_current_pairing(connection, expected)?;
    keyring_entry("device-token")?
        .get_password()
        .map_err(|error| format!("Device credential is unavailable: {error}"))
}

fn pairing_request_token(connection: &Connection, expected: &KioskPairing) -> Result<String, String> {
    // Snapshot and credential must still refer to the same pairing. Never hold
    // the in-process credential lock while a network request is outstanding.
    let _guard = pairing_state_guard()?;
    matching_pairing_token(connection, expected)
}

fn current_pairing_transaction<'a>(
    connection: &'a mut Connection,
    expected: &KioskPairing,
) -> Result<rusqlite::Transaction<'a>, String> {
    // Reserve the writer before checking: no re-pair may interleave between
    // the identity check and the local changes that apply this response.
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    require_current_pairing(&transaction, expected)?;
    Ok(transaction)
}

fn revoke_current_pairing(
    connection: &mut Connection,
    expected: &KioskPairing,
) -> Result<(), String> {
    let transaction = current_pairing_transaction(connection, expected)?;
    mark_device_revoked(&transaction)?;
    transaction.commit().map_err(|error| error.to_string())
}

fn ensure_pending_pairing_attempt(
    connection: &Connection,
    code: &str,
    attempt_id: &str,
) -> Result<(), String> {
    if config_value(connection, "pairing_code_pending")?.as_deref() != Some(code)
        || config_value(connection, "pairing_attempt_id")?.as_deref() != Some(attempt_id)
        || table_has_rows(connection, "dashboard_guard")?
    {
        return Err(PAIRING_CHANGED.to_string());
    }
    Ok(())
}

fn pairing_material_fingerprint(key: &SigningKey, dashboard_pepper: &[u8]) -> [u8; 32] {
    let mut digest = Sha256::new();
    digest.update(b"chemisttasker:kiosk-local-pairing-material:v1");
    digest.update(key.verifying_key().as_bytes());
    digest.update(dashboard_pepper);
    digest.finalize().into()
}

fn pairing_wire_identity(
    key: &SigningKey,
    attempt_id: &str,
    normalized_code: &str,
) -> (String, String) {
    let message = format!("chemisttasker:kiosk-pair-recovery:v1|{attempt_id}|{normalized_code}");
    (
        BASE64.encode(key.verifying_key().as_bytes()),
        BASE64.encode(key.sign(message.as_bytes()).to_bytes()),
    )
}

fn require_pairing_material(
    expected: &[u8; 32],
    key: &SigningKey,
    pepper: &[u8],
) -> Result<(), String> {
    if &pairing_material_fingerprint(key, pepper) != expected {
        return Err(PAIRING_CHANGED.to_string());
    }
    Ok(())
}

type StoredDeviceIdentity = (String, i64, String, Option<String>);

fn stored_device_identity(connection: &Connection) -> Result<Option<StoredDeviceIdentity>, String> {
    connection
        .query_row(
            "SELECT installation_id, pharmacy_id, pharmacy_name, pharmacy_timezone
             FROM device_config WHERE singleton = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()
        .map_err(|error| error.to_string())
}

fn store_pairing_configuration(
    connection: &Connection,
    paired: &PairResponse,
    api_base_url: &str,
    app_version: &str,
) -> Result<(), String> {
    let zone = paired.pharmacy_timezone.replacement();
    connection
        .execute(
            "INSERT OR REPLACE INTO device_config
             (singleton, installation_id, pharmacy_id, pharmacy_name, api_base_url, app_version, pharmacy_timezone)
             VALUES (1, ?1, ?2, ?3, ?4, ?5, CASE WHEN ?6 THEN ?7 ELSE
               (SELECT pharmacy_timezone FROM device_config
                WHERE singleton = 1 AND installation_id = ?1 AND pharmacy_id = ?2) END)",
            params![
                paired.installation_id,
                paired.pharmacy_id,
                paired.pharmacy_name,
                api_base_url,
                app_version,
                zone.is_some(),
                zone.flatten(),
            ],
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn remember_config_pharmacy_timezone(
    connection: &Connection,
    installation_id: &str,
    pharmacy_id: i64,
    refreshed: &ConfigResponse,
) -> Result<(), String> {
    if !refreshed.device_id.eq_ignore_ascii_case(installation_id)
        || refreshed.pharmacy_id != Some(pharmacy_id)
    {
        return Ok(());
    }
    let Some(zone) = refreshed.pharmacy_timezone.replacement() else {
        return Ok(());
    };
    // The request may finish after disconnection and re-pairing. The active
    // row must still be the installation and pharmacy captured before await.
    connection
        .execute(
            "UPDATE device_config SET pharmacy_timezone = ?1
             WHERE singleton = 1 AND installation_id = ?2 AND pharmacy_id = ?3",
            params![zone, installation_id, pharmacy_id],
        )
        .map(|_| ())
        .map_err(|error| error.to_string())
}

fn device_identity_from(connection: &Connection) -> Result<DeviceIdentity, String> {
    let config = stored_device_identity(connection)?;
    let public_key = BASE64.encode(signing_key(connection)?.verifying_key().as_bytes());
    Ok(match config {
        Some((installation_id, pharmacy_id, pharmacy_name, pharmacy_timezone)) => DeviceIdentity {
            public_signing_key: public_key,
            paired: true,
            installation_id: Some(installation_id),
            pharmacy_id: Some(pharmacy_id),
            pharmacy_name: Some(pharmacy_name),
            pharmacy_timezone,
        },
        None => DeviceIdentity {
            public_signing_key: public_key,
            paired: false,
            installation_id: None,
            pharmacy_id: None,
            pharmacy_name: None,
            pharmacy_timezone: None,
        },
    })
}

#[tauri::command]
fn kiosk_status(app: AppHandle) -> Result<DeviceIdentity, String> {
    let _guard = pairing_state_guard()?;
    let mut connection = open_database(&app)?;
    finish_pairing_cleanup(&mut connection)?;
    device_identity_from(&connection)
}

#[tauri::command]
async fn fetch_online_qr(app: AppHandle) -> Result<KioskQrResponse, String> {
    let mut connection = open_database(&app)?;
    let pairing = current_pairing(&connection)?
        .ok_or_else(|| "This kiosk has not been paired".to_string())?;
    require_not_revoked(&connection)?;
    let token = pairing_request_token(&connection, &pairing)?;
    let response = restricted_http_client()?
        .post(kiosk_api_url(&pairing.api_base_url, "attendance/kiosk/qr/")?)
        .header("X-Device-Token", token)
        .send()
        .await
        .map_err(|error| format!("QR is temporarily unavailable: {error}"))?;
    if response.status() == StatusCode::UNAUTHORIZED {
        revoke_current_pairing(&mut connection, &pairing)?;
        return Err("KIOSK_REVOKED: This kiosk is inactive or revoked.".to_string());
    }
    if !response.status().is_success() {
        return Err(response
            .text()
            .await
            .unwrap_or_else(|_| "QR is temporarily unavailable.".to_string()));
    }
    let qr: KioskQrResponse = response.json().await.map_err(|error| error.to_string())?;
    require_current_pairing(&connection, &pairing)?;
    require_not_revoked(&connection)?;
    if qr.pharmacy_id != pairing.pharmacy_id {
        return Err("QR response belongs to a different pharmacy".to_string());
    }
    Ok(qr)
}

#[tauri::command]
async fn pair_device(
    app: AppHandle,
    runtime: State<'_, RuntimeState>,
    pairing_code: String,
    device_name: String,
    api_base_url: String,
    app_version: String,
    dashboard_pin: String,
) -> Result<DeviceIdentity, String> {
    if dashboard_pin.len() < 6
        || !dashboard_pin
            .chars()
            .all(|character| character.is_ascii_digit())
    {
        return Err("Dashboard PIN must contain at least six digits".to_string());
    }
    let api_base_url = validated_api_base_url(&api_base_url)?;
    // A second Pair command must not reissue a server token while this command
    // is still using the response. This is only a nonblocking reservation;
    // credential guards and database transactions still end before the await.
    let _flight = runtime.pairing_flight.reserve()?;
    let mut connection = open_database(&app)?;
    let normalized_pairing_code = pairing_code.trim().replace(' ', "").replace('-', "");
    let (client_attempt_id, public_signing_key, proof_signature, pepper, material_fingerprint) = {
        let _guard = pairing_state_guard()?;
        let transaction = connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|error| error.to_string())?;
        if table_has_rows(&transaction, "dashboard_guard")? {
            return Err("Dashboard PIN is already configured for this installation".to_string());
        }
        complete_pairing_cleanup(&transaction, delete_keyring_credential)?;
        let existing_code = config_value(&transaction, "pairing_code_pending")?.unwrap_or_default();
        let attempt_id = if existing_code == normalized_pairing_code {
            config_value(&transaction, "pairing_attempt_id")?
                .filter(|value| Uuid::parse_str(value).is_ok())
                .unwrap_or_else(|| Uuid::new_v4().to_string())
        } else {
            Uuid::new_v4().to_string()
        };
        let signing_key = signing_key(&transaction)?;
        let pepper = load_or_initialize_secret("dashboard-pin-pepper", 32, true)?;
        let fingerprint = pairing_material_fingerprint(&signing_key, &pepper);
        let (public_key, proof) = pairing_wire_identity(&signing_key, &attempt_id, &normalized_pairing_code);
        set_config_value(&transaction, "pairing_code_pending", &normalized_pairing_code)?;
        set_config_value(&transaction, "pairing_attempt_id", &attempt_id)?;
        transaction.commit().map_err(|error| error.to_string())?;
        (attempt_id, public_key, proof, pepper, fingerprint)
    };
    // The CPU-intensive hash uses the exact captured pepper, outside the
    // pairing / database locks. The snapshot is checked again before commit.
    let salt = SaltString::generate(&mut OsRng);
    let dashboard_hash = Argon2::default()
        .hash_password(format!("{dashboard_pin}{}", BASE64.encode(pepper)).as_bytes(), &salt)
        .map_err(|error| error.to_string())?
        .to_string();
    let url = kiosk_api_url(&api_base_url, "attendance/kiosk/pairing/pair/")?;
    let response = restricted_http_client()?
        .post(url)
        .json(&json!({
            "pairing_code": pairing_code,
            "device_name": device_name,
            "public_signing_key": public_signing_key,
            "platform": std::env::consts::OS,
            "app_version": app_version,
            "client_attempt_id": client_attempt_id,
            "proof_signature": proof_signature,
        }))
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if response.status() != StatusCode::CREATED {
        return Err(response
            .text()
            .await
            .unwrap_or_else(|_| "Pairing failed".to_string()));
    }
    let paired: PairResponse = response.json().await.map_err(|error| error.to_string())?;
    let _guard = pairing_state_guard()?;
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| error.to_string())?;
    ensure_pending_pairing_attempt(&transaction, &normalized_pairing_code, &client_attempt_id)?;
    let current_key = signing_key_from_secret(load_or_initialize_secret("device-signing-key", 32, false)?)?;
    let current_pepper = load_or_initialize_secret("dashboard-pin-pepper", 32, false)?;
    require_pairing_material(&material_fingerprint, &current_key, &current_pepper)?;
    store_pairing_configuration(&transaction, &paired, &api_base_url, &app_version)?;
    // This is an opaque local revision, not a credential. Legacy pairings
    // have no revision until the next successful pairing.
    set_config_value(&transaction, "pairing_generation", &Uuid::new_v4().to_string())?;
    transaction
        .execute(
            "INSERT INTO dashboard_guard(singleton, pin_hash, failed_attempts, locked_until)
             VALUES (1, ?1, 0, NULL)",
            [dashboard_hash],
        )
        .map_err(|error| error.to_string())?;
    transaction
        .execute(
            "DELETE FROM local_state WHERE key IN ('pairing_code_pending', 'pairing_attempt_id')",
            [],
        )
        .map_err(|error| error.to_string())?;
    refresh_device_authorization(
        &transaction,
        &paired.server_time,
        paired.max_offline_hours,
    )?;
    let entry = keyring_entry("device-token")?;
    commit_pairing_with_token(
        || match entry.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(KeyringError::NoEntry) => Ok(None),
            Err(error) => Err(format!("Device credential is unavailable: {error}")),
        },
        |token| match token {
            Some(value) => entry.set_password(value).map_err(|error| error.to_string()),
            None => delete_keyring_credential("device-token"),
        },
        || transaction.commit().map_err(|error| error.to_string()),
        &paired.device_token,
    )?;
    device_identity_from(&connection)
}

fn trusted_time_estimate(
    connection: &Connection,
    runtime: &RuntimeState,
) -> Result<Option<String>, String> {
    let anchor: Option<(String, String, i64)> = connection
        .query_row(
            "SELECT server_utc, boot_session_id, monotonic_elapsed_ms FROM clock_anchor WHERE singleton = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let Some((server_utc, boot_id, anchor_elapsed)) = anchor else {
        return Ok(None);
    };
    if boot_id != runtime.boot_session_id {
        return Ok(None);
    }
    let parsed = DateTime::parse_from_rfc3339(&server_utc)
        .map_err(|error| error.to_string())?
        .with_timezone(&Utc);
    let current_elapsed = runtime.boot_started.elapsed().as_millis() as i64;
    if anchor_elapsed < 0 || current_elapsed < anchor_elapsed {
        return Ok(None);
    }
    Ok(Some(
        (parsed + ChronoDuration::milliseconds(current_elapsed - anchor_elapsed)).to_rfc3339(),
    ))
}

fn anchor_is_fresh(connection: &Connection, runtime: &RuntimeState) -> Result<bool, String> {
    let anchor: Option<(String, i64)> = connection
        .query_row(
            "SELECT boot_session_id, monotonic_elapsed_ms FROM clock_anchor WHERE singleton = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    Ok(anchor.is_some_and(|(boot_id, elapsed)| {
        boot_id == runtime.boot_session_id
            && runtime.boot_started.elapsed().as_millis() as i64 - elapsed
                < ChronoDuration::minutes(15).num_milliseconds()
    }))
}

fn extension_clock(
    connection: &Connection,
    runtime: &RuntimeState,
    pairing: &KioskPairing,
    wall: DateTime<Utc>,
) -> Result<DateTime<Utc>, String> {
    require_current_pairing(connection, pairing)?;
    if config_value(connection, "device_revoked")?.as_deref() == Some("1")
        || config_value(connection, "offline_extension_revoked")?.as_deref() == Some("1")
    {
        return Err(DEVICE_REVOKED.to_string());
    }
    let ordinary_expiry = config_value(connection, "device_authorized_until")?;
    if config_value(connection, "offline_extension_enabled")?.as_deref() != Some("1")
        || ordinary_expiry.as_deref().and_then(parse_expiry).is_none()
    {
        return Err(EXTRA_OFFLINE_UNAVAILABLE.to_string());
    }
    extended_time(wall, trusted_time_estimate(connection, runtime)?.as_deref().and_then(parse_expiry))
        .ok_or_else(|| EXTRA_OFFLINE_UNAVAILABLE.to_string())
}

fn verify_extension_for_queue(
    connection: &Connection,
    runtime: &RuntimeState,
    pairing: &KioskPairing,
    employee_id: i64,
    expected_generation: Option<&str>,
    wall: DateTime<Utc>,
) -> Result<(), String> {
    let now = extension_clock(connection, runtime, pairing, wall)?;
    let grant_baseline: (Option<String>, Option<String>, Option<String>) = connection.query_row(
        "SELECT credential_generation, server_verified_at, offline_valid_until
         FROM worker_credential WHERE employee_id = ?1",
        [employee_id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    ).map_err(|_| EXTRA_OFFLINE_UNAVAILABLE.to_string())?;
    if grant_baseline.0.as_deref() != expected_generation {
        return Err(EXTRA_OFFLINE_UNAVAILABLE.to_string());
    }
    let review = connection.query_row(
        "SELECT needs_reconciliation FROM worker_local_state WHERE employee_id = ?1",
        [employee_id], |row| row.get::<_, bool>(0),
    ).optional().map_err(|error| error.to_string())?.unwrap_or(false);
    if review {
        return Err("Local attendance state requires online reconciliation before another action".to_string());
    }
    allow_worker_extension(connection, pairing, employee_id, expected_generation,
                           grant_baseline.1.as_deref(), grant_baseline.2.as_deref(), now)
}

fn add_signed_credential_generation(payload: &mut Value, generation: Option<&str>, supported: bool) {
    if let Some(generation) = generation.filter(|value| supported && !value.is_empty()) {
        payload["credential_generation"] = json!(generation);
    }
}

fn record_attendance_internal(
    app: &AppHandle,
    runtime: &RuntimeState,
    employee_id: i64,
    shift_id: Option<i64>,
    event_type: String,
    local_request_id: String,
    break_kind: Option<String>,
    credential_generation: Option<&str>,
    supports_signed_credential_generation: bool,
    extension: Option<&KioskPairing>,
) -> Result<LocalEventReceipt, String> {
    if !["CLOCK_IN", "CLOCK_OUT", "BREAK_START", "BREAK_END"].contains(&event_type.as_str()) {
        return Err("Unsupported attendance event type".to_string());
    }
    if break_kind.as_deref().is_some_and(|kind| event_type != "BREAK_START" || !["PAID", "UNPAID"].contains(&kind)) {
        return Err("Choose PAID or UNPAID only when starting a break".to_string());
    }
    let worker_state = match event_type.as_str() {
        "CLOCK_IN" => Some((true, false)),
        "CLOCK_OUT" => Some((false, false)),
        "BREAK_START" => Some((true, true)),
        "BREAK_END" => Some((true, false)),
        _ => None,
    };
    let mut connection = open_database(app)?;
    let transaction = if let Some(pairing) = extension {
        current_pairing_transaction(&mut connection, pairing)?
    } else {
        connection.transaction_with_behavior(TransactionBehavior::Immediate).map_err(|error| error.to_string())?
    };
    // Recheck revocation at the durable queue write, not only before checking a PIN.
    require_not_revoked(&transaction)?;
    let extension_capture_time = if let Some(pairing) = extension {
        // Recheck opt-out, revocation and grant at the actual queue write,
        // under the same write reservation as the recorded file event.
        let wall = Utc::now();
        verify_extension_for_queue(&transaction, runtime, pairing, employee_id, credential_generation, wall)?;
        Some(wall)
    } else {
        None
    };
    let installation_id: String = transaction
        .query_row(
            "SELECT installation_id FROM device_config WHERE singleton = 1",
            [],
            |row| row.get(0),
        )
        .map_err(|_| "This kiosk has not been paired".to_string())?;
    let prepared: Option<String> = transaction
        .query_row(
            "SELECT requested_action FROM capture_request WHERE request_id = ?1",
            [&local_request_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    let Some(prepared_action) = prepared else {
        return Err("Attendance request was not prepared by this kiosk".to_string());
    };
    if prepared_action != event_type {
        return Err(
            "Local request identity conflicts with a different attendance action".to_string(),
        );
    }
    if let Some((event_id, sequence, payload_json, event_hash, sync_status, captured_at)) =
        transaction
            .query_row(
                "SELECT event_id, device_seq, payload_json, event_hash, sync_status, created_at
             FROM attendance_event WHERE local_request_id = ?1",
                [&local_request_id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                    ))
                },
            )
            .optional()
            .map_err(|error| error.to_string())?
    {
        let original: Value =
            serde_json::from_str(&payload_json).map_err(|error| error.to_string())?;
        if original.get("employee_id").and_then(Value::as_i64) != Some(employee_id)
            || original.get("event_type").and_then(Value::as_str) != Some(event_type.as_str())
            || original.get("break_kind").and_then(Value::as_str) != break_kind.as_deref()
        {
            return Err(
                "Local request identity conflicts with a different attendance action".to_string(),
            );
        }
        return Ok(LocalEventReceipt {
            event_id,
            device_seq: sequence,
            event_hash,
            queued: sync_status == "PENDING",
            captured_at,
        });
    }
    let sequence: i64 = config_value(&transaction, "device_sequence")?
        .unwrap_or_else(|| "0".to_string())
        .parse::<i64>()
        .map_err(|error| error.to_string())?
        + 1;
    let previous_hash = config_value(&transaction, "last_event_hash")?.unwrap_or_default();
    let monotonic_elapsed_ms = runtime.boot_started.elapsed().as_millis() as i64;
    let mut payload = json!({
        "protocol_version": PROTOCOL_VERSION,
        "event_id": Uuid::new_v4().to_string(),
        "device_id": installation_id,
        "device_seq": sequence,
        "employee_id": employee_id,
        "shift_id": shift_id,
        "event_type": event_type,
        "device_timestamp": extension_capture_time.unwrap_or_else(Utc::now).to_rfc3339(),
        "trusted_time_estimate": trusted_time_estimate(&transaction, runtime)?,
        "monotonic_elapsed_ms": monotonic_elapsed_ms,
        "boot_session_id": runtime.boot_session_id.clone(),
        "previous_event_hash": previous_hash,
    });
    if let Some(kind) = break_kind {
        payload["break_kind"] = json!(kind);
    }
    add_signed_credential_generation(&mut payload, credential_generation, supports_signed_credential_generation);
    let canonical = canonical_json(payload.clone())?;
    let event_hash = hex::encode(Sha256::digest(canonical.as_bytes()));
    let signature = BASE64.encode(
        signing_key(&transaction)?
            .sign(event_hash.as_bytes())
            .to_bytes(),
    );
    let event_id = payload["event_id"].as_str().unwrap_or_default().to_string();
    let captured_at = Utc::now().to_rfc3339();
    transaction
        .execute(
            "INSERT INTO attendance_event
             (event_id, local_request_id, device_seq, payload_json, event_hash, signature, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                event_id,
                local_request_id,
                sequence,
                canonical,
                event_hash,
                signature,
                captured_at
            ],
        )
        .map_err(|error| error.to_string())?;
    transaction
        .execute(
            "UPDATE capture_request SET status = 'COMMITTED', employee_id = ?1,
             event_id = ?2, completed_at = ?3 WHERE request_id = ?4 AND status = 'PREPARED'",
            params![
                employee_id,
                event_id,
                Utc::now().to_rfc3339(),
                local_request_id
            ],
        )
        .map_err(|error| error.to_string())?;
    set_config_value(&transaction, "device_sequence", &sequence.to_string())?;
    set_config_value(&transaction, "last_event_hash", &event_hash)?;
    if let Some((is_clocked_in, is_on_break)) = worker_state {
        transaction
            .execute(
                "INSERT INTO worker_local_state(employee_id, is_clocked_in, is_on_break, updated_at)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(employee_id) DO UPDATE SET
                    is_clocked_in = excluded.is_clocked_in,
                    is_on_break = excluded.is_on_break,
                    updated_at = excluded.updated_at",
                params![
                    employee_id,
                    is_clocked_in,
                    is_on_break,
                    Utc::now().to_rfc3339()
                ],
            )
            .map_err(|error| error.to_string())?;
    }
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(LocalEventReceipt {
        event_id,
        device_seq: sequence,
        event_hash,
        queued: true,
        captured_at,
    })
}

fn project_worker_state_with_unresolved_local_events(
    connection: &Connection,
    employee_id: i64,
    mut is_clocked_in: bool,
    mut is_on_break: bool,
) -> Result<(bool, bool), String> {
    let mut statement = connection
        .prepare(
            "SELECT payload_json FROM attendance_event
             WHERE sync_status IN ('PENDING', 'RECEIVED') ORDER BY device_seq",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|error| error.to_string())?;
    for row in rows {
        let payload: Value = serde_json::from_str(&row.map_err(|error| error.to_string())?)
            .map_err(|error| error.to_string())?;
        if payload.get("employee_id").and_then(Value::as_i64) != Some(employee_id) {
            continue;
        }
        match payload.get("event_type").and_then(Value::as_str) {
            Some("CLOCK_IN") => {
                is_clocked_in = true;
                is_on_break = false;
            }
            Some("CLOCK_OUT") => {
                is_clocked_in = false;
                is_on_break = false;
            }
            Some("BREAK_START") if is_clocked_in => {
                is_on_break = true;
            }
            Some("BREAK_END") => {
                is_on_break = false;
            }
            _ => {}
        }
    }
    Ok((is_clocked_in, is_on_break))
}

fn store_worker_credential(
    connection: &Connection,
    employee_id: i64,
    identifier: String,
    display_name: String,
    pin: String,
    is_clocked_in: bool,
    is_on_break: bool,
    server_verified_at: String,
    offline_valid_until: String,
    credential_generation: String,
    supports_signed_credential_generation: bool,
) -> Result<(), String> {
    if identifier.trim().is_empty() || pin.len() < 4 {
        return Err("A worker identifier and complete PIN are required".to_string());
    }
    DateTime::parse_from_rfc3339(&server_verified_at)
        .map_err(|_| "Enrollment verified_at is invalid".to_string())?;
    DateTime::parse_from_rfc3339(&offline_valid_until)
        .map_err(|_| "Enrollment offline_valid_until is invalid".to_string())?;
    let may_initialize = !table_has_rows(connection, "worker_credential")?;
    let pepper = BASE64.encode(load_or_initialize_secret(
        "worker-pin-pepper",
        32,
        may_initialize,
    )?);
    let salt = SaltString::generate(&mut OsRng);
    let hash = Argon2::default()
        .hash_password(format!("{pin}{pepper}").as_bytes(), &salt)
        .map_err(|error| error.to_string())?
        .to_string();
    connection
        .execute(
            "INSERT OR REPLACE INTO worker_credential
             (employee_id, identifier, display_name, pin_hash, failed_attempts, locked_until, enrolled_at,
              server_verified_at, offline_valid_until, credential_generation, supports_signed_credential_generation)
             VALUES (?1, ?2, ?3, ?4, 0, NULL, ?5, ?6, ?7, ?8, ?9)",
            params![
                employee_id,
                identifier.trim().to_lowercase(),
                display_name,
                hash,
                Utc::now().to_rfc3339(),
                server_verified_at,
                offline_valid_until,
                credential_generation,
                supports_signed_credential_generation,
            ],
        )
        .map_err(|error| error.to_string())?;
    let projected = project_worker_state_with_unresolved_local_events(
        connection,
        employee_id,
        is_clocked_in,
        is_on_break,
    )?;
    connection
        .execute(
            "INSERT INTO worker_local_state(employee_id, is_clocked_in, is_on_break, needs_reconciliation, updated_at)
             VALUES (?1, ?2, ?3, 0, ?4)
             ON CONFLICT(employee_id) DO UPDATE SET
                is_clocked_in = excluded.is_clocked_in,
                is_on_break = excluded.is_on_break,
                needs_reconciliation = 0,
                updated_at = excluded.updated_at",
            params![employee_id, projected.0, projected.1, Utc::now().to_rfc3339()],
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[derive(PartialEq, Eq)]
struct WorkerCredentialStamp {
    worker_id: i64,
    credential_generation: Option<String>,
    verified_at: Option<String>,
}

fn worker_credential_stamp(
    connection: &Connection,
    identifier: &str,
) -> Result<Option<WorkerCredentialStamp>, String> {
    connection.query_row(
        "SELECT employee_id, credential_generation, server_verified_at
         FROM worker_credential WHERE identifier = ?1",
        [identifier.trim().to_lowercase()],
        |row| Ok(WorkerCredentialStamp {
            worker_id: row.get(0)?, credential_generation: row.get(1)?, verified_at: row.get(2)?,
        }),
    ).optional().map_err(|error| error.to_string())
}

fn require_current_worker_enrollment(
    connection: &Connection,
    identifier: &str,
    enrollment: &EnrollmentResponse,
) -> Result<(), String> {
    let issued = parse_expiry(&enrollment.verified_at).ok_or_else(|| EXTRA_OFFLINE_UNAVAILABLE.to_string())?;
    let mut statement = connection.prepare(
        "SELECT employee_id, credential_generation, server_verified_at
         FROM worker_credential WHERE employee_id = ?1 OR identifier = ?2",
    ).map_err(|error| error.to_string())?;
    let matching = statement.query_map(params![enrollment.worker_id, identifier.trim().to_lowercase()], |row| {
        Ok(WorkerCredentialStamp {
            worker_id: row.get(0)?, credential_generation: row.get(1)?, verified_at: row.get(2)?,
        })
    }).map_err(|error| error.to_string())?;
    for row in matching {
        let current = row.map_err(|error| error.to_string())?;
        if current.verified_at.as_deref().and_then(parse_expiry).is_some_and(|existing| {
            existing > issued || existing == issued && (
                current.worker_id != enrollment.worker_id
                || current.credential_generation.as_deref() != Some(enrollment.credential_generation.as_str())
            )
        }) {
            return Err("A more recent worker verification is already saved. Try again.".to_string());
        }
    }
    Ok(())
}

enum WorkerDenial {
    Scoped(DateTime<Utc>),
    LegacyObservedGrant,
}

fn exact_worker_denial(
    status: StatusCode,
    headers: &reqwest::header::HeaderMap,
    body: &str,
    pairing: &KioskPairing,
) -> Option<WorkerDenial> {
    let body: Value = serde_json::from_str(body).ok()?;
    let message = body.get("error")?.as_str()?;
    let locked = body.get("locked").and_then(Value::as_bool);
    let canonical = matches!((status, message, locked),
        (StatusCode::BAD_REQUEST, "Invalid worker identifier or PIN.", Some(false))
        | (StatusCode::BAD_REQUEST, "Worker PIN is temporarily locked.", Some(true))
        | (StatusCode::CONFLICT, "Worker has an active attendance session at another pharmacy.", None));
    if !canonical {
        return None;
    }
    let version = headers.get("x-kiosk-offline-denial-version").and_then(|value| value.to_str().ok());
    let at = headers.get("x-kiosk-offline-worker-denied-at");
    let device = headers.get("x-kiosk-offline-denial-device");
    let site = headers.get("x-kiosk-offline-denial-pharmacy");
    match (version, at, device, site) {
        (None, None, None, None) if !headers.contains_key("x-kiosk-offline-denial-version") =>
            Some(WorkerDenial::LegacyObservedGrant),
        (Some("1"), Some(at), Some(device), Some(site))
            if device.to_str().ok()?.eq_ignore_ascii_case(&pairing.installation_id)
                && site.to_str().ok()?.parse::<i64>().ok() == Some(pairing.pharmacy_id) =>
        {
            parse_expiry(at.to_str().ok()?).map(WorkerDenial::Scoped)
        }
        _ => None,
    }
}

fn clear_denied_worker_extension(
    connection: &mut Connection,
    pairing: &KioskPairing,
    identifier: &str,
    observed: Option<&WorkerCredentialStamp>,
    denial: WorkerDenial,
) -> Result<(), String> {
    let Some(observed) = observed else { return Ok(()); };
    let transaction = current_pairing_transaction(connection, pairing)?;
    let Some(current) = worker_credential_stamp(&transaction, identifier)? else { return Ok(()); };
    if current.worker_id != observed.worker_id || current.credential_generation != observed.credential_generation {
        return Ok(());
    }
    let Some(current_verified) = current.verified_at.as_deref().and_then(parse_expiry) else { return Ok(()); };
    let denied_at = match denial {
        WorkerDenial::Scoped(at) if at >= current_verified => at,
        // No authenticated timestamp on legacy replies. Only remove the
        // exact grant observed before dispatch and record a conservative
        // revoke cutoff; this local clock cannot grant an extension.
        WorkerDenial::LegacyObservedGrant if current == *observed => current_verified.max(Utc::now()),
        _ => return Ok(()),
    };
    let cutoff = worker_extension_denial_key(current.worker_id);
    if config_value(&transaction, &cutoff)?.as_deref().and_then(parse_expiry)
        .is_none_or(|previous| previous < denied_at)
    {
        set_config_value(&transaction, &cutoff, &denied_at.to_rfc3339())?;
    }
    transaction.execute("DELETE FROM local_state WHERE key = ?1", [worker_extension_key(current.worker_id)])
        .map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())
}

enum EnrollmentFailure {
    Rejected(String),
    TransportUnavailable(KioskPairing, String),
}

impl From<String> for EnrollmentFailure {
    fn from(message: String) -> Self {
        Self::Rejected(message)
    }
}

fn definite_offline_transport(kind: ErrorKind) -> bool {
    matches!(kind, ErrorKind::NetworkDown | ErrorKind::NetworkUnreachable
        | ErrorKind::HostUnreachable | ErrorKind::NotConnected)
}

fn enrollment_connection_unavailable(error: &reqwest::Error) -> bool {
    if !error.is_connect() || error.is_timeout() {
        return false;
    }
    let mut cause = std::error::Error::source(error);
    while let Some(item) = cause {
        if item.downcast_ref::<std::io::Error>().is_some_and(|io| definite_offline_transport(io.kind())) {
            return true;
        }
        cause = item.source();
    }
    false
}

async fn enrol_worker_from_server(
    app: &AppHandle,
    identifier: &str,
    pin: &str,
) -> Result<(KioskPairing, EnrollmentResponse), EnrollmentFailure> {
    let mut connection = open_database(app)?;
    let pairing = current_pairing(&connection)?
        .ok_or_else(|| "This kiosk has not been paired".to_string())?;
    let token = pairing_request_token(&connection, &pairing)?;
    let observed_worker = worker_credential_stamp(&connection, identifier)?;
    let response = match restricted_http_client()?
        .post(kiosk_api_url(&pairing.api_base_url, "attendance/kiosk/workers/enrol/")?)
        .header("X-Device-Token", token)
        .json(&json!({ "identifier": identifier, "pin": pin }))
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => {
            let unavailable = enrollment_connection_unavailable(&error);
            let message = format!("Online enrollment is unavailable: {error}");
            return Err(if unavailable {
                EnrollmentFailure::TransportUnavailable(pairing, message)
            } else {
                EnrollmentFailure::Rejected(message)
            });
        }
    };
    if response.status() == StatusCode::UNAUTHORIZED {
        revoke_current_pairing(&mut connection, &pairing)?;
        return Err(DEVICE_REVOKED.to_string().into());
    }
    if !response.status().is_success() {
        let status = response.status();
        let headers = response.headers().clone();
        let text = response.text().await.unwrap_or_else(|_| "Worker enrollment failed".to_string());
        if let Some(denial) = exact_worker_denial(status, &headers, &text, &pairing) {
            clear_denied_worker_extension(&mut connection, &pairing, identifier, observed_worker.as_ref(), denial)?;
        }
        return Err(text.into());
    }
    let enrollment: EnrollmentResponse =
        response.json().await.map_err(|error| error.to_string())?;
    if enrollment.pharmacy_id != pairing.pharmacy_id {
        return Err("Worker enrollment response belongs to a different pharmacy".to_string().into());
    }
    Ok((pairing, enrollment))
}

/// Five wrong PINs lock for five minutes; a wrong PIN after an expired lock starts a new window.
fn next_offline_pin_failure(
    failed_attempts: i64,
    had_lock: bool,
    now: DateTime<Utc>,
) -> (i64, Option<String>) {
    let attempts = if had_lock { 1 } else { failed_attempts + 1 };
    let locked_until = (attempts >= 5).then(|| (now + ChronoDuration::minutes(5)).to_rfc3339());
    (attempts, locked_until)
}

fn record_offline_pin_attendance(
    app: &AppHandle,
    runtime: &RuntimeState,
    identifier: String,
    pin: String,
    requested_action: String,
    local_request_id: String,
    break_kind: Option<String>,
    unreachable_pairing: Option<&KioskPairing>,
) -> Result<OfflinePinReceipt, String> {
    if !["CLOCK_IN", "CLOCK_OUT", "BREAK_START", "BREAK_END"].contains(&requested_action.as_str()) {
        return Err("Choose an attendance action before confirming".to_string());
    }
    if break_kind.as_deref().is_some_and(|kind| requested_action != "BREAK_START" || !["PAID", "UNPAID"].contains(&kind)) {
        return Err("Choose PAID or UNPAID only when starting a break".to_string());
    }
    let connection = open_database(app)?;
    let extended_now = if let Some(pairing) = unreachable_pairing {
        Some(extension_clock(&connection, runtime, pairing, Utc::now())?)
    } else {
        ensure_device_offline_authorized(&connection)?;
        None
    };
    let credential: (i64, String, String, i64, Option<String>, Option<String>, Option<String>, Option<String>, bool) = connection
        .query_row(
            "SELECT employee_id, display_name, pin_hash, failed_attempts, locked_until,
                    offline_valid_until, server_verified_at, credential_generation, supports_signed_credential_generation
             FROM worker_credential WHERE identifier = ?1",
            [identifier.trim().to_lowercase()],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                    row.get(6)?,
                    row.get(7)?,
                    row.get(8)?,
                ))
            },
        )
        .map_err(|_| "Worker is not enrolled for offline use on this kiosk".to_string())?;
    if let Some(ref locked_until) = credential.4 {
        let locked =
            DateTime::parse_from_rfc3339(locked_until).map_err(|error| error.to_string())?;
        if locked > Utc::now() {
            return Err("Worker PIN is temporarily locked on this kiosk".to_string());
        }
    }
    let pepper = BASE64.encode(load_or_initialize_secret("worker-pin-pepper", 32, false)?);
    let parsed = PasswordHash::new(&credential.2).map_err(|error| error.to_string())?;
    let valid = Argon2::default()
        .verify_password(format!("{pin}{pepper}").as_bytes(), &parsed)
        .is_ok();
    if !valid {
        let (attempts, locked_until) =
            next_offline_pin_failure(credential.3, credential.4.is_some(), Utc::now());
        connection
            .execute(
                "UPDATE worker_credential SET failed_attempts = ?1, locked_until = ?2 WHERE employee_id = ?3",
                params![attempts, locked_until, credential.0],
            )
            .map_err(|error| error.to_string())?;
        return Err("Invalid worker PIN".to_string());
    }
    connection
        .execute(
            "UPDATE worker_credential SET failed_attempts = 0, locked_until = NULL WHERE employee_id = ?1",
            [credential.0],
        )
        .map_err(|error| error.to_string())?;
    if let (Some(pairing), Some(now)) = (unreachable_pairing, extended_now) {
        allow_worker_extension(
            &connection, pairing, credential.0, credential.7.as_deref(),
            credential.6.as_deref(), credential.5.as_deref(), now,
        )?;
    }
    let request_binding: Option<(String, String)> = connection
        .query_row(
            "SELECT identifier_hash, requested_action FROM capture_request WHERE request_id = ?1",
            [&local_request_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?;
    if request_binding
        != Some((
            capture_identifier_hash(&identifier),
            requested_action.clone(),
        ))
    {
        return Err(
            "Local request identity conflicts with a different worker or action".to_string(),
        );
    }
    if let Some((
        event_id,
        sequence,
        event_hash,
        sync_status,
        captured_at,
        original_employee,
        original_action,
        original_payload,
    )) = connection
        .query_row(
            "SELECT e.event_id, e.device_seq, e.event_hash, e.sync_status, e.created_at,
                        r.employee_id, r.requested_action, e.payload_json
                 FROM capture_request r JOIN attendance_event e ON e.event_id = r.event_id
                 WHERE r.request_id = ?1 AND r.status IN ('COMMITTED', 'RECEIPT_CONFIRMED')",
            [&local_request_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, i64>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, String>(7)?,
                ))
            },
        )
        .optional()
        .map_err(|error| error.to_string())?
    {
        let original: Value = serde_json::from_str(&original_payload).map_err(|error| error.to_string())?;
        if original_employee != credential.0 || original_action != requested_action
            || original.get("break_kind").and_then(Value::as_str) != break_kind.as_deref() {
            return Err(
                "Local request identity conflicts with a different attendance action".to_string(),
            );
        }
        return Ok(OfflinePinReceipt {
            action: match requested_action.as_str() {
                "CLOCK_IN" => "CLOCKED_IN",
                "CLOCK_OUT" => "CLOCKED_OUT",
                "BREAK_START" => "BREAK_START",
                "BREAK_END" => "BREAK_END",
                _ => unreachable!(),
            }
            .to_string(),
            worker_id: credential.0,
            worker_name: credential.1,
            event: LocalEventReceipt {
                event_id,
                device_seq: sequence,
                event_hash,
                queued: sync_status == "PENDING",
                captured_at,
            },
            recovered: true,
        });
    }
    let offline_valid_until = credential.5.as_deref().ok_or_else(||
        "Offline worker authorization expired; reconnect to verify this worker before recording attendance".to_string()
    )?;
    let valid_until = DateTime::parse_from_rfc3339(offline_valid_until)
        .map_err(|_| "Stored offline worker authorization is invalid".to_string())?
        .with_timezone(&Utc);
    if extended_now.is_none() && valid_until <= Utc::now() {
        return Err("Offline worker authorization expired; reconnect to verify this worker before recording attendance".to_string());
    }
    let needs_reconciliation: bool = connection
        .query_row(
            "SELECT needs_reconciliation FROM worker_local_state WHERE employee_id = ?1",
            [credential.0],
            |row| row.get(0),
        )
        .optional()
        .map_err(|error| error.to_string())?
        .unwrap_or(false);
    if needs_reconciliation {
        return Err(
            "Local attendance state requires online reconciliation before another action"
                .to_string(),
        );
    }
    let local_state: (bool, bool) = connection
        .query_row(
            "SELECT is_clocked_in, is_on_break FROM worker_local_state WHERE employee_id = ?1",
            [credential.0],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|error| error.to_string())?
        .unwrap_or((false, false));
    if requested_action == "CLOCK_IN" && local_state.0 {
        return Err("This kiosk already has you clocked in; choose Clock Out".to_string());
    }
    if requested_action == "CLOCK_OUT" && !local_state.0 {
        return Err("This kiosk does not have an active local session; choose Clock In or reconnect for reconciliation".to_string());
    }
    if requested_action == "BREAK_START" && (!local_state.0 || local_state.1) {
        return Err("A break can start only while clocked in and not already on break".to_string());
    }
    if requested_action == "BREAK_END" && !local_state.1 {
        return Err("This kiosk does not have an active break to end".to_string());
    }
    let event = record_attendance_internal(
        app,
        runtime,
        credential.0,
        None,
        requested_action.clone(),
        local_request_id,
        break_kind,
        credential.7.as_deref(),
        credential.8,
        unreachable_pairing,
    )?;
    Ok(OfflinePinReceipt {
        action: match requested_action.as_str() {
            "CLOCK_IN" => "CLOCKED_IN",
            "CLOCK_OUT" => "CLOCKED_OUT",
            "BREAK_START" => "BREAK_START",
            "BREAK_END" => "BREAK_END",
            _ => unreachable!(),
        }
        .to_string(),
        worker_id: credential.0,
        worker_name: credential.1,
        event,
        recovered: false,
    })
}

#[tauri::command]
async fn capture_pin_attendance(
    app: AppHandle,
    runtime: State<'_, RuntimeState>,
    identifier: String,
    pin: String,
    requested_action: String,
    local_request_id: String,
    break_kind: Option<String>,
) -> Result<OfflinePinReceipt, String> {
    Uuid::parse_str(&local_request_id)
        .map_err(|_| "Local attendance request identity is invalid".to_string())?;
    let first_attempt = {
        let _guard = runtime.capture_lock.lock().await;
        record_offline_pin_attendance(
            &app,
            &runtime,
            identifier.clone(),
            pin.clone(),
            requested_action.clone(),
            local_request_id.clone(),
            break_kind.clone(),
            None,
        )
    };
    match first_attempt {
        Ok(receipt) => Ok(receipt),
        Err(error)
            if error.contains("not enrolled for offline use")
                || error == "Invalid worker PIN"
                || error.contains("Offline worker authorization expired")
                || error.contains("Kiosk authorization expired")
                || error.contains("requires online reconciliation") =>
        {
            let (pairing, enrollment) = match enrol_worker_from_server(&app, &identifier, &pin).await {
                Ok(response) => response,
                Err(EnrollmentFailure::TransportUnavailable(pairing, cause))
                    if error.contains("Offline worker authorization expired")
                        || error.contains("Kiosk authorization expired") =>
                {
                    let _guard = runtime.capture_lock.lock().await;
                    let _pairing_guard = pairing_state_guard()?;
                    return record_offline_pin_attendance(
                        &app, &runtime, identifier, pin, requested_action, local_request_id,
                        break_kind, Some(&pairing),
                    ).map_err(|error| if error == EXTRA_OFFLINE_UNAVAILABLE { cause } else { error });
                }
                Err(EnrollmentFailure::TransportUnavailable(_, message) | EnrollmentFailure::Rejected(message)) =>
                    return Err(message),
            };
            let _guard = runtime.capture_lock.lock().await;
            let _pairing_guard = pairing_state_guard()?;
            let mut connection = open_database(&app)?;
            let transaction = current_pairing_transaction(&mut connection, &pairing)?;
            require_current_worker_enrollment(&transaction, &identifier, &enrollment)?;
            refresh_device_authorization_until(&transaction, &enrollment.offline_valid_until)?;
            remember_worker_extension(&transaction, &pairing, &enrollment)?;
            store_worker_credential(
                &transaction,
                enrollment.worker_id,
                identifier.clone(),
                enrollment.worker_name,
                pin.clone(),
                enrollment.is_clocked_in,
                enrollment.is_on_break,
                enrollment.verified_at,
                enrollment.offline_valid_until,
                enrollment.credential_generation,
                enrollment.supports_signed_credential_generation,
            )?;
            transaction.commit().map_err(|error| error.to_string())?;
            record_offline_pin_attendance(
                &app,
                &runtime,
                identifier,
                pin,
                requested_action,
                local_request_id,
                break_kind,
                None,
            )
        }
        Err(error) => Err(error),
    }
}

fn verify_dashboard_pin_from(connection: &Connection, pin: &str) -> Result<bool, String> {
    let guard: (String, i64, Option<String>) = connection
        .query_row(
            "SELECT pin_hash, failed_attempts, locked_until FROM dashboard_guard WHERE singleton = 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(|_| "Dashboard PIN has not been configured".to_string())?;
    if let Some(locked_until) = guard.2 {
        let locked =
            DateTime::parse_from_rfc3339(&locked_until).map_err(|error| error.to_string())?;
        if locked > Utc::now() {
            return Err("Dashboard access is temporarily locked".to_string());
        }
    }
    let pepper = BASE64.encode(load_or_initialize_secret(
        "dashboard-pin-pepper",
        32,
        false,
    )?);
    let parsed = PasswordHash::new(&guard.0).map_err(|error| error.to_string())?;
    let valid = Argon2::default()
        .verify_password(format!("{pin}{pepper}").as_bytes(), &parsed)
        .is_ok();
    if valid {
        connection
            .execute("UPDATE dashboard_guard SET failed_attempts = 0, locked_until = NULL WHERE singleton = 1", [])
            .map_err(|error| error.to_string())?;
        return Ok(true);
    }
    let attempts = guard.1 + 1;
    let locked_until = if attempts >= 5 {
        Some((Utc::now() + ChronoDuration::minutes(15)).to_rfc3339())
    } else {
        None
    };
    connection
        .execute(
            "UPDATE dashboard_guard SET failed_attempts = ?1, locked_until = ?2 WHERE singleton = 1",
            params![attempts, locked_until],
        )
        .map_err(|error| error.to_string())?;
    Ok(false)
}

#[tauri::command]
fn verify_dashboard_pin(app: AppHandle, pin: String) -> Result<bool, String> {
    let _guard = pairing_state_guard()?;
    let connection = open_database(&app)?;
    verify_dashboard_pin_from(&connection, &pin)
}

fn pending_events(connection: &Connection) -> Result<Vec<Value>, String> {
    let mut statement = connection
        .prepare(
            "SELECT payload_json, event_hash, signature FROM attendance_event
             WHERE sync_status = 'PENDING' ORDER BY device_seq LIMIT 50",
        )
        .map_err(|error| error.to_string())?;
    let rows = statement
        .query_map([], |row| {
            let payload: String = row.get(0)?;
            let hash: String = row.get(1)?;
            let signature: String = row.get(2)?;
            Ok((payload, hash, signature))
        })
        .map_err(|error| error.to_string())?;
    let mut events = Vec::new();
    for row in rows {
        let (payload, hash, signature) = row.map_err(|error| error.to_string())?;
        let mut value: Value = serde_json::from_str(&payload).map_err(|error| error.to_string())?;
        value["event_hash"] = Value::String(hash);
        value["signature"] = Value::String(signature);
        events.push(value);
    }
    Ok(events)
}

fn retryable_credential_generation_rejection(result: &Value, payload_json: &str) -> bool {
    result.get("result").and_then(Value::as_str) == Some("rejected")
        && matches!(result.get("reason").and_then(Value::as_str),
            Some("Event hash does not match its canonical payload." | "Event signature is invalid."))
        && serde_json::from_str::<Value>(payload_json).is_ok_and(|payload| payload.get("credential_generation").is_some())
}

async fn perform_sync(app: &AppHandle, runtime: &RuntimeState) -> Result<SyncResponse, String> {
    let _guard = runtime.sync_lock.lock().await;
    let mut connection = open_database(app)?;
    let pairing = current_pairing(&connection)?
        .ok_or_else(|| "This kiosk has not been paired".to_string())?;
    let events = pending_events(&connection)?;
    if events.is_empty() {
        require_not_revoked(&connection)?;
        if anchor_is_fresh(&connection, runtime)? {
            return Ok(SyncResponse {
                device_id: pairing.installation_id,
                acknowledged_through: config_value(&connection, "acknowledged_through")?
                    .unwrap_or_else(|| "0".to_string())
                    .parse()
                    .unwrap_or(0),
                server_time: trusted_time_estimate(&connection, runtime)?
                    .unwrap_or_else(|| Utc::now().to_rfc3339()),
                results: vec![],
                max_offline_hours: None,
                pharmacy_id: Some(pairing.pharmacy_id),
                offline_extension_enabled: false,
                device_revoked: false,
            });
        }
        let token = pairing_request_token(&connection, &pairing)?;
        let response = restricted_http_client()?
            .get(kiosk_api_url(&pairing.api_base_url, "attendance/kiosk/config/")?)
            .header("X-Device-Token", token)
            .send()
            .await
            .map_err(|error| error.to_string())?;
        if response.status() == StatusCode::UNAUTHORIZED {
            revoke_current_pairing(&mut connection, &pairing)?;
            return Err(DEVICE_REVOKED.to_string());
        }
        if !response.status().is_success() {
            return Err(response
                .text()
                .await
                .unwrap_or_else(|_| "Kiosk configuration refresh failed".to_string()));
        }
        let refreshed: ConfigResponse = response.json().await.map_err(|error| error.to_string())?;
        if !refreshed.device_id.eq_ignore_ascii_case(&pairing.installation_id) {
            return Err("Configuration response belongs to a different kiosk".to_string());
        }
        let transaction = current_pairing_transaction(&mut connection, &pairing)?;
        refresh_device_authorization(&transaction, &refreshed.server_time, refreshed.max_offline_hours)?;
        remember_bound_extension_policy(
            &transaction, &pairing, refreshed.pharmacy_id, &refreshed.server_time, refreshed.offline_extension_enabled,
        )?;
        transaction
            .execute(
                "INSERT OR REPLACE INTO clock_anchor(singleton, server_utc, boot_session_id, monotonic_elapsed_ms)
                 VALUES (1, ?1, ?2, ?3)",
                params![
                    refreshed.server_time,
                    runtime.boot_session_id,
                    runtime.boot_started.elapsed().as_millis() as i64,
                ],
            )
            .map_err(|error| error.to_string())?;
        // Display metadata must not block the existing authorization/clock refresh.
        let _ = remember_config_pharmacy_timezone(
            &transaction, &pairing.installation_id, pairing.pharmacy_id, &refreshed,
        );
        transaction.commit().map_err(|error| error.to_string())?;
        return Ok(SyncResponse {
            device_id: pairing.installation_id,
            acknowledged_through: config_value(&connection, "acknowledged_through")?
                .unwrap_or_else(|| "0".to_string())
                .parse()
                .unwrap_or(0),
            server_time: refreshed.server_time,
            results: vec![],
            max_offline_hours: Some(refreshed.max_offline_hours),
            pharmacy_id: refreshed.pharmacy_id,
            offline_extension_enabled: refreshed.offline_extension_enabled,
            device_revoked: false,
        });
    }
    let token = pairing_request_token(&connection, &pairing)?;
    let response = restricted_http_client()?
        .post(kiosk_api_url(&pairing.api_base_url, "attendance/kiosk/sync/batch/")?)
        .header("X-Device-Token", token)
        .json(&json!({ "events": events, "app_version": pairing.app_version }))
        .send()
        .await
        .map_err(|error| error.to_string())?;
    if response.status() == StatusCode::UNAUTHORIZED {
        revoke_current_pairing(&mut connection, &pairing)?;
        return Err(DEVICE_REVOKED.to_string());
    }
    if !response.status().is_success() {
        return Err(response
            .text()
            .await
            .unwrap_or_else(|_| "Sync failed".to_string()));
    }
    let mut receipt: SyncResponse = response.json().await.map_err(|error| error.to_string())?;
    if !receipt.device_id.eq_ignore_ascii_case(&pairing.installation_id) {
        return Err("Sync receipt belongs to a different kiosk installation".to_string());
    }
    let transaction = current_pairing_transaction(&mut connection, &pairing)?;
    let highest_local_sequence: i64 = transaction
        .query_row(
            "SELECT COALESCE(MAX(device_seq), 0) FROM attendance_event",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if receipt.acknowledged_through > highest_local_sequence {
        return Err("Sync receipt acknowledges unknown local evidence".to_string());
    }
    // An earlier successful sync response cannot undo a locally confirmed revocation.
    // Still persist its evidence receipts so already-uploaded records can drain.
    receipt.device_revoked |= config_value(&transaction, "device_revoked")?.as_deref() == Some("1");
    // A genuine revocation still takes effect even if persisting an unrelated
    // delivery result fails. Both write stages are bound to the same pairing.
    let transaction = if receipt.device_revoked {
        mark_device_revoked(&transaction)?;
        transaction.commit().map_err(|error| error.to_string())?;
        current_pairing_transaction(&mut connection, &pairing)?
    } else {
        if let Some(max_offline_hours) = receipt.max_offline_hours {
            refresh_device_authorization(&transaction, &receipt.server_time, max_offline_hours)?;
        }
        remember_sync_extension_policy(&transaction, &pairing, &receipt)?;
        transaction
    };
    for result in &mut receipt.results {
        let sequence = result
            .get("device_seq")
            .and_then(Value::as_i64)
            .ok_or_else(|| "Sync result is missing device_seq".to_string())?;
        let event_id = result
            .get("event_id")
            .and_then(Value::as_str)
            .ok_or_else(|| "Sync result is missing event_id".to_string())?;
        let event_hash = result
            .get("event_hash")
            .and_then(Value::as_str)
            .ok_or_else(|| "Sync result is missing event_hash".to_string())?;
        let outcome = result
            .get("result")
            .and_then(Value::as_str)
            .ok_or_else(|| "Sync result is missing result".to_string())?;
        if !["accepted", "already_received", "needs_review", "rejected"].contains(&outcome) {
            return Err("Sync result contains an unsupported outcome".to_string());
        }
        let local: (String, String, String) = transaction
            .query_row(
                "SELECT event_id, event_hash, payload_json FROM attendance_event WHERE device_seq = ?1",
                [sequence],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .map_err(|_| "Sync result references unknown local evidence".to_string())?;
        if local.0 != event_id || local.1 != event_hash {
            return Err("Sync result does not match submitted local evidence".to_string());
        }
        if retryable_credential_generation_rejection(result, &local.2) {
            // Preserve the original signature and every later event's hash link after rollback.
            result["result"] = json!("retryable");
            continue;
        }
        let delivery_status = if outcome == "rejected" {
            "PERMANENT_REJECTION"
        } else {
            "RECEIVED"
        };
        transaction
            .execute(
                "UPDATE attendance_event SET sync_status = ?1 WHERE device_seq = ?2",
                params![delivery_status, sequence],
            )
            .map_err(|error| error.to_string())?;
        if outcome == "rejected" {
            if let Ok(payload) = serde_json::from_str::<Value>(&local.2) {
                if let Some(employee_id) = payload.get("employee_id").and_then(Value::as_i64) {
                    transaction
                        .execute(
                            "UPDATE worker_local_state SET needs_reconciliation = 1 WHERE employee_id = ?1",
                            [employee_id],
                        )
                        .map_err(|error| error.to_string())?;
                }
            }
        }
        transaction
            .execute(
                "INSERT INTO sync_receipt(device_seq, event_id, result_json, acknowledged_at)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(device_seq) DO UPDATE SET
                    event_id = excluded.event_id,
                    result_json = excluded.result_json,
                    acknowledged_at = excluded.acknowledged_at",
                params![
                    sequence,
                    event_id,
                    result.to_string(),
                    Utc::now().to_rfc3339()
                ],
            )
            .map_err(|error| error.to_string())?;
    }
    set_config_value(
        &transaction,
        "acknowledged_through",
        &receipt.acknowledged_through.to_string(),
    )?;
    transaction
        .execute(
            "INSERT OR REPLACE INTO clock_anchor(singleton, server_utc, boot_session_id, monotonic_elapsed_ms)
             VALUES (1, ?1, ?2, ?3)",
            params![
                receipt.server_time,
                runtime.boot_session_id,
                runtime.boot_started.elapsed().as_millis() as i64,
            ],
        )
        .map_err(|error| error.to_string())?;
    transaction.commit().map_err(|error| error.to_string())?;
    Ok(receipt)
}

#[tauri::command]
async fn sync_now(
    app: AppHandle,
    runtime: State<'_, RuntimeState>,
) -> Result<SyncResponse, String> {
    perform_sync(&app, &runtime).await
}

#[tauri::command]
fn pending_count(app: AppHandle) -> Result<i64, String> {
    pending_event_count(&open_database(&app)?)
}

#[tauri::command]
async fn disconnect_device(
    app: AppHandle,
    runtime: State<'_, RuntimeState>,
    dashboard_pin: String,
) -> Result<DeviceIdentity, String> {
    let mut connection = open_database(&app)?;
    let pairing = {
        let _guard = pairing_state_guard()?;
        let pairing = current_pairing(&connection)?
            .ok_or_else(|| "This kiosk has not been paired".to_string())?;
        if !verify_dashboard_pin_from(&connection, &dashboard_pin)? {
            return Err("Dashboard PIN is incorrect".to_string());
        }
        pairing
    };

    if pending_event_count(&connection)? > 0 {
        drop(connection);
        perform_sync(&app, &runtime).await.map_err(|error| {
            format!("Cannot disconnect while attendance is waiting to sync: {error}")
        })?;
        connection = open_database(&app)?;
    }
    let remaining = pending_event_count(&connection)?;
    if remaining > 0 {
        return Err(format!(
            "Cannot disconnect: {remaining} attendance event(s) are still waiting to sync."
        ));
    }

    let (token, issued_at, proof_signature) = {
        let _guard = pairing_state_guard()?;
        let token = matching_pairing_token(&connection, &pairing)?;
        let issued_at = Utc::now().to_rfc3339();
        let message = format!(
            "chemisttasker:kiosk-disconnect:v1|{}|{}",
            pairing.installation_id, issued_at
        );
        let proof = BASE64.encode(signing_key(&connection)?.sign(message.as_bytes()).to_bytes());
        (token, issued_at, proof)
    };

    let response = restricted_http_client()?
        .post(kiosk_api_url(&pairing.api_base_url, "attendance/kiosk/revoke-self/")?)
        .header("X-Device-Token", token)
        .json(&json!({
            "issued_at": issued_at,
            "proof_signature": proof_signature,
        }))
        .send()
        .await
        .map_err(|error| format!(
            "Could not contact ChemistTasker to revoke this kiosk. Nothing was removed locally: {error}"
        ))?;

    if !response.status().is_success() {
        return Err(response
            .text()
            .await
            .unwrap_or_else(|_| "Kiosk revocation failed; local data was preserved.".to_string()));
    }

    // Wait for an in-flight capture to finish, then persist revocation and preserve its evidence.
    let _capture_guard = runtime.capture_lock.lock().await;
    let _guard = pairing_state_guard()?;
    clear_disconnected_pairing(&mut connection, &pairing)?;
    finish_pairing_cleanup(&mut connection)?;
    device_identity_from(&connection)
}

fn clear_disconnected_pairing(connection: &mut Connection, pairing: &KioskPairing) -> Result<(), String> {
    let transaction = current_pairing_transaction(connection, pairing)?;
    // The server has confirmed revocation. Persist it even if new pending evidence
    // prevents local cleanup; the revoked credential remains available only to drain signed evidence.
    mark_device_revoked(&transaction)?;
    let late = pending_event_count(&transaction)?;
    if late > 0 {
        transaction.commit().map_err(|error| error.to_string())?;
        return Err(format!(
            "KIOSK_REVOKED: Cannot finish disconnecting: {late} attendance event(s) were recorded meanwhile and are kept on this kiosk."
        ));
    }
    transaction
        .execute_batch(
            "DELETE FROM attendance_event;
             DELETE FROM sync_receipt;
             DELETE FROM clock_anchor;
             DELETE FROM worker_credential;
             DELETE FROM worker_local_state;
             DELETE FROM capture_request;
             DELETE FROM dashboard_guard;
             DELETE FROM device_config;
             DELETE FROM local_state;",
        )
        .map_err(|error| error.to_string())?;
    set_config_value(&transaction, PAIRING_CLEANUP_PENDING, "1")?;
    transaction.commit().map_err(|error| error.to_string())
}

pub fn run() {
    tauri::Builder::default()
        .manage(RuntimeState {
            boot_session_id: Uuid::new_v4().to_string(),
            boot_started: Instant::now(),
            sync_lock: tokio::sync::Mutex::new(()),
            capture_lock: tokio::sync::Mutex::new(()),
            pairing_flight: PairingFlight::default(),
        })
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut attempt = 0_usize;
                loop {
                    let state = handle.state::<RuntimeState>();
                    let successful = perform_sync(&handle, &state).await.is_ok();
                    attempt = if successful { 0 } else { (attempt + 1).min(5) };
                    let seconds = [2_u64, 5, 11, 22, 47, 90][attempt];
                    let mut random = [0_u8; 1];
                    OsRng.fill_bytes(&mut random);
                    let jitter_ms = (random[0] as u64 * 800) / 255;
                    tokio::time::sleep(Duration::from_millis(seconds * 1000 + jitter_ms)).await;
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            kiosk_status,
            fetch_online_qr,
            pair_device,
            prepare_capture_request,
            capture_pin_attendance,
            confirm_capture_receipt,
            verify_dashboard_pin,
            disconnect_device,
            sync_now,
            pending_count,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ChemistTasker Kiosk");
}

#[cfg(test)]
mod tests {
    #[test]
    fn offline_pin_locks_for_five_minutes_after_five_failures() {
        let now = super::Utc::now();
        assert_eq!(super::next_offline_pin_failure(3, false, now), (4, None));
        let (attempts, locked) = super::next_offline_pin_failure(4, false, now);
        assert_eq!(attempts, 5);
        let until = super::DateTime::parse_from_rfc3339(&locked.unwrap()).unwrap();
        assert_eq!((until.with_timezone(&super::Utc) - now).num_seconds(), 300);
        // An expired lock does not carry its old count into the next window.
        assert_eq!(super::next_offline_pin_failure(5, true, now), (1, None));
    }

    use super::*;

    #[test]
    fn signing_a_pin_generation_requires_explicit_enrollment_support() {
        let mut enrollment = json!({
            "worker_id": 13, "worker_name": "Synthetic worker", "pharmacy_id": 1,
            "is_clocked_in": false, "is_on_break": false, "verified_at": "2026-12-03T00:00:00Z",
            "offline_valid_until": "2026-12-04T00:00:00Z", "credential_generation": "synthetic-gen",
        });
        let sign = |response| {
            let enrolled: EnrollmentResponse = serde_json::from_value(response).unwrap();
            let mut payload = json!({});
            add_signed_credential_generation(
                &mut payload, Some(&enrolled.credential_generation), enrolled.supports_signed_credential_generation,
            );
            payload
        };
        assert_eq!(sign(enrollment.clone()), json!({}));
        enrollment["supports_signed_credential_generation"] = json!(true);
        assert_eq!(sign(enrollment.clone()), json!({"credential_generation": "synthetic-gen"}));
        enrollment.as_object_mut().unwrap().remove("credential_generation");
        assert_eq!(sign(enrollment), json!({}));
    }

    #[test]
    fn only_signed_generation_hash_or_signature_rejections_are_retryable() {
        let signed = r#"{"credential_generation":"synthetic-gen"}"#;
        for reason in ["Event hash does not match its canonical payload.", "Event signature is invalid."] {
            let mismatch = json!({"result": "rejected", "reason": reason});
            assert!(retryable_credential_generation_rejection(&mismatch, signed));
            assert!(!retryable_credential_generation_rejection(&mismatch, "{}"));
        }
        let stale_pin = json!({
            "result": "rejected", "reason": "Attendance could not be recorded. Contact the pharmacy manager.",
            "integrity_flags": ["PIN_GENERATION_STALE"],
        });
        assert!(!retryable_credential_generation_rejection(&stale_pin, signed));
        assert!(!retryable_credential_generation_rejection(&json!({"result": "accepted"}), signed));
    }

    #[test]
    fn kiosk_api_urls_use_only_the_canonical_v1_root() {
        assert_eq!(
            validated_api_base_url("https://chemisttasker.com.au/api/v1/").unwrap(),
            "https://chemisttasker.com.au/api/v1"
        );
        assert_eq!(
            kiosk_api_url(
                "https://chemisttasker.com.au/api/v1",
                "attendance/kiosk/sync/batch/"
            )
            .unwrap(),
            "https://chemisttasker.com.au/api/v1/attendance/kiosk/sync/batch/"
        );
        assert!(validated_api_base_url("https://chemisttasker.com.au/api").is_err());
        assert!(validated_api_base_url("https://chemisttasker.com.au/api/v1/client-profile").is_err());
    }

    const LEGACY_DEVICE_CONFIG: &str = "CREATE TABLE device_config (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        installation_id TEXT NOT NULL, pharmacy_id INTEGER NOT NULL, pharmacy_name TEXT NOT NULL,
        api_base_url TEXT NOT NULL, app_version TEXT NOT NULL
    );";

    fn pairing_for(installation_id: &str, pharmacy_id: i64) -> PairResponse {
        serde_json::from_value(json!({
            "installation_id": installation_id,
            "pharmacy_id": pharmacy_id,
            "pharmacy_name": "Synthetic pharmacy",
            "device_token": "synthetic-not-a-credential",
            "server_time": "2027-01-15T00:00:00Z",
            "max_offline_hours": 24,
        })).unwrap()
    }

    fn config_for(installation_id: &str, pharmacy_id: i64, zone: Value) -> ConfigResponse {
        serde_json::from_value(json!({
            "device_id": installation_id,
            "pharmacy_id": pharmacy_id,
            "pharmacy_timezone": zone,
            "server_time": "2027-01-15T00:00:00Z",
            "max_offline_hours": 24,
        })).unwrap()
    }

    fn stored_zone(connection: &Connection) -> Option<String> {
        stored_device_identity(connection).unwrap().unwrap().3
    }

    #[test]
    fn kiosk_timezone_reopens_from_the_legacy_encrypted_config_without_a_network_request() {
        let path = std::env::temp_dir().join(format!("ct-kiosk-zone-test-{}.db", Uuid::new_v4()));
        let connect = || {
            let connection = Connection::open(&path).unwrap();
            connection.execute_batch("PRAGMA key = 'synthetic-fixture-key';").unwrap();
            let version: String = connection.query_row("PRAGMA cipher_version", [], |row| row.get(0)).unwrap();
            assert!(!version.is_empty());
            connection
        };
        {
            let mut connection = connect();
            connection.execute_batch(LEGACY_DEVICE_CONFIG).unwrap();
            connection.execute(
                "INSERT INTO device_config VALUES (1, 'installation-a', 11, 'Synthetic pharmacy', 'https://example.invalid/api/v1', '1')",
                [],
            ).unwrap();
            ensure_pharmacy_timezone_column(&mut connection).unwrap();
            ensure_pharmacy_timezone_column(&mut connection).unwrap();
            assert_eq!(stored_zone(&connection), None);
            let new = config_for("installation-a", 11, json!("Australia/Brisbane"));
            remember_config_pharmacy_timezone(&connection, "installation-a", 11, &new).unwrap();
        }
        {
            let connection = connect();
            assert_eq!(stored_zone(&connection).as_deref(), Some("Australia/Brisbane"));
        }
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn concurrent_legacy_openers_install_the_kiosk_timezone_column_once() {
        use std::sync::{Arc, Barrier};

        let path = std::env::temp_dir().join(format!("ct-kiosk-zone-race-{}.db", Uuid::new_v4()));
        {
            let connection = Connection::open(&path).unwrap();
            connection.execute_batch(LEGACY_DEVICE_CONFIG).unwrap();
        }
        let barrier = Arc::new(Barrier::new(2));
        let openers: Vec<_> = (0..2)
            .map(|_| {
                let barrier = barrier.clone();
                let path = path.clone();
                std::thread::spawn(move || {
                    let mut connection = Connection::open(path).unwrap();
                    connection.busy_timeout(Duration::from_secs(5)).unwrap();
                    let observed_legacy = !has_pharmacy_timezone_column(&connection).unwrap();
                    barrier.wait();
                    assert!(observed_legacy, "Both openers must observe the legacy schema first");
                    install_pharmacy_timezone_column(&mut connection).unwrap();
                    assert!(has_pharmacy_timezone_column(&connection).unwrap());
                })
            })
            .collect();
        for opener in openers {
            opener.join().unwrap();
        }
        {
            let connection = Connection::open(&path).unwrap();
            let added_columns: i64 = connection.query_row(
                "SELECT COUNT(*) FROM pragma_table_info('device_config') WHERE name = 'pharmacy_timezone'",
                [],
                |row| row.get(0),
            ).unwrap();
            assert_eq!(added_columns, 1);
        }
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn kiosk_timezone_missing_or_invalid_keeps_zone_and_confirmed_null_clears_it() {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(LEGACY_DEVICE_CONFIG).unwrap();
        ensure_column(&connection, "device_config", "pharmacy_timezone", "TEXT").unwrap();
        let mut pairing = pairing_for("installation-a", 11);
        assert!(pairing.pharmacy_timezone.replacement().is_none());
        pairing.pharmacy_timezone = PharmacyTimezoneUpdate::Set("Australia/Brisbane".to_string());
        store_pairing_configuration(&connection, &pairing, "https://example.invalid/api/v1", "1").unwrap();
        let legacy = pairing_for("installation-a", 11);
        store_pairing_configuration(&connection, &legacy, "https://example.invalid/api/v1", "1").unwrap();
        assert_eq!(stored_zone(&connection).as_deref(), Some("Australia/Brisbane"));

        let old_config: ConfigResponse = serde_json::from_value(json!({
            "device_id": "installation-a", "pharmacy_id": 11,
            "server_time": "2027-01-15T00:00:00Z", "max_offline_hours": 24,
        })).unwrap();
        remember_config_pharmacy_timezone(&connection, "installation-a", 11, &old_config).unwrap();
        for invalid in [json!(""), json!("bad label"), json!("../etc"), json!(17)] {
            let invalid = config_for("installation-a", 11, invalid);
            remember_config_pharmacy_timezone(&connection, "installation-a", 11, &invalid).unwrap();
            assert_eq!(stored_zone(&connection).as_deref(), Some("Australia/Brisbane"));
        }

        let clear = config_for("installation-a", 11, Value::Null);
        remember_config_pharmacy_timezone(&connection, "installation-a", 11, &clear).unwrap();
        assert_eq!(stored_zone(&connection), None);
    }

    #[test]
    fn kiosk_timezone_cannot_follow_late_config_or_pairing_into_another_scope() {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(LEGACY_DEVICE_CONFIG).unwrap();
        ensure_column(&connection, "device_config", "pharmacy_timezone", "TEXT").unwrap();
        let old = config_for("installation-a", 11, json!("Australia/Brisbane"));
        let mut pairing = pairing_for("installation-a", 11);
        pairing.pharmacy_timezone = PharmacyTimezoneUpdate::Set("Australia/Brisbane".to_string());
        store_pairing_configuration(&connection, &pairing, "https://example.invalid/api/v1", "1").unwrap();

        let wrong_server = config_for("installation-b", 11, Value::Null);
        remember_config_pharmacy_timezone(&connection, "installation-a", 11, &wrong_server).unwrap();
        let wrong_pharmacy = config_for("installation-a", 12, Value::Null);
        remember_config_pharmacy_timezone(&connection, "installation-a", 11, &wrong_pharmacy).unwrap();
        assert_eq!(stored_zone(&connection).as_deref(), Some("Australia/Brisbane"));

        let other_installation = pairing_for("installation-b", 11);
        store_pairing_configuration(&connection, &other_installation, "https://example.invalid/api/v1", "1").unwrap();
        remember_config_pharmacy_timezone(&connection, "installation-a", 11, &old).unwrap();
        assert_eq!(stored_zone(&connection), None);

        let other_pharmacy = pairing_for("installation-a", 12);
        store_pairing_configuration(&connection, &other_pharmacy, "https://example.invalid/api/v1", "1").unwrap();
        remember_config_pharmacy_timezone(&connection, "installation-a", 11, &old).unwrap();
        assert_eq!(stored_zone(&connection), None);
    }

    fn initialize_pairing_lifecycle_fixture(connection: &Connection) {
        connection.execute_batch(LEGACY_DEVICE_CONFIG).unwrap();
        connection.execute_batch(
            "CREATE TABLE local_state(key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE dashboard_guard(singleton INTEGER PRIMARY KEY);",
        ).unwrap();
        ensure_column(connection, "device_config", "pharmacy_timezone", "TEXT").unwrap();
        store_pairing_configuration(
            connection, &pairing_for("synthetic-a", 11), "https://example.invalid/api/v1", "1",
        ).unwrap();
    }

    fn pairing_lifecycle_fixture() -> Connection {
        let connection = Connection::open_in_memory().unwrap();
        initialize_pairing_lifecycle_fixture(&connection);
        connection
    }

    #[test]
    fn a_current_pairing_still_applies_revocation_and_keeps_its_existing_lease() {
        let mut connection = pairing_lifecycle_fixture();
        refresh_device_authorization(&connection, &Utc::now().to_rfc3339(), 1).unwrap();
        let before = config_value(&connection, "device_authorized_until").unwrap();
        // Also exercises compatibility for an older paired kiosk with no local revision.
        let pairing = current_pairing(&connection).unwrap().unwrap();
        assert_eq!(pairing.generation, None);
        revoke_current_pairing(&mut connection, &pairing).unwrap();
        assert_eq!(config_value(&connection, "device_revoked").unwrap().as_deref(), Some("1"));
        assert_eq!(config_value(&connection, "device_authorized_until").unwrap(), before);
        assert!(ensure_device_offline_authorized(&connection).unwrap_err().contains("KIOSK_REVOKED"));
    }

    #[test]
    fn a_pairing_callback_cannot_change_a_re_paired_or_unpaired_terminal() {
        let mut connection = pairing_lifecycle_fixture();
        set_config_value(&connection, "pairing_generation", "previous-pairing").unwrap();
        let previous = current_pairing(&connection).unwrap().unwrap();

        // Simulate ordinary manager disconnect and re-pair using synthetic rows.
        connection.execute_batch("DELETE FROM device_config; DELETE FROM local_state;").unwrap();
        assert_eq!(revoke_current_pairing(&mut connection, &previous).unwrap_err(), PAIRING_CHANGED);
        assert_eq!(config_value(&connection, "device_revoked").unwrap(), None);
        store_pairing_configuration(
            &connection, &pairing_for("synthetic-a", 11), "https://example.invalid/api/v1", "1",
        ).unwrap();
        set_config_value(&connection, "pairing_generation", "current-pairing").unwrap();
        refresh_device_authorization(&connection, &Utc::now().to_rfc3339(), 1).unwrap();
        let before = config_value(&connection, "device_authorized_until").unwrap();
        assert_eq!(revoke_current_pairing(&mut connection, &previous).unwrap_err(), PAIRING_CHANGED);
        assert!(current_pairing_transaction(&mut connection, &previous).is_err());
        assert_eq!(config_value(&connection, "device_revoked").unwrap().as_deref(), Some("0"));
        assert_eq!(config_value(&connection, "device_authorized_until").unwrap(), before);
        ensure_device_offline_authorized(&connection).unwrap();
        let current = current_pairing(&connection).unwrap().unwrap();
        revoke_current_pairing(&mut connection, &current).unwrap();
        assert!(ensure_device_offline_authorized(&connection).unwrap_err().contains("KIOSK_REVOKED"));
    }

    #[test]
    fn an_open_database_handle_checks_the_latest_committed_pairing_on_completion() {
        let path = std::env::temp_dir().join(format!("ct-kiosk-pair-lifecycle-{}.db", Uuid::new_v4()));
        let connect = || {
            let connection = Connection::open(&path).unwrap();
            connection.execute_batch("PRAGMA key = 'synthetic-lifecycle-fixture';").unwrap();
            connection
        };
        let mut earlier_request = connect();
        initialize_pairing_lifecycle_fixture(&earlier_request);
        let earlier_pairing = current_pairing(&earlier_request).unwrap().unwrap();

        let mut manager = connect();
        let update = manager.transaction().unwrap();
        update.execute_batch("DELETE FROM device_config; DELETE FROM local_state;").unwrap();
        store_pairing_configuration(
            &update, &pairing_for("synthetic-b", 15), "https://example.invalid/api/v1", "1",
        ).unwrap();
        set_config_value(&update, "pairing_generation", "manager-re-paired").unwrap();
        refresh_device_authorization(&update, &Utc::now().to_rfc3339(), 1).unwrap();
        update.commit().unwrap();

        assert_eq!(
            revoke_current_pairing(&mut earlier_request, &earlier_pairing).unwrap_err(),
            PAIRING_CHANGED,
        );
        ensure_device_offline_authorized(&manager).unwrap();
        drop(earlier_request);
        drop(manager);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn an_earlier_pairing_completion_preserves_the_current_recovery_attempt() {
        let connection = pairing_lifecycle_fixture();
        set_config_value(&connection, "pairing_code_pending", "synthetic").unwrap();
        set_config_value(&connection, "pairing_attempt_id", "current").unwrap();
        assert_eq!(
            ensure_pending_pairing_attempt(&connection, "synthetic", "previous").unwrap_err(),
            PAIRING_CHANGED,
        );
        assert_eq!(config_value(&connection, "pairing_attempt_id").unwrap().as_deref(), Some("current"));
        ensure_pending_pairing_attempt(&connection, "synthetic", "current").unwrap();
        connection.execute("INSERT INTO dashboard_guard(singleton) VALUES(1)", []).unwrap();
        assert_eq!(
            ensure_pending_pairing_attempt(&connection, "synthetic", "current").unwrap_err(),
            PAIRING_CHANGED,
        );
    }

    #[test]
    fn pairing_reservation_covers_the_pending_reply_and_local_completion() {
        use std::cell::Cell;

        let flight = PairingFlight::default();
        let dispatched = Cell::new(0);
        let issue_mock = || {
            let reservation = flight.reserve()?;
            dispatched.set(dispatched.get() + 1);
            Ok::<_, String>(reservation)
        };
        let first = issue_mock().unwrap();
        assert_eq!(
            issue_mock().err().unwrap(),
            "Pairing is already in progress. Wait for it to finish before retrying.",
        );

        let commit_mock = |receipt: &str| {
            assert_eq!(receipt, "synthetic-result");
            assert!(issue_mock().is_err(), "a reply must not release before local commit");
        };
        commit_mock("synthetic-result");
        assert_eq!(dispatched.get(), 1);
        drop(first);
        assert!(issue_mock().is_ok());
        assert_eq!(dispatched.get(), 2);
    }

    #[test]
    fn pairing_can_retry_sequentially_after_an_early_command_error() {
        fn failed_preparation(flight: &PairingFlight) -> Result<(), String> {
            let _reservation = flight.reserve()?;
            Err("synthetic preparation error".to_string())
        }

        let flight = PairingFlight::default();
        assert_eq!(failed_preparation(&flight).unwrap_err(), "synthetic preparation error");
        let retry = flight.reserve().unwrap();
        assert!(flight.reserve().is_err());
        drop(retry);
        assert!(flight.reserve().is_ok());
    }

    #[test]
    fn a_pairing_proof_and_pin_snapshot_use_the_same_prepared_material() {
        use ed25519_dalek::{Signature, Verifier, VerifyingKey};

        let key = SigningKey::from_bytes(&[17; 32]);
        let other_key = SigningKey::from_bytes(&[29; 32]);
        let pepper = [101; 32];
        let (advertised_key, proof) = pairing_wire_identity(&key, "synthetic-attempt", "synthetic-code");
        let public_bytes: [u8; 32] = BASE64.decode(advertised_key).unwrap().try_into().unwrap();
        let advertised = VerifyingKey::from_bytes(&public_bytes).unwrap();
        let proof = Signature::from_slice(&BASE64.decode(proof).unwrap()).unwrap();
        advertised.verify(b"chemisttasker:kiosk-pair-recovery:v1|synthetic-attempt|synthetic-code", &proof).unwrap();

        let snapshot = pairing_material_fingerprint(&key, &pepper);
        require_pairing_material(&snapshot, &key, &pepper).unwrap();
        assert_eq!(require_pairing_material(&snapshot, &other_key, &pepper).unwrap_err(), PAIRING_CHANGED);
        assert_eq!(require_pairing_material(&snapshot, &key, &[11; 32]).unwrap_err(), PAIRING_CHANGED);
    }

    #[test]
    fn incomplete_disconnection_cleanup_remains_retryable_without_creating_new_material() {
        let mut connection = pairing_lifecycle_fixture();
        let stage = connection.transaction().unwrap();
        stage.execute("DELETE FROM device_config", []).unwrap();
        set_config_value(&stage, PAIRING_CLEANUP_PENDING, "1").unwrap();
        stage.commit().unwrap();

        let partial = connection.transaction().unwrap();
        let mut calls = Vec::new();
        assert!(complete_pairing_cleanup(&partial, |account| {
            calls.push(account.to_string());
            if account == "device-signing-key" {
                return Err("synthetic secure-store retry".to_string());
            }
            Ok(())
        }).is_err());
        drop(partial);
        assert_eq!(calls, ["device-token", "device-signing-key"]);
        assert_eq!(config_value(&connection, PAIRING_CLEANUP_PENDING).unwrap().as_deref(), Some("1"));

        let retry = connection.transaction().unwrap();
        calls.clear();
        complete_pairing_cleanup(&retry, |account| { calls.push(account.to_string()); Ok(()) }).unwrap();
        retry.commit().unwrap();
        assert_eq!(calls, PAIRING_CREDENTIALS);
        assert_eq!(config_value(&connection, PAIRING_CLEANUP_PENDING).unwrap(), None);
    }

    #[test]
    fn a_cleanup_marker_never_deletes_a_current_pairings_credentials() {
        let connection = pairing_lifecycle_fixture();
        set_config_value(&connection, PAIRING_CLEANUP_PENDING, "1").unwrap();
        let result = complete_pairing_cleanup(&connection, |_| panic!("paired credentials must not be cleared"));
        assert!(result.unwrap_err().starts_with("RECOVERY_REQUIRED:"));
        assert!(current_pairing(&connection).unwrap().is_some());
    }

    fn disconnect_fixture(path: &std::path::Path) -> (Connection, KioskPairing) {
        let mut connection = Connection::open(path).unwrap();
        initialize_local_schema(&mut connection).unwrap();
        store_pairing_configuration(
            &connection, &pairing_for("synthetic-a", 11), "https://example.invalid/api/v1", "1",
        ).unwrap();
        let pairing = current_pairing(&connection).unwrap().unwrap();
        (connection, pairing)
    }

    fn insert_synthetic_event(connection: &Connection, sequence: i64, status: &str) {
        connection.execute(
            "INSERT INTO attendance_event
             (event_id, device_seq, payload_json, event_hash, signature, sync_status, created_at)
             VALUES (?1, ?2, '{}', 'synthetic-hash', 'synthetic-signature', ?3, ?4)",
            params![format!("synthetic-event-{sequence}"), sequence, status, Utc::now().to_rfc3339()],
        ).unwrap();
    }

    #[test]
    fn an_event_captured_while_disconnect_waits_on_the_network_is_never_cleared() {
        let path = std::env::temp_dir().join(format!("ct-kiosk-disconnect-{}.db", Uuid::new_v4()));
        let (mut disconnect, pairing) = disconnect_fixture(&path);
        insert_synthetic_event(&disconnect, 1, "RECEIVED");
        // disconnect_device's check before the revoke-self request passes.
        assert_eq!(pending_event_count(&disconnect).unwrap(), 0);
        // A staff capture on its own connection commits while that request is in flight.
        let capture = Connection::open(&path).unwrap();
        insert_synthetic_event(&capture, 2, "PENDING");
        drop(capture);

        let error = clear_disconnected_pairing(&mut disconnect, &pairing).unwrap_err();
        assert!(error.contains("1 attendance event"), "{error}");
        assert_eq!(pending_event_count(&disconnect).unwrap(), 1);
        assert!(current_pairing(&disconnect).unwrap().as_ref() == Some(&pairing));
        assert_eq!(config_value(&disconnect, PAIRING_CLEANUP_PENDING).unwrap(), None);
        drop(disconnect);
        // Restart: a late capture is retained, but confirmed revocation is durable.
        let reopened = Connection::open(&path).unwrap();
        assert_eq!(pending_event_count(&reopened).unwrap(), 1);
        assert_eq!(ensure_device_offline_authorized(&reopened).unwrap_err(), DEVICE_REVOKED);
        assert_eq!(refresh_device_authorization(&reopened, &Utc::now().to_rfc3339(), 24).unwrap_err(), DEVICE_REVOKED);
        assert_eq!(refresh_device_authorization_until(&reopened, &Utc::now().to_rfc3339()).unwrap_err(), DEVICE_REVOKED);
        assert_eq!(pending_event_count(&reopened).unwrap(), 1);
        drop(reopened);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn disconnect_clears_a_kiosk_whose_events_were_all_uploaded() {
        let path = std::env::temp_dir().join(format!("ct-kiosk-disconnect-{}.db", Uuid::new_v4()));
        let (mut disconnect, pairing) = disconnect_fixture(&path);
        insert_synthetic_event(&disconnect, 1, "RECEIVED");
        insert_synthetic_event(&disconnect, 2, "PERMANENT_REJECTION");
        clear_disconnected_pairing(&mut disconnect, &pairing).unwrap();
        assert!(!table_has_rows(&disconnect, "attendance_event").unwrap());
        assert!(current_pairing(&disconnect).unwrap().is_none());
        assert_eq!(config_value(&disconnect, PAIRING_CLEANUP_PENDING).unwrap().as_deref(), Some("1"));
        drop(disconnect);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn failed_sql_commit_restores_the_mocked_token_and_preserves_the_pending_attempt() {
        use std::cell::RefCell;

        let mut connection = pairing_lifecycle_fixture();
        connection.execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE permitted (id INTEGER PRIMARY KEY);
             CREATE TABLE required_target (id INTEGER REFERENCES permitted(id) DEFERRABLE INITIALLY DEFERRED);",
        ).unwrap();
        set_config_value(&connection, "pairing_attempt_id", "pending-synthetic-attempt").unwrap();
        let transaction = connection.transaction().unwrap();
        transaction.execute("INSERT INTO required_target(id) VALUES (11)", []).unwrap();
        transaction.execute("DELETE FROM local_state WHERE key='pairing_attempt_id'", []).unwrap();

        let token = RefCell::new(Some("prior-mocked-entry".to_string()));
        let result = commit_pairing_with_token(
            || Ok(token.borrow().clone()),
            |value| { token.replace(value.map(str::to_string)); Ok(()) },
            || transaction.commit().map_err(|error| error.to_string()),
            "new-mocked-entry",
        );
        assert!(result.unwrap_err().contains("FOREIGN KEY"));
        assert_eq!(token.borrow().as_deref(), Some("prior-mocked-entry"));
        assert_eq!(config_value(&connection, "pairing_attempt_id").unwrap().as_deref(), Some("pending-synthetic-attempt"));
    }

    #[test]
    fn committed_pairing_keeps_the_new_mocked_token() {
        use std::cell::RefCell;

        let token = RefCell::new(None::<String>);
        commit_pairing_with_token(
            || Ok(token.borrow().clone()),
            |value| { token.replace(value.map(str::to_string)); Ok(()) },
            || Ok(()),
            "new-mocked-entry",
        ).unwrap();
        assert_eq!(token.borrow().as_deref(), Some("new-mocked-entry"));
    }

    #[test]
    fn exact_online_worker_denials_require_existing_classification_and_extension_scope() {
        use reqwest::header::{HeaderMap, HeaderValue};

        let connection = pairing_lifecycle_fixture();
        let pairing = current_pairing(&connection).unwrap().unwrap();
        let invalid = r#"{"error":"Invalid worker identifier or PIN.","locked":false}"#;
        let locked = r#"{"error":"Worker PIN is temporarily locked.","locked":true}"#;
        let other_site = r#"{"error":"Worker has an active attendance session at another pharmacy."}"#;
        let mut headers = HeaderMap::new();
        assert!(matches!(exact_worker_denial(StatusCode::BAD_REQUEST, &headers, invalid, &pairing),
                         Some(WorkerDenial::LegacyObservedGrant)));
        headers.insert("x-kiosk-offline-denial-version", HeaderValue::from_static("1"));
        assert!(exact_worker_denial(StatusCode::BAD_REQUEST, &headers, invalid, &pairing).is_none());
        headers.insert("x-kiosk-offline-worker-denied-at", HeaderValue::from_static("2026-12-03T01:00:00Z"));
        headers.insert("x-kiosk-offline-denial-device", HeaderValue::from_static("synthetic-a"));
        headers.insert("x-kiosk-offline-denial-pharmacy", HeaderValue::from_static("12"));
        assert!(exact_worker_denial(StatusCode::BAD_REQUEST, &headers, invalid, &pairing).is_none());
        headers.insert("x-kiosk-offline-denial-pharmacy", HeaderValue::from_static("11"));
        for (status, body) in [(StatusCode::BAD_REQUEST, invalid), (StatusCode::BAD_REQUEST, locked),
                               (StatusCode::CONFLICT, other_site)] {
            assert!(matches!(exact_worker_denial(status, &headers, body, &pairing), Some(WorkerDenial::Scoped(_))));
        }
        assert!(exact_worker_denial(StatusCode::BAD_REQUEST, &headers, "malformed JSON", &pairing).is_none());
        assert!(exact_worker_denial(StatusCode::BAD_REQUEST, &headers, other_site, &pairing).is_none());
        for status in [StatusCode::TOO_MANY_REQUESTS, StatusCode::SERVICE_UNAVAILABLE, StatusCode::UNAUTHORIZED] {
            assert!(exact_worker_denial(status, &headers, invalid, &pairing).is_none());
        }
    }

    fn extension_policy_fixture() -> (Connection, KioskPairing, EnrollmentResponse) {
        let connection = pairing_lifecycle_fixture();
        let pairing = current_pairing(&connection).unwrap().unwrap();
        connection.execute_batch(
            "CREATE TABLE worker_credential(employee_id INTEGER PRIMARY KEY, identifier TEXT UNIQUE,
                credential_generation TEXT, server_verified_at TEXT);
             CREATE TABLE attendance_event(device_seq INTEGER PRIMARY KEY, status TEXT);
             INSERT INTO worker_credential VALUES
               (13, 'synthetic-one', 'synthetic-gen', '2026-12-03T00:00:00Z'),
               (14, 'synthetic-two', 'synthetic-gen-2', '2026-12-03T00:00:00Z');
             INSERT INTO attendance_event VALUES (1, 'PENDING');",
        ).unwrap();
        let enrollment = EnrollmentResponse {
            worker_id: 13, worker_name: "Synthetic worker".to_string(), pharmacy_id: pairing.pharmacy_id,
            is_clocked_in: false, is_on_break: false, verified_at: "2026-12-03T00:00:00Z".to_string(),
            offline_valid_until: "2026-12-04T00:00:00Z".to_string(),
            credential_generation: "synthetic-gen".to_string(),
            supports_signed_credential_generation: true,
            extended_offline_valid_until: Some("2026-12-05T00:00:00Z".to_string()),
        };
        (connection, pairing, enrollment)
    }

    #[test]
    fn a_worker_denial_only_clears_the_observed_worker_and_orders_late_positive_replies() {
        let (mut connection, pairing, mut enrollment) = extension_policy_fixture();
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        set_config_value(&connection, &worker_extension_key(14), "synthetic-other-cached-grant").unwrap();
        let observed = worker_credential_stamp(&connection, "Synthetic-One").unwrap().unwrap();
        clear_denied_worker_extension(
            &mut connection, &pairing, "Synthetic-One", Some(&observed),
            WorkerDenial::Scoped(parse_expiry("2026-12-03T00:03:00Z").unwrap()),
        ).unwrap();
        assert!(config_value(&connection, &worker_extension_key(13)).unwrap().is_none());
        assert!(config_value(&connection, &worker_extension_key(14)).unwrap().is_some());
        assert!(worker_credential_stamp(&connection, "synthetic-one").unwrap().is_some());
        let queue: i64 = connection.query_row("SELECT COUNT(*) FROM attendance_event", [], |row| row.get(0)).unwrap();
        assert_eq!(queue, 1);

        enrollment.verified_at = "2026-12-03T00:02:00Z".to_string();
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        assert!(config_value(&connection, &worker_extension_key(13)).unwrap().is_none());
        enrollment.verified_at = "2026-12-03T00:04:00Z".to_string();
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        assert!(config_value(&connection, &worker_extension_key(13)).unwrap().is_some());
        connection.execute(
            "UPDATE worker_credential SET server_verified_at=?1 WHERE employee_id=13",
            [&enrollment.verified_at],
        ).unwrap();
        clear_denied_worker_extension(
            &mut connection, &pairing, "synthetic-one", Some(&observed),
            WorkerDenial::LegacyObservedGrant,
        ).unwrap();
        assert!(config_value(&connection, &worker_extension_key(13)).unwrap().is_some());
    }

    #[test]
    fn concurrent_policy_observations_do_not_erase_newer_credentials_or_cross_opt_out() {
        let (connection, pairing, mut enrollment) = extension_policy_fixture();
        remember_bound_extension_policy(&connection, &pairing, Some(11), "2026-12-03T00:06:00Z", true).unwrap();
        enrollment.verified_at = "2026-12-03T00:04:00Z".to_string();
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        let good = config_value(&connection, &worker_extension_key(13)).unwrap().unwrap();
        connection.execute(
            "UPDATE worker_credential SET server_verified_at=?1 WHERE employee_id=13",
            [&enrollment.verified_at],
        ).unwrap();
        enrollment.verified_at = "2026-12-03T00:02:00Z".to_string();
        assert!(require_current_worker_enrollment(&connection, "synthetic-one", &enrollment).is_err());
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        assert_eq!(config_value(&connection, &worker_extension_key(13)).unwrap(), Some(good));

        // An intervening opt-out is newer than the saved worker authorization,
        // even though the device has already seen a later positive site policy.
        remember_bound_extension_policy(&connection, &pairing, Some(11), "2026-12-03T00:05:00Z", false).unwrap();
        assert_eq!(config_value(&connection, "offline_extension_enabled").unwrap().as_deref(), Some("1"));
        assert!(allow_worker_extension(
            &connection, &pairing, 13, Some("synthetic-gen"), Some("2026-12-03T00:04:00Z"),
            Some("2026-12-04T00:00:00Z"), parse_expiry("2026-12-04T12:00:00Z").unwrap(),
        ).is_err());
        enrollment.verified_at = "2026-12-03T00:07:00Z".to_string();
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        allow_worker_extension(
            &connection, &pairing, 13, Some("synthetic-gen"), Some("2026-12-03T00:07:00Z"),
            Some("2026-12-04T00:00:00Z"), parse_expiry("2026-12-04T12:00:00Z").unwrap(),
        ).unwrap();
    }

    #[test]
    fn positive_site_policy_needs_exact_pharmacy_without_touching_ordinary_authorization() {
        let (connection, pairing, enrollment) = extension_policy_fixture();
        set_config_value(&connection, "device_authorized_until", &enrollment.offline_valid_until).unwrap();
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        assert!(!remember_bound_extension_policy(&connection, &pairing, None, "2026-12-03T00:02:00Z", true).unwrap());
        assert!(config_value(&connection, &worker_extension_key(13)).unwrap().is_none());
        assert!(!remember_bound_extension_policy(&connection, &pairing, Some(12), "2026-12-03T00:03:00Z", true).unwrap());
        assert_eq!(config_value(&connection, "offline_extension_enabled").unwrap().as_deref(), Some("0"));
        assert_eq!(config_value(&connection, "device_authorized_until").unwrap(),
                   Some(enrollment.offline_valid_until));
        assert!(remember_bound_extension_policy(&connection, &pairing, Some(11), "2026-12-03T00:04:00Z", true).unwrap());
        assert!(config_value(&connection, &worker_extension_key(13)).unwrap().is_none());
        let marked_incomplete: SyncResponse = serde_json::from_value(json!({
            "device_id": "synthetic-a", "acknowledged_through": 0,
            "server_time": "2026-12-03T00:05:00Z", "results": [],
            "pharmacy_id": 11, "offline_extension_enabled": true,
        })).unwrap();
        remember_sync_extension_policy(&connection, &pairing, &marked_incomplete).unwrap();
        assert_eq!(config_value(&connection, "offline_extension_enabled").unwrap().as_deref(), Some("0"));
    }

    #[test]
    fn extension_requires_a_definite_transport_outage_and_a_trusted_current_clock() {
        assert!(definite_offline_transport(ErrorKind::NetworkUnreachable));
        assert!(definite_offline_transport(ErrorKind::HostUnreachable));
        for uncertain in [ErrorKind::TimedOut, ErrorKind::ConnectionRefused, ErrorKind::InvalidData,
                          ErrorKind::PermissionDenied, ErrorKind::Other] {
            assert!(!definite_offline_transport(uncertain));
        }
        let wall = parse_expiry("2026-12-03T00:00:00Z").unwrap();
        assert!(extended_time(wall, None).is_none());
        assert!(extended_time(wall, Some(wall + ChronoDuration::minutes(6))).is_none());
        assert_eq!(extended_time(wall, Some(wall - ChronoDuration::minutes(1))), Some(wall));
        assert_eq!(extended_time(wall, Some(wall + ChronoDuration::minutes(1))),
                   Some(wall + ChronoDuration::minutes(1)));
    }

    #[test]
    fn extended_grant_is_fixed_and_bound_to_the_worker_and_current_pairing() {
        let connection = pairing_lifecycle_fixture();
        let pairing = current_pairing(&connection).unwrap().unwrap();
        let verified = "2026-12-03T00:00:00Z";
        let baseline = "2026-12-04T00:00:00Z";
        let extended = "2026-12-05T00:00:00Z";
        let enrollment = EnrollmentResponse {
            worker_id: 13, worker_name: "Synthetic worker".to_string(), pharmacy_id: pairing.pharmacy_id,
            is_clocked_in: false, is_on_break: false, verified_at: verified.to_string(),
            offline_valid_until: baseline.to_string(), credential_generation: "synthetic-gen".to_string(),
            supports_signed_credential_generation: true,
            extended_offline_valid_until: Some(extended.to_string()),
        };
        let within = parse_expiry("2026-12-04T12:00:00Z").unwrap();
        let fixed = |pairing: &KioskPairing, worker, credential, now| allow_worker_extension(
            &connection, pairing, worker, Some(credential), Some(verified), Some(baseline), now,
        );
        assert!(fixed(&pairing, 13, "synthetic-gen", within).is_err());
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        fixed(&pairing, 13, "synthetic-gen", within).unwrap();
        assert!(fixed(&pairing, 12, "synthetic-gen", within).is_err());
        assert!(fixed(&pairing, 13, "old-gen", within).is_err());
        assert!(fixed(&pairing, 13, "synthetic-gen", parse_expiry(extended).unwrap()).is_err());
        assert!(fixed_extension_expiry(verified, baseline, "2026-12-06T00:00:00Z").is_some());
        assert!(fixed_extension_expiry(verified, baseline, "2026-12-06T01:00:00Z").is_none());
        assert!(fixed_extension_expiry(verified, baseline, "2026-12-11T00:00:00Z").is_none());
        set_config_value(&connection, "pairing_generation", "new-pair").unwrap();
        let new_pairing = current_pairing(&connection).unwrap().unwrap();
        assert!(fixed(&new_pairing, 13, "synthetic-gen", within).is_err());
    }

    #[test]
    fn extension_is_revalidated_inside_the_queue_write_reservation() {
        let mut connection = pairing_lifecycle_fixture();
        connection.execute_batch(
            "CREATE TABLE clock_anchor (singleton INTEGER PRIMARY KEY, server_utc TEXT,
               boot_session_id TEXT, monotonic_elapsed_ms INTEGER);
             CREATE TABLE worker_credential (employee_id INTEGER PRIMARY KEY,
               credential_generation TEXT, server_verified_at TEXT, offline_valid_until TEXT);
             CREATE TABLE worker_local_state (employee_id INTEGER PRIMARY KEY,
               needs_reconciliation INTEGER NOT NULL);",
        ).unwrap();
        let runtime = RuntimeState {
            boot_session_id: "synthetic-boot".to_string(),
            boot_started: Instant::now(),
            sync_lock: tokio::sync::Mutex::new(()),
            capture_lock: tokio::sync::Mutex::new(()),
            pairing_flight: PairingFlight::default(),
        };
        let wall = Utc::now();
        let verified = (wall - ChronoDuration::hours(36)).to_rfc3339();
        let normal = (wall - ChronoDuration::hours(12)).to_rfc3339();
        let extended = (wall + ChronoDuration::hours(12)).to_rfc3339();
        let pairing = current_pairing(&connection).unwrap().unwrap();
        let enrollment = EnrollmentResponse {
            worker_id: 22, worker_name: "Synthetic worker".to_string(), pharmacy_id: pairing.pharmacy_id,
            is_clocked_in: false, is_on_break: false, verified_at: verified.clone(),
            offline_valid_until: normal.clone(), credential_generation: "synthetic-worker-gen".to_string(),
            supports_signed_credential_generation: true,
            extended_offline_valid_until: Some(extended),
        };
        connection.execute(
            "INSERT INTO clock_anchor VALUES (1, ?1, ?2, 0)",
            params![wall.to_rfc3339(), runtime.boot_session_id],
        ).unwrap();
        connection.execute(
            "INSERT INTO worker_credential VALUES (22, 'synthetic-worker-gen', ?1, ?2)",
            params![verified, normal],
        ).unwrap();
        set_config_value(&connection, "device_authorized_until", &normal).unwrap();
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        let writing = current_pairing_transaction(&mut connection, &pairing).unwrap();
        verify_extension_for_queue(&writing, &runtime, &pairing, 22, Some("synthetic-worker-gen"), wall).unwrap();
        assert!(verify_extension_for_queue(&writing, &runtime, &pairing, 22, Some("older-worker-gen"), wall).is_err());
        writing.commit().unwrap();

        mark_device_revoked(&connection).unwrap();
        let revoked = current_pairing_transaction(&mut connection, &pairing).unwrap();
        assert_eq!(verify_extension_for_queue(&revoked, &runtime, &pairing, 22, Some("synthetic-worker-gen"), wall)
                   .unwrap_err(), DEVICE_REVOKED);
    }

    #[test]
    fn newer_opt_out_and_known_revocation_clear_previous_extra_grants() {
        let connection = pairing_lifecycle_fixture();
        let pairing = current_pairing(&connection).unwrap().unwrap();
        let enrollment = EnrollmentResponse {
            worker_id: 13, worker_name: "Synthetic worker".to_string(), pharmacy_id: pairing.pharmacy_id,
            is_clocked_in: false, is_on_break: false, verified_at: "2026-12-03T00:00:00Z".to_string(),
            offline_valid_until: "2026-12-04T00:00:00Z".to_string(),
            credential_generation: "synthetic-gen".to_string(),
            supports_signed_credential_generation: true,
            extended_offline_valid_until: Some("2026-12-05T00:00:00Z".to_string()),
        };
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        assert!(config_value(&connection, "extended_offline_worker:13").unwrap().is_some());
        remember_extension_policy(&connection, "2026-12-03T00:01:00Z", false).unwrap();
        remember_worker_extension(&connection, &pairing, &enrollment).unwrap();
        assert!(config_value(&connection, "extended_offline_worker:13").unwrap().is_none());
        let mut fresh = enrollment;
        fresh.verified_at = "2026-12-03T00:01:00Z".to_string();
        remember_worker_extension(&connection, &pairing, &fresh).unwrap();
        assert!(config_value(&connection, "extended_offline_worker:13").unwrap().is_none());
        fresh.verified_at = "2026-12-03T00:02:00Z".to_string();
        remember_worker_extension(&connection, &pairing, &fresh).unwrap();
        assert!(config_value(&connection, "extended_offline_worker:13").unwrap().is_some());
        mark_device_revoked(&connection).unwrap();
        assert!(config_value(&connection, "extended_offline_worker:13").unwrap().is_none());
        assert!(!remember_extension_policy(&connection, "2026-12-03T00:03:00Z", true).unwrap());
    }

    #[test]
    fn device_authorization_lease_blocks_expired_and_revoked_kiosks() {
        let connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch(
                "CREATE TABLE local_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
            )
            .unwrap();

        refresh_device_authorization(&connection, &Utc::now().to_rfc3339(), 1).unwrap();
        assert!(ensure_device_offline_authorized(&connection).is_ok());

        set_config_value(
            &connection,
            "device_authorized_until",
            &(Utc::now() - ChronoDuration::minutes(1)).to_rfc3339(),
        )
        .unwrap();
        assert!(ensure_device_offline_authorized(&connection)
            .unwrap_err()
            .contains("authorization expired"));

        refresh_device_authorization(&connection, &Utc::now().to_rfc3339(), 1).unwrap();
        mark_device_revoked(&connection).unwrap();
        assert!(ensure_device_offline_authorized(&connection)
            .unwrap_err()
            .contains("KIOSK_REVOKED"));
    }

    #[test]
    fn preparation_resumes_only_unresolved_requests_for_all_actions() {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(
            "CREATE TABLE capture_request (
               request_id TEXT PRIMARY KEY, identifier_hash TEXT, requested_action TEXT,
               status TEXT DEFAULT 'PREPARED', employee_id INTEGER, event_id TEXT, created_at TEXT);"
        ).unwrap();
        for action in ["CLOCK_IN", "BREAK_START", "BREAK_END", "CLOCK_OUT"] {
            let first =
                prepare_capture_request_from(&connection, "worker@example.test", action).unwrap();
            assert_eq!(
                prepare_capture_request_from(&connection, "worker@example.test", action).unwrap(),
                first
            );
            connection
                .execute(
                    "UPDATE capture_request SET status='COMMITTED' WHERE request_id=?1",
                    [&first],
                )
                .unwrap();
            assert_eq!(
                prepare_capture_request_from(&connection, "worker@example.test", action).unwrap(),
                first
            );
            connection
                .execute(
                    "UPDATE capture_request SET status='RECEIPT_CONFIRMED' WHERE request_id=?1",
                    [&first],
                )
                .unwrap();
            let second =
                prepare_capture_request_from(&connection, "worker@example.test", action).unwrap();
            assert_ne!(second, first, "confirmed {action} must not be reused");
        }
    }

    #[test]
    fn local_schema_migration_preserves_duplicate_legacy_requests() {
        let mut connection = Connection::open_in_memory().unwrap();
        connection
            .execute_batch(
                "CREATE TABLE capture_request (
                    request_id TEXT PRIMARY KEY, identifier_hash TEXT NOT NULL,
                    requested_action TEXT NOT NULL, status TEXT NOT NULL,
                    employee_id INTEGER, event_id TEXT, created_at TEXT NOT NULL,
                    completed_at TEXT
                );
                CREATE TABLE local_schema_migration (
                    version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL
                );
                INSERT INTO capture_request VALUES
                    ('one', 'worker', 'CLOCK_IN', 'COMMITTED', 1, 'event-one', '2026-09-15T00:00:00Z', NULL),
                    ('two', 'worker', 'CLOCK_IN', 'COMMITTED', 1, 'event-two', '2026-09-16T00:00:00Z', NULL),
                    ('three', 'worker', 'CLOCK_OUT', 'PREPARED', NULL, NULL, '2026-09-16T00:00:00Z', NULL);",
            )
            .unwrap();

        migrate_local_schema(&mut connection).unwrap();
        let legacy_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM capture_request WHERE status = 'LEGACY_COMMITTED'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(legacy_count, 2);
        let index_exists: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' AND name = 'capture_request_pending_lookup'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(index_exists, 1);
    }
}
