// Signed-in owner fixture; the organization-only affordances are not under test.
export const orgCapabilities = () => ({ roster: false });
export const useUnsavedChangesGuard = () => ({ markClean: () => {}, confirmDiscard: (run) => run() });
