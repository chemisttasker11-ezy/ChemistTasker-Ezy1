import { Modal, Pressable, Text, View } from 'react-native';
export const GuardedDatePickerModal = () => null;
// Only the native date widget is seamed. The actual page owns the value and query.
const preflight = new URLSearchParams(location.search).get('scenario')?.startsWith('preflight-');
export const GuardedDatePickerInput = ({ label, value, onChange }) => preflight ? (
  <View>
    <Text accessibilityLabel={label}>{label} · {value?.toLocaleDateString('en-AU')}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel="Choose fixture week"
      onPress={() => onChange(new Date(2031, 1, 3))}><Text>Choose fixture week</Text></Pressable>
    {['/manager/roster/staff','/manager/roster/calendar'].includes(globalThis.location.pathname) ? (
      <Pressable accessibilityRole="button" accessibilityLabel="Choose next fixture week"
        onPress={() => onChange(new Date(2031, 1, 10))}><Text>Choose next fixture week</Text></Pressable>
    ) : null}
  </View>
) : <Text accessibilityLabel={label}>{label} · {value?.toLocaleDateString('en-AU')}</Text>;
export const GuardedModal = Modal;
export const GuardedTimePickerModal = () => null;
