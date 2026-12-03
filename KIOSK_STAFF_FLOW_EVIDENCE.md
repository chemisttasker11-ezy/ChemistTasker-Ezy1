# Kiosk staff-first design review

The exact baseline is `8207ad7dc57c3a31fb799fce2fbe8c7ee19aa3b9`.
The revised patch touches only the paired kiosk page, mounted help-policy tests
and its Chromium presentation suite. The immutable patch is
`kiosk-8207ad7.patch`; the exact revised blob identities are in
`tested-blobs.txt` ordered as page, mounted test and Chromium spec.

The signed-in staff counter is a single bright matte surface with a restrained
navy masthead. Its main paths are **Scan in the ChemistTasker app** and **Use
your staff PIN**. The scan field stays high contrast with an explicit quiet
zone. Date and time remain pharmacy-local where the kiosk has that authority.
No online status or ticking countdown tells workers to do something they do
not need to do. The right column has directly labelled staff credentials,
action selection, a full-size keypad and a clear confirmation button.
Break choices and PIN recovery are present but visually secondary. The native
help disclosure contains the still-authoritative booked-locum, new-staff,
unbooked-cover and offline eligibility rules without exposing private
invitations on a shared terminal.

A failed code has an immediate alternative and retry, with no claim that
arbitrary staff can get a PIN. The offline browser presents a manager next
step, not an unavailable PIN form. Native offline copy conditionally directs
staff who normally use a PIN; the native bridge still decides. Expired QR
symbols vanish while a new code is pending; revocation exposes repair through
the existing protected manager entry. The worker receipt only says an entry
awaits sending if the bridge confirms it is queued. Existing accepted / prior /
review-needed / rejected / unconfirmed manager receipts and the pending-evidence
disconnect guard remain unchanged. No clock or capture handlers, permissions,
provider settings, sync rules, request shapes, routes, or deployed site changed.

Paired before/after PNGs use the exact same built kiosk entry, age/role-free
fictional data, fixed visible pharmacy time and browser configuration for 390×960
working and failed QR plus 1280×800 ready desktop. The desktop shell is a
Chromium Tauri bridge mock, not the Windows executable. The QA does not
substitute for physical-device camera scanning, native offline transport,
installer, signing or a provider-backed acceptance run.

Skills applied: existing brand/design system (calm navy, no replacement
branding); UI Styling (responsive density, touch hit targets, visible focus
and appropriate semantics without swapping MUI); UI/UX Pro Max (glanceable
focus order and result copy, progressive disclosure, route to available
recovery); existing product handbook (keep authority/privacy intact). No
marketing asset or dependency is needed for this shared staff surface.
