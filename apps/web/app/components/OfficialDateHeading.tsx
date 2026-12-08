'use client';

import React, { useState, type JSX } from 'react';
import { readBrowserCompletedGameHistory, type BrowserCompletedGameHistory } from '../browserCompletedGameHistory';
import { dailyResultPath } from '../dailyResultNavigation';
import type { OfficialDateLineupChoice, OfficialDateLineupSelector } from '../serverOfficialDateLineupSelector';

type Current = Readonly<{ kind: 'main' | 'named'; puzzleId: string; title: string }>;

function isCurrent(choice: OfficialDateLineupChoice, current: Current): boolean {
  return choice.kind === current.kind && (choice.puzzleId === current.puzzleId
    || (choice.kind === 'main' && choice.puzzleId === null));
}

/** Display only: missing local history is unknown, never proof a game is unplayed. */
export function officialDateChoiceStatus(choice: OfficialDateLineupChoice, current: Current, date: string,
  history: BrowserCompletedGameHistory | null): string {
  const selected = isCurrent(choice, current);
  const id = selected ? current.puzzleId : choice.puzzleId;
  const completed = id !== null && history?.status === 'ready' && history.games.some(game =>
    game.mode === 'Daily' && game.rulesetVersion === 'points-v4' && game.puzzleId === id
      && game.puzzleDate === date && game.puzzleNumber === choice.puzzleNumber);
  return selected ? completed ? 'Current · Results' : 'Current' : completed ? 'Results' : 'Play / resume';
}

export function OfficialDateHeading({ puzzleDate, current, selector, practice = false }: {
  puzzleDate: string; current: Current; selector: OfficialDateLineupSelector | null; practice?: boolean;
}): JSX.Element {
  const [history, setHistory] = useState<BrowserCompletedGameHistory | null>(null);
  const choices = selector?.puzzleDate === puzzleDate ? selector.choices : [];
  const moreHref = selector?.puzzleDate === puzzleDate ? selector.moreHref : null;
  const showSelector = choices.some(choice => !isCurrent(choice, current)) || moreHref !== null;
  const label = Number(puzzleDate.slice(5, 7)) + '/' + Number(puzzleDate.slice(8, 10));
  const heading = <time dateTime={puzzleDate}>{label}</time>;
  return <div className="compact-puzzle-identity">
    {showSelector ? <details className="official-date-selector" onToggle={event => {
      if (!event.currentTarget.open) return;
      try { setHistory(readBrowserCompletedGameHistory(globalThis.localStorage)); }
      catch { setHistory({ status: 'unavailable' }); }
    }}>
      <summary aria-label={'Switch lineups for ' + puzzleDate}><h1>{heading} <span aria-hidden="true">⌄</span></h1></summary>
      <div className="official-date-selector-panel">
        <ul aria-label={'Official lineups for ' + puzzleDate}>
          {choices.map(choice => {
            const selected = isCurrent(choice, current);
            const cells = <><strong>{choice.title}</strong>
              <small>{officialDateChoiceStatus(choice, current, puzzleDate, history)}</small></>;
            return <li key={choice.href}>{selected
              ? <span className="official-date-selector-row" aria-current="page">{cells}</span>
              : <a className="official-date-selector-row" href={choice.puzzleId !== null
                && officialDateChoiceStatus(choice, current, puzzleDate, history) === 'Results'
                ? dailyResultPath({ puzzleId: choice.puzzleId, puzzleDate, puzzleNumber: choice.puzzleNumber })
                : choice.href}>{cells}</a>}</li>;
          })}
        </ul>
        {moreHref !== null && <a className="official-date-selector-row" href={moreHref}>More lineups on this date →</a>}
      </div>
    </details> : <h1>{heading}</h1>}
    {(current.kind === 'named' || showSelector || practice) && <p className="compact-puzzle-meta">
      {current.title}{practice ? ' · Practice — scores are not submitted' : ''}
    </p>}
  </div>;
}
