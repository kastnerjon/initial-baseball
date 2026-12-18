import React, { type JSX } from 'react';

/** The admitted lineup's own title and date, independent of navigation. */
export function OfficialDateHeading({ puzzleDate, title, practice = false }: {
  puzzleDate: string; title: string; practice?: boolean;
}): JSX.Element {
  const label = Number(puzzleDate.slice(5, 7)) + '/' + Number(puzzleDate.slice(8, 10));
  return <div className="compact-puzzle-identity">
    <h1>{title}</h1>
    <p className="compact-puzzle-meta">
      <time dateTime={puzzleDate}>{label}</time>{practice ? ' · Practice — scores are not submitted' : ''}
    </p>
  </div>;
}
