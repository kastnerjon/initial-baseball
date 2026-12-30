// CI_DISPLAY_ONLY
import type { JSX } from 'react';
/** @jsxRuntime automatic */

type Props = Readonly<{
  href: string;
  title: string;
  badge: string;
  difficulty: string | null;
  summary: string;
  byline?: { name: string; href: string } | undefined;
  detail?: string;
  action: string;
}>;

/** Keep creator navigation outside the primary link. Reports stay beside the row. */
export function LineupRow({ href, title, badge, difficulty, summary, byline, detail, action }: Props): JSX.Element {
  const Row = byline ? 'div' : 'a';
  return (
    <Row className="lineup-row" {...(byline ? {} : { href })}>
      <span className="lineup-badge" aria-hidden="true" data-difficulty={difficulty ?? 'Unrated'}>{badge}</span>
      <span className="lineup-copy">
        {byline
          ? <a className="lineup-primary" href={href} aria-label={action + ' ' + title}><strong dir="auto">{title}</strong></a>
          : <strong dir="auto">{title}</strong>}
        <span>{byline && <>by <a className="lineup-creator" href={byline.href}><bdi>{byline.name}</bdi></a> · </>}{summary}</span>
        {detail && <span>{detail}</span>}
      </span>
      <span className="lineup-action">{action}<span aria-hidden="true">›</span></span>
    </Row>
  );
}
