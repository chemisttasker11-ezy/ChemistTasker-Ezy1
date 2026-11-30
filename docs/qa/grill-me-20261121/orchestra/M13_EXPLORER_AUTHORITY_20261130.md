# M13 Explorer authority — runtime closure

## Authority and scope

Final plan decision31 prohibits Explorer administrator privileges. Decision33 /
GM24-W01 requires a production count, backup and later explicit owner authority
before ending existing rows. The current Package C instruction expressly prohibits
modifying those production rows. This slice changes runtime permission evaluation
only; all legacy assignment and membership history is retained.

`access_control.admin_roles.can_use_admin_authority` is the shared eligibility
predicate for current authenticated, active, undeleted, non-Explorer actors. It
runs before owner, staff or superuser shortcuts in pharmacy/org, workforce,
attendance/kiosk and staff invitation policies. Existing organization scope and
capability checks remain required. Scoped identity selectors and private management
API branches use it too, including raw organization/admin query paths. A normal
independently authorized platform support account keeps its existing authority;
an Explorer role cannot inherit pharmacy/org authority from corrupt legacy flags.

The predicate does not deny an Explorer's own worker-history read or change a
row. Authorized pharmacy owners can still revoke legacy assignments; historical
maintenance and the existing grant-prevention checks remain intact. Mutation
callers continue using the existing current-actor/ordered-User lock contracts.

## Evidence

`organizations.test_explorer_runtime_authority` exercises every pharmacy admin
level, legacy region scopes and former-owner profiles, corrupt staff/superuser
flags, actual roster/work-settings/attendance/private pharmacy/admin/org/member
HTTP paths, positive owner/support controls, preserved own worker history and
authorized legacy revocation. The first 44-test PostgreSQL run passed those new
cases but exposed two incorrectly edited old expected-status assertions. The
claim-bootstrap request is still an authorized owner trying to assign an Explorer
and remains400. Direct Explorer pharmacy creation is now refused by the runtime
gate before creation and correctly403. The source fixture correction preserves
no-write and no-notification assertions. Failed evidence remains at
`m13-explorer-runtime-authority-first.log`; source7c130ddc plus delta9446c4f7 was
unchanged during that run. Exact committed correction is tested next.

No production query, backup, remediation or data mutation was performed. The
read-only inventory and reviewed production procedure remain a following M13
slice, and owner authorization is still required for the eventual live action.
