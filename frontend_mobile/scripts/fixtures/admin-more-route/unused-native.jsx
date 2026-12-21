export default function ExcludedEditor() { throw new Error('Invoice writes are not in scope'); }
export class File { constructor() { throw new Error('Invoice file actions are not in scope'); } }
export const Paths={cache:null};
export const isAvailableAsync=async()=>false;
export const shareAsync=async()=>{throw new Error('Invoice sharing is not in scope');};

// Mounted role layouts register the system notification listener; no native notification work is done.
export const addNotificationResponseReceivedListener = () => ({ remove() {} });
export const addNotificationReceivedListener = () => ({ remove() {} });
export function triggerShiftSlotActivity(){throw new Error('Native notification delivery is not part of this fixture');}
export function reloadAppAsync(){throw new Error('Native reload is outside this fixture');}
