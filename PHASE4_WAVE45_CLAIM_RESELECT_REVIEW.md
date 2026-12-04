# Wave 45 independent review follow-up

The independent visual review approved the matched loading/failure presentation but found a separate functional hold: tapping the selected organisation a second time invalidated the read and cleared the draft, without changing selection to trigger another read. That left claim history stuck loading. The organisation chip now treats reselecting that already-current choice as a no-op.

- Reproduced on exact checkpoint 211 and verified on checkpoint 212 at 320px and 390px.
- An already-loaded history stays loaded, with the unsubmitted form text preserved. A held initial read also finishes normally after the redundant click.
- Every case observed one authorised organization GET and zero writes. Changing organisation remains a separate, scope-fenced action.
- [320px before](visual/wave-45/reselect-before-ready-320.png) and [after](visual/wave-45/reselect-after-settled-ready-320.png); [320px synthetic receipt](visual/wave-45/reselect-checks-320.json) and [390px receipt](visual/wave-45/reselect-checks-390.json).
- [Source checkpoint](checkpoint-212.md). This browser-only review does not establish installed acceptance or post-retry focus restoration.

Independent recheck approved the scoped ready/held correction. An early RNW frame caught the floating email label mid-animation; the linked settled capture shows the label and value separated. The early frame is retained as a diagnostic, not evidence of native field behavior. Expo TypeScript passed.
