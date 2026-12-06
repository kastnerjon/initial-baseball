import type { JSX } from 'react';
import { notFound } from 'next/navigation';
import { CURRENT_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import { createServerArchiveBetaRuntime, getAvailableArchiveBetaIdentity } from '../../serverArchiveBetaRuntime';
import { DailyRuntimeRequestError } from '../../dailyRuntimeService';
import { DailyInningGame } from '../../components/DailyInningGame';
import { DailyHowToDialog } from '../../components/DailyHowToDialog';
import { getDailyHowToContent } from '../../dailyHowTo';

export const dynamic = 'force-dynamic';

export default async function ArchivePuzzlePage({ params }: { params: Promise<{ dailyNumber: string }> }): Promise<JSX.Element> {
  const { dailyNumber } = await params;
  const identity = /^[1-9]\d{0,5}$/.test(dailyNumber) ? getAvailableArchiveBetaIdentity(Number(dailyNumber)) : null;
  if (identity === null) notFound();
  let bootstrap;
  try { bootstrap = await createServerArchiveBetaRuntime().getBootstrap(identity.puzzleDate, CURRENT_DAILY_RULESET_VERSION); }
  catch (error) { if (error instanceof DailyRuntimeRequestError) notFound(); throw error; }
  return (
    <main className="page-shell">
      <section className="daily-card">
        <header className="daily-masthead daily-masthead-compact">
          <div className="compact-puzzle-identity">
            <h1>Archive beta #{identity.dailyNumber}</h1>
            <p className="compact-puzzle-meta">{identity.puzzleDate} · Separate scores</p>
          </div>
          <DailyHowToDialog key={`${bootstrap.puzzle.id}:${bootstrap.rulesetVersion}`} content={getDailyHowToContent(bootstrap.rulesetVersion)} />
        </header>
        <DailyInningGame key={bootstrap.puzzle.id} puzzle={bootstrap.puzzle} rulesetVersion={bootstrap.rulesetVersion}
          initialProgressionToken={bootstrap.progressionToken} initialHintBundle={bootstrap.hintBundle} archivePath={`/archive/${identity.dailyNumber}`} />
      </section>
    </main>
  );
}
