# Design system audit — Phase 4 working record

The product has one visual identity and platform-appropriate implementations. This wave does not migrate frameworks or start a second token system.

| Ownership | Incumbent system | Wave 2 design treatment |
|---|---|---|
| Vite dashboard | `frontend_web/src/theme/sleekTheme.tsx`, `frontend_web/src/constants/brandTheme.ts`; existing MUI and CSS semantic tokens | Keep the quiet purple primary action and neutral work surfaces. Apply the same theme tokens to imported calendar controls. Demote secondary draft controls; use heading, spacing and list structure rather than adding cards to separate every fact. |
| Next public site | `frontend_web/landing_next/app/globals.css` and existing public identity | No Wave 2 source change. Wave 1 chose readable role destinations and put the photo caption outside the face and key copy. Public and dashboard layouts intentionally do not share the same composition. |
| Expo | `frontend_mobile/constants/tokens.ts`, existing Paper and ChemistTasker buttons and field | Keep Outfit, Inter, canonical status tones and touch floors. A booking option exposes pharmacy, worker, local schedule and named selection without interpreting the underlying cancellation rules. No new dependency or dark theme. |
| Kiosk | Original kiosk navy and existing MUI presentation, deliberately distinct for a shared terminal | Clock-in is the most prominent job. Break controls recede; their actual existing commands are unchanged. Existing QR states, manager repair and disclosure remain reachable. |

## References with practical consequences
- **Impeccable (Operate, Critique, Adapt and Craft Floor)**: inspected renders first; removed the roster’s templated nested metric tiles; evaluated whether each screen shows its primary task in the first viewport. No concept images stand in for an application.
- **Design system, Design and Brand**: keep the approved ChemistTasker palette, branded typography and existing ownership. Use semantic amber for a consequential pending schedule or decision, not decorative emphasis.
- **Design Taste and UI Styling**: restraint for repeat-use workspaces, no generic card stack and no imported component system. Reviewed touch/focus states and scoped contrast on the actual theme. Design Taste remains a reference, not authority to replace the approved dashboard styling framework.
- **UI/UX Pro Max**: focus should stay visible under fixed navigation, touch controls need proper size, error messages need a direct action in context. Applied in posting and kiosk. **Vercel React Native** and existing Expo guidance: native accessibility names and state, no touch target truncation, field focus and readable large/long content. RNW was used only as a proof level below installed iOS/Android.
- [Linear design refresh](https://linear.app/now/behind-the-latest-design-refresh): separate useful task emphasis from navigation and decoration. Applied to the roster overview and kiosk focus, not a visual copy.
- [Deputy schedule workflow](https://help.deputy.com/hc/en-au/articles/4688713423759-Schedule-overview): distinguish read-only schedule refresh from publishing; put context close to the plan rather than in ornamental header cards.
- [Airbnb booking flow](https://www.airbnb.com/help/article/85) and [Stripe payment lifecycle](https://docs.stripe.com/payments/paymentintents/lifecycle): a request is not a confirmed booking, and pending is not failed. Keep agreed dates, fee and decision visible; never substitute a new payment action for understanding the existing result.
- [Notion views and filters](https://www.notion.com/help/views-filters-and-sorts): change the view and reduce noise without conflating the presentation with the underlying data. Keep zero filtered results and genuine empty distinct in ongoing review.
