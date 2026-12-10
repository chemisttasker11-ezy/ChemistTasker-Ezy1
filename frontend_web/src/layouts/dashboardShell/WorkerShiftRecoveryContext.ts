import { createContext } from 'react';

// Routed Community recovery must use the current shell's authorization and
// existing workspace transition, not infer access from a role or cached site.
export const WorkerShiftRecoveryContext = createContext<{
  openPlatform: (() => void) | null;
  backToDashboard: () => void;
} | null>(null);
