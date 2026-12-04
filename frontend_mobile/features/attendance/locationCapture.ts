import type * as Location from 'expo-location';

export type LocationPolicy = { max_accuracy_m: number; max_age_seconds: number };
type LocationProvider = Pick<typeof Location, 'getForegroundPermissionsAsync' | 'requestForegroundPermissionsAsync' | 'getCurrentPositionAsync' | 'Accuracy'>;

export class LocationCaptureError extends Error {
  constructor(public readonly code: string, message: string) { super(message); }
}

/** One fresh foreground fix after an explicit tap. Never watches, caches or persists coordinates. */
export async function captureForegroundLocation(
  policy: LocationPolicy,
  isCurrent: () => boolean,
  provider?: LocationProvider,
) {
  const guard = () => {
    if (!isCurrent()) throw new LocationCaptureError('SCOPE_CHANGED', 'This account or screen changed. Open the booking again.');
  };
  guard();
  const location = provider ?? await import('expo-location').catch(() => {
    throw new LocationCaptureError('MODULE_UNAVAILABLE', 'Update the installed app to use location attendance. Kiosk clocking is still available.');
  });
  guard();
  let permission = await location.getForegroundPermissionsAsync();
  guard();
  // Android can briefly leave the foreground to service even an already-granted
  // permission request. Read the current grant first; preserve the background
  // cancellation guard whenever an actual permission request is needed.
  if (!permission.granted) {
    permission = await location.requestForegroundPermissionsAsync();
    guard();
  }
  if (!permission.granted) throw new LocationCaptureError('PERMISSION_DENIED',
    'Location permission was not granted. You can allow it in device settings or use the pharmacy kiosk.');
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const fix = await Promise.race([
      location.getCurrentPositionAsync({ accuracy: location.Accuracy.High }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new LocationCaptureError('LOCATION_TIMEOUT',
          'A fresh location could not be found. Check location services and try again.')), 25000);
      }),
    ]);
    guard();
    const { latitude, longitude, accuracy } = fix.coords;
    const age = Date.now() - fix.timestamp;
    if (fix.mocked) throw new LocationCaptureError('LOCATION_MOCKED', 'Your device reported a simulated location. Use a genuine location fix or the kiosk.');
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
      || accuracy == null || !Number.isFinite(accuracy) || accuracy < 0) {
      throw new LocationCaptureError('LOCATION_INVALID', 'Your device did not return a usable location. Try again.');
    }
    if (accuracy > policy.max_accuracy_m) throw new LocationCaptureError('LOCATION_INACCURATE',
      'Your location is not accurate enough. Move to a place with a clearer GPS signal and try again.');
    if (!Number.isFinite(age) || age < 0 || age > policy.max_age_seconds * 1000) {
      throw new LocationCaptureError('LOCATION_STALE', 'Your location fix is out of date. Check your device clock and try again.');
    }
    return { latitude, longitude, accuracy_m: accuracy, observed_at: new Date(fix.timestamp).toISOString(), mocked: false };
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

const messages: Record<string, string> = {
  LOCATION_NOT_CONFIGURED: 'Location clocking is not enabled yet. Use the pharmacy kiosk or ask the pharmacy to review your attendance.',
  LOCATION_UNAVAILABLE: 'Location clocking is unavailable for this booking. Refresh it or use an existing attendance option.',
  PHARMACY_LOCATION_UNAVAILABLE: 'The pharmacy does not have a usable location. Ask the pharmacy to check its address or use the kiosk.',
  LOCATION_INACCURATE: 'Your location is not accurate enough. Move to a place with a clearer GPS signal and try again.',
  LOCATION_STALE: 'Your location fix is out of date. Check your device clock and try again.',
  LOCATION_OUTSIDE_AREA: 'Your location is outside the permitted pharmacy area. Check that you have selected the correct booking.',
  LOCATION_MOCKED: 'Your device reported a simulated location. Use a genuine location fix or the kiosk.',
  LOCATION_CHALLENGE_EXPIRED: 'The location check expired. Start a new location check.',
  LOCATION_CHALLENGE_INVALID: 'The location check is no longer valid. Refresh the booking and try again.',
  BOOKING_CHANGED: 'This booking has changed. Refresh it before recording attendance.',
  ALREADY_CLOCKED_IN: 'You are already clocked in. Refresh to review your active session.',
  ALREADY_CLOCKED_OUT: 'You are already clocked out. Refresh to review your attendance history.',
  STALE_CONFIRMATION: 'Your attendance changed. Refresh before choosing the next action.',
  OUTSIDE_ATTENDANCE_WINDOW: 'This booking is outside its permitted attendance window. Ask the pharmacy to review your attendance.',
  OTHER_ATTENDANCE_ACTIVE: 'Another attendance session is active. Finish or correct that session before clocking in here.',
  ATTENDANCE_CHANGED: 'Your attendance changed while recording. Refresh and review the session before trying again.',
  IDEMPOTENCY_PAYLOAD_MISMATCH: 'This request changed while it was being sent. Refresh your attendance before trying again.',
};

export function locationErrorMessage(error: unknown): string {
  if (error instanceof LocationCaptureError) return error.message;
  const value = error as { status?: number; payload?: { code?: string } };
  if (value?.payload?.code && messages[value.payload.code]) return messages[value.payload.code];
  if (value?.status === 401) return 'Your session ended. Sign in again to record attendance.';
  if (value?.status === 403 || value?.status === 404) return 'This booking is not available to your account. Refresh your confirmed shifts.';
  return 'Attendance could not be confirmed. Check your connection and retry the same request before starting another action.';
}
