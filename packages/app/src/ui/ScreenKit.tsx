import type { ReactNode } from 'react';
import { Icon, type IconName } from './ui';
import { WorkspaceArt, type ArtKind } from './WorkspaceArt';

export function ScreenMetrics({ items }: { items: { icon: IconName; label: ReactNode; value: ReactNode; hint?: ReactNode }[] }) {
  return <div className="screen-metrics">{items.map((item, i) => <div className="screen-metric" key={i}><span className="metric-icon"><Icon name={item.icon} /></span><dl><dt>{item.label}</dt><dd>{item.value}</dd>{item.hint && <dd className="metric-hint">{item.hint}</dd>}</dl></div>)}</div>;
}

export function SectionIntro({ icon, title, description, art }: { icon: IconName; title: ReactNode; description?: ReactNode; art?: ArtKind }) {
  return <header className="section-intro"><div className="section-intro-copy"><span className="section-symbol"><Icon name={icon} size="lg" /></span><div><h2>{title}</h2>{description && <p>{description}</p>}</div></div>{art && <WorkspaceArt kind={art} />}</header>;
}
