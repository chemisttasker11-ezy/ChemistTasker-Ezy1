import { ContentState } from '@/components/ui';
import { ParityPage } from './ParityUI';

export type RosterReadFailure = 'access' | 'retry';

export function rosterReadFailure(error: unknown): RosterReadFailure {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 401 || status === 403 ? 'access' : 'retry';
}

export function RosterEntryRecovery({ title, pharmacyName, failure, onRetry, onDashboard, retryDescription }: {
  title: string;
  pharmacyName: string | null;
  failure: RosterReadFailure;
  onRetry: () => void;
  onDashboard: () => void;
  retryDescription?: string;
}) {
  const denied = failure === 'access';
  return <ParityPage title={title} subtitle={pharmacyName || undefined}>
    <ContentState
      kind={denied ? 'forbidden' : 'error'}
      title={denied ? 'Roster access unavailable' : 'Roster not confirmed'}
      description={denied
        ? 'We couldn’t verify your access to this roster. If you think this is a mistake, contact the pharmacy’s owner or admin.'
        : retryDescription ?? 'We couldn’t load this roster. Retry before using its assignments or making changes.'}
      actionLabel={denied ? 'Open your dashboard' : 'Retry roster'}
      onAction={denied ? onDashboard : onRetry}
    />
  </ParityPage>;
}
