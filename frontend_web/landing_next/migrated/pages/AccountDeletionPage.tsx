import { useSearchParams } from '@/public/navigation';
import LegalDocumentShell from '../components/LegalDocumentShell';
import AccountDeletionInformation from '@chemisttasker/shared-ui/AccountDeletionInformation';

export default function AccountDeletionPage() {
  const [params] = useSearchParams();
  return <LegalDocumentShell title="Pause or delete your account" effectiveDate="ChemistTasker Pty Ltd">
    <AccountDeletionInformation accountState={params.get('account_state')} deletionDueAt={params.get('deletion_due_at')} cleanupPending={params.get('cleanup_pending') === 'true'} />
  </LegalDocumentShell>;
}
