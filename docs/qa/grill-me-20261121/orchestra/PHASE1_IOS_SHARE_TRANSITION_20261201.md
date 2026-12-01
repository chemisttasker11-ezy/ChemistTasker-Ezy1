# Transition after the verified iOS PDF share sheet

The new installed GPS and profile-networking journeys follow the existing invoice
journey. That journey intentionally leaves the real revision-2 PDF share sheet
open for the original native XCTest to inspect. The original test captures the
sheet and its hierarchy; it does not dismiss it. Installed Expo Sharing also
retains its `UIActivityViewController` until the user dismisses it. A later deep
link therefore has no explicit modal-dismissal transition.

## Observed native target

The successful Package B source `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982`
[run 46455554103, job 141977444422](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455554103/job/141977444422)
retains the actual passing system-share XCTest and its final screenshot.
Artifact `15399598362` has verified SHA-256
`5ecfe4c6b1fb52148ec2776647f65948edac8f3722f32d783ab3059f43987af5`.
The test ran on iOS 26.4.1 and passed its revision-2 title and actionable Copy /
Save to Files checks. Its screenshot still shows the open PDF popover. The
`ChemistTasker-hierarchy` attachment records the OS dismissal target:

```text
Other, {{0.0, 0.0}, {402.0, 874.0}}, identifier: 'PopoverDismissRegion', label: 'dismiss popup'
Popover, {{9.0, 498.0}, {384.0, 366.7}}
```

The same popover includes the revision-2 PDF caption and Copy / Save to Files.
This is a directly observed native target. An older iOS screenshot's X icon is
not used to invent a label or position for this newer runtime.

## Bounded runner transition

The original system-share Swift source remains byte-identical to `d8c6bcda`:
SHA-256 `9a9ba1a2cc03820a66e8787e5d5b080288fd7bd56ca0e231935fc3de65e28070`.
Its existing workflow step now explicitly selects that one original test, then
runs the unchanged invoice saved-data verifier. A separate subsequent XCTest
invocation selects only `NativeShareDismissal` before any GPS/QR fixture is seeded.
The standalone runner includes both classes; neither phase can run the other
class accidentally or depend on XCTest discovery order.

The transition requires the real revision-2 sheet, actionable Copy / Save to
Files, and the observed OS dismissal control. It taps that control and requires
the PDF and dismiss region to disappear, with the original invoice screen
foreground and its Back to invoices control usable. The retained hierarchy
identifies Back to invoices as a `Button` at `{{20.0, 82.0}, {362.0, 38.3}}`,
visible in the final screenshot. The transition then taps that existing control
and requires it to disappear while Invoices & finances becomes usable. This
closes the selected-invoice native Modal that `FinanceWorkspace` retains across
route changes; its product lifecycle is unchanged. Failure remains a failed
gate. No app launch, process termination, share replacement, permission change,
data reset, repeated attempt, or assertion relaxation is introduced. Before and
intermediate and final screenshots and native hierarchies are retained in a
separate result
bundle, alongside the unchanged original PDF proof.

Android has the same selected-invoice Modal beneath its chooser. Its separate
`native-invoice-return-android.yaml` flow runs after the original share assertion
and invoice saved-data verifier. It reobserves the actual chooser, presses Back
once, requires the original invoice identity, taps Back to invoices and observes
the list with the detail modal gone. The return flow and screenshots are retained
in Android diagnostics. All original invoice commands remain unchanged.

## Local evidence and remaining runtime proof

Four executable shell controls passed with zero skips. They execute the actual
workflow phase bodies with inert process stand-ins and confirm exact test
selection and proof → saved-data → dismissal → GPS → QR order on both platforms.
Negative controls at each of the first three gates confirm that the following
journeys cannot run after failure. Workflow YAML parses and `git diff --check`
passes. Every preexisting Maestro flow remains unchanged from the integrated
`f477c620` source.

An independent reviewer inspected the retained screenshot and hierarchy, the
exact source and workflow ordering, and reran the initial two focused iOS shell
controls (two passed, zero skips). That reviewer separately approved the later
explicit invoice-modal return. The new Android flow also received independent
source review. No blocking finding remained.

This Linux environment cannot compile or execute Apple's XCTest. Fresh native
CI must establish compilation and actual dismissal on the selected simulator;
the earlier Package B pass establishes the observed control and preserved PDF
proof, not a pass for this new transition or the Phase 1 candidate.
