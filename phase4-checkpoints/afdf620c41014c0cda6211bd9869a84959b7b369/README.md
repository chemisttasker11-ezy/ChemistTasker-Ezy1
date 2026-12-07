# Verify pharmacy overview scope and repeated-hour attendance labels

Previous exact product source recorded in backup: `38fe4b46bff4093cc3ced947be6542bd481fa439` (tree `da1315cf24fc412bdbb3512c03141d419ed8fb3b`).

New exact product source: `afdf620c41014c0cda6211bd9869a84959b7b369`.

Expected tree: `d910832cea9fd9d90cd4208798cc8b372833302d`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Expo J02
Previously a failed pharmacy read left a dead end and slow previous-pharmacy data could overwrite the new organisation view. Scope is now pinned to authorised read, exact pharmacy and current identity, with clear Retry, sign-in or Back paths. Owner-only existing setting and healthy route visual composition are preserved. Baseline probes reproduced the failure and outdated response. Nine actual wrapper Chromium tests passed with synthetic GET paths (including 320px / 150% text), plus Expo TypeScript. All three healthy before/after captures were byte-identical after normalising keyboard focus. No real mutation, policy, photography or native acceptance change.

## Web J07
On the NSW daylight-saving fallback two recorded break instants used to have identical labels in the Clock times dialog even though the underlying instants stayed distinct. Original and corrected attendance labels now include the pharmacy's short zone; Brisbane browser shows NSW 02:30 AEDT followed by 02:30 AEST, and QLD 01:30 then 02:30 AEST. Three raw elapsed hours and the authoritative synthetic timesheet 60 minutes paid break / zero unpaid are unchanged. Exact two Chromium cases plus nine existing regressions, Vite build and TypeScript passed. Existing layout retained; larger text/contrast/Axe checks are scoped to these browser fixtures. No work-hours, payroll, record ID, ambiguity policy or actual write change.

Independent strict architecture/version audits passed after integration. Final journey/physical gates are still open. No merge, staging, deployment or draft #296 changes.
