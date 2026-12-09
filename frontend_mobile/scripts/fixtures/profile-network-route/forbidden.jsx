function forbidden() { window.unexpected.push('native QR action'); throw Error('Native QR must not run in web fallback'); }
export default function Unsupported() { return forbidden(); }
export const useCameraPermissions=forbidden, CameraView=forbidden, loadPendingProfileQr=forbidden;
export class ProfileQrStorageError extends Error {}
