import type { JSX, Ref } from 'react';

export type DailyGameplayHeaderContent = {
  identity: JSX.Element;
  howTo: JSX.Element;
};

export function DailyGameplayHeader({ identity, howTo, progress, progressRef }: DailyGameplayHeaderContent & {
  progress?: JSX.Element | null;
  progressRef?: Ref<HTMLDivElement>;
}): JSX.Element {
  return <header className="daily-masthead daily-masthead-compact daily-gameplay-header">
    <div className="daily-gameplay-identity">{identity}</div>
    <div className="daily-gameplay-progress" ref={progressRef}>{progress}</div>
    <div className="daily-gameplay-help">{howTo}</div>
  </header>;
}
