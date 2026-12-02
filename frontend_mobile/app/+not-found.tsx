import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ContentState } from '@/components/ui/ContentState';
import { colors, space } from '@/constants/tokens';
import { useGuardedNavigation } from '@/roles/shared/forms/UnsavedChangesRegistryProvider';
import { useAuth } from '../context/AuthContext';

export default function NotFoundScreen() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const guardedNavigation = useGuardedNavigation();

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.content}>
        {isLoading ? (
          <ContentState kind="loading" title="Restoring session" />
        ) : (
          <ContentState
            kind="error"
            title="Page not found"
            description="This link may be outdated or the address may be incorrect. Return to the app home to find the page you need."
            actionLabel={user ? 'Return to my workspace' : 'Return to home'}
            onAction={() => guardedNavigation(() => router.replace('/'))}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.pageBg },
  content: { flexGrow: 1, justifyContent: 'center', padding: space.xl },
});
