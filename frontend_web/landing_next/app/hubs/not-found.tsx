import Link from 'next/link';

export default function CommunityNotFound() {
  return (
    <main className="ct-card ct-invite">
      <h1>This community page isn’t available.</h1>
      <p>The link may have changed. You can still browse public communities.</p>
      <Link className="ct-button ct-primary" href="/hubs">Browse all communities</Link>
    </main>
  );
}
