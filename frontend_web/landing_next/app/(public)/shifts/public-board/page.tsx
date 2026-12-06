import type { Metadata } from 'next';
import PublicEntry from '@/public/entry';

export const metadata: Metadata = {
  title: 'Locum pharmacist shifts & pharmacy jobs | ChemistTasker',
  description: 'Browse locum pharmacist shifts and pharmacy jobs in Australia. Explore opportunities by location, dates and work type, then apply with your ChemistTasker account.',
  alternates: { canonical: '/shifts/public-board' },
};

export default function Page() {
  return (
    <>
      <section className="public-board-intro">
        <div className="container">
          <h1>Locum shifts and pharmacy jobs</h1>
          <p>Compare dates, locations and rates across Australia. Browse without an account and sign in when you’re ready to apply.</p>
        </div>
      </section>
      <PublicEntry page="PublicJobBoardPage" />
    </>
  );
}
