# ChemistTasker — Frontend & UX Golden Rules

Standing frontend principles for ChemistTasker across React Web (Vite), Next.js, Expo iOS/Android and the Windows kiosk. Supplied by the owner on 6 December 2026, consolidated from the existing governing references below (not a replacement standard).

The objective is a premium, human-centred commercial product, not simply a functional interface on a powerful backend.

> Make the complex feel simple, without making the product look basic. Guide users instead of instructing them. Help them complete their tasks instead of explaining our software. Never leave them wondering what happened, where they are, or what to do next.

## 1. Humanise everything
- Speak like a person helping another person, in language pharmacists, owners, managers and staff use.
- No developer, database or internal classification terms. Professional, friendly, reassuring, concise.
- Explain what matters to the user, not how the system works.

| Avoid | Preferred |
| --- | --- |
| Authentication token expired | Please sign in again. |
| No matching records returned | No matching shifts yet. |
| Insufficient permissions | Only your pharmacy manager can approve this. |
| Submission successfully processed | Your application has been sent. |
| Invalid state transition | This shift has already been confirmed. |

## 2. No dead ends — mandatory rule NA01
Every message that recommends an action must offer a visible, working, contextually appropriate button or link to do it. Applies to empty screens, errors, missing permissions, incomplete profiles, pending approvals, successes and completed journeys. A missing essential next action is a **P1** UX finding.

Example (illustrative): "No matching shifts yet — Update your availability or get notified when new shifts become available." with **Update availability** and **Manage notifications**.

