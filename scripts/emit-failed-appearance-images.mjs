// Read-only diagnostic for synthetic Windows appearance fixtures. Never updates references.
import { closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const PREFIX = 'CT_APPEARANCE_PNG_V1 ';
const ROOT = realpathSync(path.resolve(import.meta.dirname, '..'));
const E2E = path.join(ROOT, 'frontend_web', 'e2e');
const RESULTS = path.join(E2E, 'test-results');
const BASELINES = path.join(E2E, 'frontend-appearance.spec.mjs-snapshots');
const REPORT = path.join(RESULTS, 'appearance-diagnostic.json');
const LIMITS = Object.freeze({ report_bytes: 8 * 1024 * 1024, image_bytes: 2 * 1024 * 1024,
  total_bytes: 12 * 1024 * 1024, fixtures: 24, chunks_chars: 12288 });
const TITLE = /^(invoices|invoice-review|pharmacy-overview|pharmacy-settings|chat|shift-filters) (light|dark) (390|1440)px keeps its appearance$/;
const stats = { failed_fixtures: 0, emitted_images: 0, emitted_bytes: 0, omitted_images: 0, errors: 0 };
const emit = value => console.log(PREFIX + JSON.stringify(value));
const hash = value => createHash('sha256').update(value).digest('hex');
const relative = file => path.relative(ROOT, file).split(path.sep).join('/');
function refuse(code) { const error = new Error(code); error.diagnosticCode = code; throw error; }
function errorCode(error) {
  return error?.diagnosticCode || ({ ENOENT: 'MISSING_FILE', EACCES: 'READ_DENIED' }[error?.code]) || 'DIAGNOSTIC_ERROR';
}
function contained(root, target) {
  const suffix = path.relative(root, target);
  return Boolean(suffix) && !path.isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith('..' + path.sep);
}
function readBounded(file, allowedRoot, limit) {
  const absolute = path.resolve(file);
  if (!contained(allowedRoot, absolute) || !contained(ROOT, absolute)) refuse('PATH_OUTSIDE_ALLOWED_ROOT');
  let cursor = ROOT;
  const pieces = path.relative(ROOT, absolute).split(path.sep);
  for (let index = 0; index < pieces.length; index++) {
    cursor = path.join(cursor, pieces[index]);
    const entry = lstatSync(cursor);
    if (entry.isSymbolicLink()) refuse('SYMLINK_REFUSED');
    if (index < pieces.length - 1 ? !entry.isDirectory() : !entry.isFile()) refuse('UNEXPECTED_FILE_TYPE');
  }
  const resolved = realpathSync(absolute);
  if (!contained(allowedRoot, resolved) || !contained(ROOT, resolved)) refuse('RESOLVED_PATH_OUTSIDE_ALLOWED_ROOT');
  const stated = lstatSync(resolved);
  if (stated.size > limit) refuse('FILE_SIZE_LIMIT');
  const descriptor = openSync(resolved, 'r');
  try {
    const opened = fstatSync(descriptor);
    if (!opened.isFile() || opened.dev !== stated.dev || opened.ino !== stated.ino
        || opened.size !== stated.size || opened.size > limit
        || realpathSync(absolute) !== resolved) refuse('FILE_CHANGED_OR_TOO_LARGE');
    const bytes = Buffer.alloc(opened.size);
    let offset = 0;
    while (offset < bytes.length) {
      const read = readSync(descriptor, bytes, offset, bytes.length - offset, offset);
      if (!read) refuse('FILE_CHANGED_DURING_READ');
      offset += read;
    }
    const after = fstatSync(descriptor);
    if (after.size !== opened.size || after.mtimeMs !== opened.mtimeMs) refuse('FILE_CHANGED_DURING_READ');
    return bytes;
  } finally {
    closeSync(descriptor);
  }
}
function pngDimensions(bytes) {
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      || bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR'
      || !bytes.subarray(-12).equals(Buffer.from('0000000049454e44ae426082', 'hex'))) refuse('INVALID_PNG_HEADER');
  let crc = 0xffffffff;
  for (const octet of bytes.subarray(12, 29)) {
    crc ^= octet;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  if (((crc ^ 0xffffffff) >>> 0) !== bytes.readUInt32BE(29)) refuse('INVALID_PNG_IHDR_CRC');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  const depth = bytes[24], colour = bytes[25];
  const depths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  if (!depths[colour]?.includes(depth) || bytes[26] !== 0 || bytes[27] !== 0 || bytes[28] > 1
      || width < 1 || height < 1 || width > 8192 || height > 8192 || width * height > 16 * 1024 * 1024) refuse('INVALID_PNG_DIMENSIONS');
  return { width, height };
}
function attachmentBytes(attachment, custom) {
  if (attachment.contentType !== 'image/png') refuse('UNEXPECTED_CONTENT_TYPE');
  if (typeof attachment.path === 'string') {
    if (!attachment.path || /[\u0000-\u001f\u007f]/.test(attachment.path)) refuse('INVALID_ATTACHMENT_PATH');
    const file = path.resolve(E2E, attachment.path);
    if (!contained(RESULTS, file)) refuse('ATTACHMENT_OUTSIDE_TEST_RESULTS');
    const parts = path.relative(RESULTS, file).split(path.sep);
    if (!/^frontend-appearance-[A-Za-z0-9_-]+$/.test(parts[0]) || parts.length < 2
        || path.extname(file).toLowerCase() !== '.png') refuse('NOT_AN_APPEARANCE_PNG');
    return { bytes: readBounded(file, RESULTS, LIMITS.image_bytes), path: relative(file), storage: 'file' };
  }
  // Playwright 1.63 JSON serializes body-only custom attachments as base64.
  if (!custom || typeof attachment.body !== 'string' || attachment.body.length > Math.ceil(LIMITS.image_bytes / 3) * 4
      || attachment.body.length % 4 !== 0) refuse('INVALID_ATTACHMENT_BODY');
  const bytes = Buffer.from(attachment.body, 'base64');
  if (bytes.length > LIMITS.image_bytes || bytes.toString('base64') !== attachment.body) refuse('INVALID_ATTACHMENT_BODY');
  return { bytes, path: relative(REPORT), storage: 'report_body', attachment_name: attachment.name };
}
function failures(report) {
  if (!report?.config || typeof report.config.rootDir !== 'string'
      || path.relative(E2E, path.resolve(report.config.rootDir)) !== '') refuse('UNEXPECTED_REPORT_ROOT');
  const found = new Map();
  let visited = 0;
  function walk(suites, depth = 0) {
    if (!Array.isArray(suites) || depth > 8) refuse('INVALID_REPORT_SUITES');
    for (const suite of suites) {
      if (++visited > 256) refuse('REPORT_TRAVERSAL_LIMIT');
      for (const spec of suite.specs || []) {
        if (++visited > 256) refuse('REPORT_TRAVERSAL_LIMIT');
        if (spec.file !== 'frontend-appearance.spec.mjs' || typeof spec.title !== 'string') continue;
        const match = TITLE.exec(spec.title);
        if (!match) continue;
        for (const test of spec.tests || []) {
          if (test.projectName !== 'chromium' || test.status !== 'unexpected' || test.expectedStatus !== 'passed') continue;
          const result = test.results?.at(-1);
          if (!result || !['failed', 'timedOut', 'interrupted'].includes(result.status)
              || !Number.isInteger(result.retry) || result.retry < 0 || result.retry > 10) refuse('INVALID_FINAL_RETRY');
          const stem = match[1] + '-' + match[2] + '-' + match[3];
          if (found.has(stem) || found.size >= LIMITS.fixtures) refuse('DUPLICATE_OR_EXCESS_FIXTURE');
          found.set(stem, { stem, title: spec.title, view: match[1], viewport_width: Number(match[3]), result });
        }
      }
      if (suite.suites) walk(suite.suites, depth + 1);
    }
  }
  walk(report.suites);
  return [...found.values()].sort((a, b) => a.stem.localeCompare(b.stem));
}
function writeImage(identity, fixture, kind, image) {
  const dimensions = pngDimensions(image.bytes);
  const sha256 = hash(image.bytes);
  const metadata = { ...identity, fixture: fixture.title, retry: fixture.result.retry, kind,
    path: image.path, storage: image.storage, ...(image.attachment_name ? { attachment_name: image.attachment_name } : {}),
    bytes: image.bytes.length, sha256, ...dimensions };
  if (stats.emitted_bytes + image.bytes.length > LIMITS.total_bytes) {
    stats.omitted_images++;
    emit({ type: 'OMITTED', ...metadata, reason: 'TOTAL_BYTE_LIMIT' });
    return;
  }
  const id = hash(identity.source_sha + ':' + fixture.stem + ':' + fixture.result.retry + ':' + kind + ':' + sha256);
  const base64 = image.bytes.toString('base64');
  const chunks = Math.ceil(base64.length / LIMITS.chunks_chars);
  emit({ type: 'BEGIN', id, ...metadata, encoding: 'base64', chunks });
  for (let index = 0; index < chunks; index++) emit({ type: 'CHUNK', id, index,
    data: base64.slice(index * LIMITS.chunks_chars, (index + 1) * LIMITS.chunks_chars) });
  emit({ type: 'END', id, sha256, chunks, bytes: image.bytes.length });
  stats.emitted_images++;
  stats.emitted_bytes += image.bytes.length;
}
try {
  const source_sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1024 }).trim();
  if (!/^[0-9a-f]{40}$/.test(source_sha)) refuse('INVALID_SOURCE_SHA');
  const numericEnv = name => /^\d{1,20}$/.test(process.env[name] || '') ? process.env[name] : null;
  const identity = { source_sha, run_id: numericEnv('GITHUB_RUN_ID'), run_attempt: numericEnv('GITHUB_RUN_ATTEMPT') };
  const reportBytes = readBounded(REPORT, RESULTS, LIMITS.report_bytes);
  const report = JSON.parse(reportBytes.toString('utf8'));
  const selected = failures(report);
  if (!selected.length) refuse('NO_FAILED_APPEARANCE_RESULTS');
  stats.failed_fixtures = selected.length;
  emit({ type: 'MANIFEST', ...identity, report_path: relative(REPORT), report_sha256: hash(reportBytes),
    failed_fixtures: selected.length, final_retry_only: true, limits: LIMITS,
    reference_capture_sha: '25ef200f0c32b2b6fc764a4d05a648b604038794',
    reference_policy: 'Captured approved source plus checksum-reviewed chat, shift and cancellation-navigation reference overrides.' });
  for (const fixture of selected) {
    const attachments = fixture.result.attachments;
    if (!Array.isArray(attachments) || attachments.length > 32) {
      stats.errors++;
      emit({ type: 'ERROR', ...identity, fixture: fixture.title, reason: 'INVALID_ATTACHMENTS' });
      continue;
    }
    const custom = fixture.viewport_width === 1440 && ['invoices', 'shift-filters'].includes(fixture.view);
    for (const kind of ['expected', 'actual', 'diff']) {
      try {
        let image;
        if (kind === 'expected') {
          const file = path.join(BASELINES, fixture.stem + '-chromium-win32.png');
          image = { bytes: readBounded(file, BASELINES, LIMITS.image_bytes), path: relative(file), storage: 'file' };
        } else {
          const name = custom ? (kind === 'actual' ? 'actual' : 'outside-date-text-diff') : fixture.stem + '-' + kind + '.png';
          const candidates = attachments.filter(item => item.name === name && item.contentType === 'image/png');
          if (candidates.length !== 1) refuse('MISSING_OR_AMBIGUOUS_IMAGE');
          image = attachmentBytes(candidates[0], custom);
        }
        writeImage(identity, fixture, kind, image);
      } catch (error) {
        stats.errors++;
        emit({ type: 'ERROR', ...identity, fixture: fixture.title, retry: fixture.result.retry, kind, reason: errorCode(error) });
      }
    }
  }
} catch (error) {
  stats.errors++;
  emit({ type: 'ERROR', reason: errorCode(error) });
}
emit({ type: 'SUMMARY', ...stats, complete: stats.errors === 0 && stats.omitted_images === 0 });
if (stats.errors || stats.omitted_images) process.exitCode = 1;
