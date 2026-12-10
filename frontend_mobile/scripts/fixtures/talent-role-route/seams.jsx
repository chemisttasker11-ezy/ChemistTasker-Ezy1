export { default } from '../availability-review-route/unused-native';
export { default as MaterialCommunityIcons } from '../post-shift-route/papericons.jsx';

export function useUnsavedChangesGuard() {
  return { markClean: () => {}, confirmDiscard: run => run(), isDirty: false };
}
