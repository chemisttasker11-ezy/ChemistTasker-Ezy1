# Inline recovery pilot for dashboard content states

Use `presentation="inline"` when the state replaces content **inside** an existing
work area, for example, a filtered list of timesheets or one unavailable
pharmacy-period summary. The icon tone, typefaces, dark mode and table/page
hierarchy are inherited from the existing Vite dashboard theme. Use the default
centered card where the state is the principal content of the page. Loading
still uses the existing skeleton; this opt-in does not change any caller today.

```tsx
<DashboardContentState
  kind="empty"
  presentation="inline"
  title="No timesheets match"
  description="Try another name or approval status."
  actionLabel="Clear filters"
  onAction={clearCurrentFilters}
/>
```

- Pick the heading/copy from the real server or filter state. A failed load is
  not an empty list, and a denied read should not offer a futile retry.
- Supply the exact next step as a label and a callback. Keep labels specific and
  short; use a secondary action only for a different useful next step. A
  missing callback never produces an action; the primitive takes no ownership
  of retry, submission, focus restoration, or authorisation.
- Inline puts the message in one alert/status region and the buttons outside
  it. Keyboard rings are stable, targets are at least 44 px, and reduced-motion
  users get no button transition. The icon and text can stack in narrow
  containers independently of viewport size, including expanded text.
- Before applying this to a screen, verify its actual role, scope, action
  outcome and composition on that route, including 320/390px and desktop. This
  component fixture does **not** verify any route or installed device.

From `frontend_web`, with the existing Web and e2e dependencies and Playwright
Chromium installed:

```sh
node e2e/component-content-state.mjs
```

Set `CONTENT_STATE_CHROMIUM` to a local Chromium executable when needed.
`CONTENT_STATE_EVIDENCE` optionally collects screenshots. The script builds a
static synthetic fixture in a temporary directory and intercepts all network
traffic except the fixture server.
