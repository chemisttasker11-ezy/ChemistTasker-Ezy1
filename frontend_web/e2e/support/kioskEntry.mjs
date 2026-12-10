// An explicit standalone runner uses its own acceptance build. The fallback supports
// existing local browser-only preview and external kiosk.html fixture invocations.
export function standaloneKioskUrl(baseURL) {
  const standaloneOrigin = process.env.PLAYWRIGHT_KIOSK_ORIGIN;
  return standaloneOrigin
    ? new URL('/kiosk.html', standaloneOrigin)
    : new URL(process.env.PLAYWRIGHT_KIOSK_ENTRY || '/kiosk', baseURL);
}
