# Independent design review — Wave 2, not final product sign-off

The independent lane reviewed original and updated rendered screens separately from the implementation owners. The lead then inspected the corrected visual proof.

| Finding | Disposition |
|---|---|
| Web posting’s selected-day Start/End values were cut to `09:` and `05:` in one desktop capture, even though the page passed axe. | Fixed. The renewed 1440px render shows both complete times, labelled fields and a per-date add action. The 390px dark run retained the matched wizard behaviour. |
| Expo cancellation booking row looked like a static card at 320px in the first RNW capture despite an accessible checkbox role. | Fixed in the updated capture: visible Select/Selected, accessible role and state, clear requested task, compact pharmacy-local time. Still needs installed assistive-device proof. |
| On both cancellation surfaces the inherited urgent direction says to contact the pharmacy but does not offer a verified scope-safe contact action. | Open. The present cancellation payload did not provide a verified exact destination. Do not invent an address, phone or contact path and do not weaken access. Determine whether existing authorized booking contact can be used in this state. |
| Wave 1 passed roster contrast but the empty-week metric tiles hid the planning controls on a phone. | Fixed at the layout level. In matched 390px dark captures Review & publish, Copy Week and Templates are visible without scrolling. Populated and exception-heavy metric density needs broader role proof. |
| Kiosk failure now presents the actual QR recovery directly, then a clearly separated PIN route. | Independent reviewer found the primary task legible; root reviewed the ready 1280×800 render. Signed Windows and real camera and offline sync are outstanding. |
| Owner booking terms can scroll behind the fixed confirmation footer on phone. | Keyboard-focusable decision details now address the detected scroll-region issue. Verify screen reader reading order and actual provider return separately. |

Scoring guide: 10 = exceptional and proven across required states/runtimes, 9 = strong and proven for the reviewed state, 7–8 = useful but a demonstrable remaining friction point, 5–6 = repeated clarity/recovery failures, below 5 = blocked or misleading task. Unknown = no evidence, not zero and never substituted with a proxy score. No product-wide 9/10 claim is warranted.
