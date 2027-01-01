import React, { type JSX } from 'react';
import { officialLineupDate, primaryLineupTitle } from '../officialLineupDisplay';

/** The admitted lineup's own title and date, independent of navigation. */
export function OfficialDateHeading({ puzzleDate, title, primary = false, practice = false }: {
  puzzleDate: string; title: string; primary?: boolean; practice?: boolean;
}): JSX.Element {
  const label = officialLineupDate(puzzleDate);
  return <div className="compact-puzzle-identity">
    <h1>{primary ? primaryLineupTitle(puzzleDate, 'Daily Nine') : title}</h1>
    <p className="compact-puzzle-meta">
      <span aria-hidden="true">— </span><time dateTime={puzzleDate}>{label}</time>
    </p>
    {practice && <p className="compact-puzzle-practice">Practice — scores are not submitted</p>}
  </div>;
}
