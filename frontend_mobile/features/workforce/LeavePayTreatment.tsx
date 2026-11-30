import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { leavePayTreatmentLines, type WorkforceLeavePayTreatment } from '@chemisttasker/shared-core';

export default function LeavePayTreatment({ value }: { value?: WorkforceLeavePayTreatment }) {
  return <View style={{ gap: 4, marginVertical: 6 }}>
    {leavePayTreatmentLines(value).map((line, index) => <Text key={index} variant="bodySmall" style={index ? undefined : { fontWeight: '700' }}>{line}</Text>)}
  </View>;
}
