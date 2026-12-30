import React, { type JSX } from 'react';
import { createPortal } from 'react-dom';

export type DailyGameplayHeaderContent = {
  identity: JSX.Element;
  howTo: JSX.Element;
  deferScoresDuringTutorial?: boolean;
};

export function DailyGameplayHeader({ identity, howTo, progress, progressRef, hideHelp = false }: DailyGameplayHeaderContent & {
  progress?: JSX.Element | null;
  hideHelp?: boolean;
  progressRef?: (target: HTMLDivElement | null) => void;
}): JSX.Element {
  return <header className={`daily-masthead daily-masthead-compact daily-gameplay-header${hideHelp ? " daily-gameplay-header-refined" : ""}`}>
    <div className="daily-gameplay-identity">{identity}</div>
    <div className="daily-gameplay-progress" ref={progressRef}>{progress}</div>
    {!hideHelp && <div className="daily-gameplay-help">{howTo}</div>}
  </header>;
}

export function renderDailyHeaderProgress(
  progress: JSX.Element | null,
  target: HTMLDivElement | null | undefined,
): JSX.Element | null {
  // The web JSX and react-dom declarations resolve different React types.
  return progress && target ? createPortal(progress, target) as JSX.Element : null;
}