## 3. Guide the user — don't explain the backend
Progressive disclosure: show what the current decision needs; details on demand. No long paragraphs about business logic, escalation algorithms, API processes or permission hierarchies. Prefer guided interactions, contextual hints, tooltips, inline validation, expandable explanations. Explain financial consequences, cancellation terms and commitments clearly before confirmation. (E.g. show the shift's current audience, when it reaches the next audience and what the owner can do — not the whole escalation mechanism.) Complex backend, simple frontend.

## 4. Every screen answers four questions
| Question | Requirement |
| --- | --- |
| Where am I? | Clear page purpose, pharmacy and current workspace. |
| What do I do now? | One dominant, meaningful primary action. |
| What happens next? | Expected outcome and who acts next. |
| What needs my attention? | Prioritised tasks, deadlines and problems. |

## 5. Status-tracking rules ST01–ST12
| ID | Rule | Requirement |
| --- | --- | --- |
| ST01 | Current step | Show where the user is. |
| ST02 | Remaining steps | Show what remains. |
| ST03 | Completion tracking | Distinguish completed, current, upcoming. |
| ST04 | Step requirements | Explain what is needed before proceeding. |
| ST05 | Back navigation | Preserve entered information going back. |
| ST06 | Save and resume | Resume where supported; show saved status. |
| ST07 | Validation | Validate before advancing. |
| ST08 | Optional vs mandatory | Mark required vs optional clearly. |
| ST09 | Blocked steps | Explain the blocker with a direct resolution action. |
| ST10 | Review before submission | Review and edit consequential decisions. |
| ST11 | Completion and next action | Confirm what actually happened and guide forward. |
| ST12 | Progress synchronisation | Restore accurate progress after refresh/reopen/device change where supported. |

Progress reflects actual completion, not pages visited. No unnecessary wizards for simple actions.

## 6. The 10 mandatory UI states S01–S10
| ID | State | Required behaviour |
| --- | --- | --- |
| S01 | Empty | Helpful explanation and direct next action. |
| S02 | Loading | Stable skeleton or meaningful progress. |
| S03 | Error | Humanised explanation and actionable recovery. |
| S04 | Offline | What remains available; whether changes are saved/synced. |
| S05 | Slow | Meaningful progress; no endless spinner. |
| S06 | Zero results | Show active filters; offer clear/change filters. |
| S07 | Permission denied | Legitimate access requirement and a safe alternative. |
| S08 | Session expired | Sign in again and return safely to the task. |
| S09 | Validation | Identify the field and how to fix it. |
| S10 | Success | Confirm the actual result and a meaningful next action. |

Conditional states also designed and tested: pending approval, expired, cancelled, stale information, external payment processing, destructive confirmation, conflicting changes, interrupted operations.

## 7. Clear lifecycle and status visibility
Users never wonder what happened to an application, booking, payment, invoice, verification or request. Always distinguish submitted vs approved, accepted vs booked, saved vs published, scheduled vs completed, payment processing vs paid. Never show false success or misleading progress.

## 8. Minimum friction and cognitive load
Remove unnecessary clicks, repeated questions, redundant confirmations and excess scrolling. Prefill safely from known information, preserve selections, sensible defaults. Common actions live on the relevant card, record or page.

## 9. Journey-first, not page-first
Discover and understand → choose or enter → review and confirm → track the actual outcome → next action or safe completion. Transitions never lose context, pharmacy selection, entered data or progress.

## 10. Premium visual experience — do not oversimplify
Simplifying the experience does not mean stripping the visual identity. Preserve and improve photography, illustrations, brand colours (navy, violet, purposeful accents), icons, visual depth, typography, purposeful animation and personality. Judge functional ease, visual sophistication, brand personality and emotional experience **separately**; never accept a visual downgrade because the functionality works.

## 11. Additional standing rules
| Principle | Requirement |
| --- | --- |
| Visual hierarchy | Important information first; secondary below. |
| Consistency | Same terminology, components, icons and patterns everywhere. |
| Context awareness | Adapt to role, pharmacy, organisation and permissions. |
| Navigation | Predictable back, meaningful titles, safe return paths. |
| Forms | Persistent labels, logical grouping, inline validation, input preservation. |
| Error prevention | Prevent invalid actions before they happen where possible. |
| Recovery | Recover interrupted journeys without starting again. |
| Financial transparency | Distinguish worker pay, platform fees, totals and conditions. |
| Responsive design | Deliberate desktop, tablet and mobile layouts. |
| Native experience | Mobile feels native, not a compressed website. |
| Accessibility | Contrast, keyboard, screen readers, visible focus, touch targets, text scaling. |
| Motion | Purposeful feedback/transitions; respect reduced motion. |
| Performance | Responsive interactions, efficient rendering, minimal unnecessary loading. |
| Privacy | Never expose inaccessible information or another user's cached data. |
| Time consistency | Show and enter shift times in the pharmacy's local timezone. |
| Confirmation | Confirm consequential actions without unnecessary friction. |

## 12. First-time user navigator (Phase 4B, after polishing)
A reusable guidance system per applicable page/journey: first-time welcome, contextual page tours, interactive task guidance and a permanent **Guide me** option. Role-specific, skippable, resumable, available on demand; never repeatedly interrupts experienced users or performs consequential actions automatically.

## 13. Preserve business logic and architecture
Frontend changes never silently change business behaviour. Backend and Shared Core stay authoritative. Preserve approved permissions, workflows, financial rules, privacy boundaries and capabilities. Reuse the existing design system and components; no parallel implementations. Web and mobile have behavioural parity, not necessarily identical layouts.

## 14. Frontend Definition of Done (every screen, every batch)
- [ ] Copy is humanised and concise.
- [ ] No dead ends or unnecessary menu hunting.
- [ ] Every recommended action actually works.
- [ ] Current context and primary action are obvious.
- [ ] ST01–ST12 applied where relevant.
- [ ] S01–S10 and conditional outcomes covered.
- [ ] Forms preserve data and support safe recovery.
- [ ] Status reflects the actual authoritative outcome.
- [ ] Existing visual richness and brand identity preserved.
- [ ] Desktop and mobile layouts deliberately designed.
- [ ] Accessibility and performance verified.
- [ ] Business logic and permissions unchanged.
- [ ] Shared components and design tokens reused.
- [ ] Before/after visual evidence reviewed.
- [ ] Complete user journey tested, not just the page.

## Governing references
| Reference | Purpose |
| --- | --- |
| ChemistTasker UX & Frontend Handbook 2026 | Master UX and implementation contract |
| Phase 4 Final Polish Playbook V2 | NA01, ST01–ST12, S01–S10 |
| Phase 4 Accelerated Plan | Visual preservation and journey acceptance |
| Impeccable UI/UX rules | Repository design rules |
| `docs/frontend/DESIGN_DECISIONS.md` | Design authority and consistency |

The original source of the 12 tracking rules was not recoverable; the reconstruction recorded in the playbook is preserved above. Illustrative examples are not new approved workflow specifications.
