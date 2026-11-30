import type {Metadata} from 'next';
import CatalogueProposals from '@/features/marketplace/catalogue-proposals';

export const metadata: Metadata = {title: 'Catalogue suggestions | ChemistTasker', robots: {index: false, follow: false}};
export default function Page() {return <CatalogueProposals/>;}
