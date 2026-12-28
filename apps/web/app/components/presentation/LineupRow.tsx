// CI_DISPLAY_ONLY
import type { JSX } from 'react';
/** @jsxRuntime automatic */

type Props = Readonly<{
  href: string;
  title: string;
  badge: string;
  difficulty: string | null;
  summary: string;
  detail?: string;
  action: string;
}>;

/** The primary link only. Additional controls belong beside it in the list item. */
export function LineupRow({ href, title, badge, difficulty, summary, detail, action }: Props): JSX.Element {
  return (
    <a className="lineup-row" href={href}>
      <span className="lineup-badge" aria-hidden="true" data-difficulty={difficulty ?? 'Unrated'}>{badge}</span>
      <span className="lineup-copy">
        <strong dir="auto">{title}</strong>
        <span>{summary}</span>
        {detail && <span>{detail}</span>}
      </span>
      <span className="lineup-action">{action}<span aria-hidden="true">›</span></span>
    </a>
  );
}
