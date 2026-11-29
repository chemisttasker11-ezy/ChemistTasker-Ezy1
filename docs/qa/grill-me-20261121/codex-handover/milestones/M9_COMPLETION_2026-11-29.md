# M9 — Marketplace completion (decisions 46–50)

## Exact scope
- Ordinary goods launch: Next and Expo, Vite links to Next; general-sale goods and everyday items, current identity/adult/terms checks, approved category and seller context; no private ethical access applications or Expo ethical entry at launch.
- S2 pharmacy-to-pharmacy only after state-specific legal review and verified pharmacy controls. Keep S2 and private ethical trades disabled until the owner explicitly authorises release. No production flag changes.
- Immediate publication only after server-side prohibited-item validation; post-publication reports/removal, moderation of product suggestions before catalogue approval.
- Anonymous public previews for permitted audiences, safe group labels, checked current group membership before contact or commitment. Recheck permissions at acceptance, including seller eligibility and stale listing state. Prevent identity/precise pickup leakage and private discovery bypass.
- Price changes before acceptance only, versioned negotiation and relist/cancel lifecycle; receiving manager decisions; no platform charge or automatic GST addition. Notify affected parties via M14 app/email catalogue.
- Next and Expo matching flows with existing shared-core typed transport and feature flags; Vite links only. Test anonymous, eligible, ineligible, revoked, stale, concurrent, moderation, retries, scope changes and native access.

My call: confirm or change: preserve current regulatory and identity safeguards; explicitly fail closed on missing audience/configuration, do not turn on S2 or ethical trades without verified legal/owner release. Use current group rather than stale snapshot for contact/commitments. Do not change existing deployment flags on this branch. No production data or transactions.

## Gates
Light Senior Review during implementation; full Senior Package after functionality complete. Compare exact candidate with #271 base, Django/PostgreSQL marketplace/ethical and concurrency, migration check, all shared-core/Next/Expo type/lint/unit and full integration checks. Local owner: actual devices, browser/agy visuals, staging/production release switches and legal authorisation. Draft; no merge or deployment.
