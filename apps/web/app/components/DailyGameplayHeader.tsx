import type { JSX, ReactNode } from 'react';

export type DailyGameplayHeaderContent = {
  identity: ReactNode;
  howTo: ReactNode;
};

export function DailyGameplayHeader({ identity, howTo, progress }: DailyGameplayHeaderContent & {
  progress?: ReactNode;
}): JSX.Element {
  return <header className="daily-masthead daily-masthead-compact daily-gameplay-header">
    <div className="daily-gameplay-identity">{identity}</div>
    {progress && <div className="daily-gameplay-progress">{progress}</div>}
    <div className="daily-gameplay-help">{howTo}</div>
  </header>;
}
