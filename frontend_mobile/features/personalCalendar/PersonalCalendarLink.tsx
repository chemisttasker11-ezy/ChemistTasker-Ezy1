import { View } from 'react-native';
import { Button, Text } from 'react-native-paper';
import { useRouter } from 'expo-router';

export default function PersonalCalendarLink() {
  const router = useRouter();
  return <View style={{ gap: 8 }}>
    <Text>Personal calendar busy times are private and do not replace these manual availability settings.</Text>
    <Button mode="outlined" onPress={() => router.push('/personal-calendar')}>Manage personal calendar</Button>
  </View>;
}
