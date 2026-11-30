import type {Metadata} from 'next';
import InternalTransfers from '@/features/marketplace/internal-transfers';

export const metadata: Metadata = {title: 'Internal transfers | ChemistTasker', robots: {index: false, follow: false}};
export default function Page() { return <InternalTransfers />; }
