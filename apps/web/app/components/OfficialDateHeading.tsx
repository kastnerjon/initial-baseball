import React, { type JSX } from 'react';
import { MAIN_LINEUP_TITLE } from '../officialLineupDisplay';

/** The admitted lineup's own title and date, independent of navigation. */
export function OfficialDateHeading({ puzzleDate, title, practice = false }: {
  puzzleDate: string; title: string; practice?: boolean;
}): JSX.Element {
  const label = Number(puzzleDate.slice(5, 7)) + '/' + Number(puzzleDate.slice(8, 10)) + '/' + puzzleDate.slice(0, 4);
  return <div className="compact-puzzle-identity">
    <h1>{title === MAIN_LINEUP_TITLE ? "Daily Nine" : title}</h1>
    <p className="compact-puzzle-meta">
      <span aria-hidden="true">— </span><time dateTime={puzzleDate}>{label}</time>
    </p>
    {practice && <p className="compact-puzzle-practice">Practice — scores are not submitted</p>}
  </div>;
}
