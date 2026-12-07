import Link from 'next/link';
import { Radio } from 'lucide-react';

export default function EditorialRecovery({ heading, action, query, exitHref, exitLabel, detail = false }: {
  heading: string;
  action: string;
  query?: Record<string, string>;
  exitHref: string;
  exitLabel: string;
  detail?: boolean;
}) {
  const Heading = detail ? 'h1' : 'h3';
  return <section className={detail ? 'container hub-article-shell' : undefined}>
    <div className="hub-empty hub-editorial-recovery" role="status">
      <Radio size={32} aria-hidden="true"/>
      <Heading>{heading}</Heading>
      <p>Try again, or keep browsing while we get things back up.</p>
      <div className="hub-editorial-recovery-actions">
        {/* A GET form makes a fresh read, not a repeat navigation to the cached route. */}
        <form action={action} method="get">
          {Object.entries(query || {}).map(([key, value]) => <input key={key} type="hidden" name={key} value={value}/>)}
          <button className="button primary" type="submit">Try again</button>
        </form>
        <Link className="button secondary" href={exitHref}>{exitLabel}</Link>
      </div>
    </div>
  </section>;
}
