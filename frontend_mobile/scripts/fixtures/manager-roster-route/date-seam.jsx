import { Modal, Text } from 'react-native';
export const GuardedDatePickerModal = () => null;
// Only the native date widget is seamed. The actual page owns the value and query.
export const GuardedDatePickerInput = ({ label, value }) => (
  <Text accessibilityLabel={label}>{label} · {value?.toLocaleDateString('en-AU')}</Text>
);
export const GuardedModal = Modal;
export const GuardedTimePickerModal = () => null;
