'use client';
import type { SignedCompletionDelivery } from '../signedGameCompletionOutbox';
import type { JSX } from 'react';
import { rememberRank } from '../gameLibrary';
import { useEffect, useState } from 'react';
import type { DailyCompletedAtBat, DailyPublicPuzzle } from '@initial-baseball/shared';
import { submitCompletedDailyResultIfNeeded } from '../dailyCompletedResultClient';
import { readSignedDailyNineLeaderboard, submitSignedDailyNineLeaderboardName, readDailyNineLeaderboard, readOwnDailyNineLeaderboardRank, submitDailyNineLeaderboardName, readOfficialDailyNineLeaderboard, submitOfficialDailyNineLeaderboardName, savedLeaderboardNameMatches, type DailyNineLeaderboardView } from '../dailyNineLeaderboardClient';

export type DailyNineLeaderboardProps = {
  showHeading?: boolean;
  expectedAccountId?: string | null;
  puzzle: Pick<DailyPublicPuzzle, 'id' | 'puzzleDate' | 'puzzleNumber'>;
} & (
  | { viewOnly: true; officialEdition?: boolean; signedPrimary?: boolean; deliveryStatus?: never; completedAtBats?: never; attemptId?: never }
  | { officialEdition: true; signedPrimary?: false; viewOnly?: false; deliveryStatus?: never; completedAtBats?: never; attemptId?: never }
  | { signedPrimary: true; officialEdition?: false; viewOnly?: false; deliveryStatus: SignedCompletionDelivery; completedAtBats?: never; attemptId?: never }
  | { officialEdition?: false; signedPrimary?: false; viewOnly?: false; deliveryStatus?: never; completedAtBats: DailyCompletedAtBat[]; attemptId: string | null }
);
export function DailyNineLeaderboard({ puzzle, showHeading = true, expectedAccountId = null, ...submission }: DailyNineLeaderboardProps): JSX.Element {
  const officialEdition = submission.officialEdition === true;
  const signedPrimary = submission.signedPrimary === true;
  const attemptId = submission.officialEdition || submission.signedPrimary || submission.viewOnly ? null : submission.attemptId;
  const signedDelivery = submission.deliveryStatus;
  const canName = !submission.viewOnly && (officialEdition || (signedPrimary && signedDelivery === 'saved') || attemptId !== null);
  const [readGeneration, setReadGeneration] = useState(0);
  const [view, setView] = useState<DailyNineLeaderboardView | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!signedPrimary || submission.viewOnly) return;
    const refresh = () => { setView(null); setName(''); setReadGeneration(value => value + 1); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [signedPrimary, submission.viewOnly]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setUnavailable(false);
    void (async () => {
      try {
        let result = signedPrimary
          ? await readSignedDailyNineLeaderboard(puzzle, canName, controller.signal, expectedAccountId)
          : officialEdition ? await readOfficialDailyNineLeaderboard(puzzle, controller.signal)
          : await readDailyNineLeaderboard(puzzle, controller.signal);
        if (!signedPrimary && !officialEdition && attemptId !== null) {
          try {
            result = await readOwnDailyNineLeaderboardRank(attemptId, controller.signal);
          } catch {
            // A valid first attempt is not necessarily a named leaderboard entry.
          }
        }
        if (!controller.signal.aborted) { setView(result); setLoading(false); }
        // Completion and the final per-batter write can arrive in either order.
        // Retry reads only for a completed, potentially eligible first attempt.
        if (!signedPrimary && result.automaticEntries && canName && result.ownEntry === null) {
          for (const delay of [250, 500, 1000, 2000, 4000]) {
            await new Promise<void>(resolve => setTimeout(resolve, delay));
            if (controller.signal.aborted) return;
            try {
              if (submission.officialEdition) {
                result = await readOfficialDailyNineLeaderboard(puzzle, controller.signal);
              } else if (attemptId !== null && !submission.viewOnly && !submission.signedPrimary) {
                await submitCompletedDailyResultIfNeeded({ puzzle, rulesetVersion: 'points-v4',
                  completedAtBats: submission.completedAtBats }, { allowCreate: false });
                if (controller.signal.aborted) return;
                result = await readOwnDailyNineLeaderboardRank(attemptId, controller.signal);
              }
              if (controller.signal.aborted) return;
              setView(result);
              if (result.ownEntry !== null || !result.automaticEntries) break;
            } catch { /* Pending delivery or transient outage; never create a new attempt. */ }
          }
        }
      } catch {
        if (!controller.signal.aborted) { setLoading(false); setUnavailable(true); }
      }
    })();
    return () => controller.abort();
  }, [puzzle.id, puzzle.puzzleDate, puzzle.puzzleNumber, attemptId, officialEdition, canName, signedPrimary, signedDelivery, readGeneration, submission.viewOnly, expectedAccountId]);

  const own = signedPrimary && signedDelivery !== 'saved' ? null : view?.ownEntry ?? null;
  useEffect(()=>{
    if (own && view && !submission.viewOnly) rememberRank(expectedAccountId,puzzle.id,own.rank,view.totalEntries);
  },[expectedAccountId,own,puzzle.id,view,submission.viewOnly]);
  const automatic = view?.automaticEntries === true;
  // Do not present the legacy score opt-in while the server mode/eligibility is unknown.
  const canShowName = canName && !loading && !unavailable && view !== null
    && view.namingPaused !== true && (!signedPrimary || automatic)
    && (!signedPrimary || expectedAccountId === null)
    && (automatic ? own?.hasStoredName === false : own === null);
  return (
    <section className="daily-nine-leaderboard" aria-label="Top scores">
      <div className="daily-nine-leaderboard-heading">
        <div>
          {!officialEdition && <p className="daily-nine-leaderboard-eyebrow">Daily #{puzzle.puzzleNumber}</p>}
          {showHeading ? <h2>Top 10</h2> : null}
        </div>
        {!loading && !unavailable && view !== null && (
          <span className="daily-nine-leaderboard-count">
            {view.totalEntries} {automatic ? '' : 'named '}{view.totalEntries === 1 ? 'entry' : 'entries'}
          </span>
        )}
      </div>
      {loading ? <p className="daily-nine-leaderboard-status" role="status">Loading leaderboard…</p>
        : unavailable ? <p className="daily-nine-leaderboard-status">Leaderboard unavailable right now.</p>
        : view?.leaders.length ? (
          <ol className="daily-nine-leaderboard-list">
            {view.leaders.map((entry, index) => (
              <li className="daily-nine-leaderboard-row" key={index}>
                <span className="daily-nine-leaderboard-rank">{entry.rank}</span>
                <span className="daily-nine-leaderboard-name">{entry.displayName}</span>
                <strong className="daily-nine-leaderboard-score">{entry.points} PTS</strong>
              </li>
            ))}
          </ol>
        ) : <p className="daily-nine-leaderboard-status">{automatic ? 'No eligible scores yet.' : 'No named scores yet. You could be first.'}</p>}
      {submission.viewOnly ? <p className="daily-nine-leaderboard-note">{automatic ? 'Eligible first attempts appear automatically after completion.' : 'Only eligible first attempts can be submitted after completion.'}</p> : null}
      {!submission.viewOnly && own !== null ? <p className="daily-nine-leaderboard-own" role="status">
        Your rank: #{own.rank} of {view?.totalEntries} · {own.points} points
      </p> : null}
      {!submission.viewOnly && view?.namingPaused ? <p className="daily-nine-leaderboard-note">Saving names is temporarily unavailable.</p> : null}
      {!submission.viewOnly && signedPrimary && signedDelivery === 'private' ? <p className="daily-nine-leaderboard-note">This saved result is noncompetitive.</p>
        : !submission.viewOnly && signedPrimary && signedDelivery !== 'saved' ? null
        : !submission.viewOnly && canShowName ? (
        <form className="daily-nine-leaderboard-form" onSubmit={(event) => {
          event.preventDefault();
          void submitName();
        }}>
          <label htmlFor="daily-nine-leaderboard-name">{automatic ? 'Add your name' : 'Add your first-attempt score'}</label>
          <div className="daily-nine-leaderboard-fields">
            <input id="daily-nine-leaderboard-name" type="text" maxLength={32}
              placeholder="Name or nickname" autoComplete="nickname"
              value={name} onChange={(event) => {
                const next = 'value' in event.target && typeof event.target.value === 'string'
                  ? event.target.value : '';
                setName(next);
              }}
              disabled={submitting} required />
            <button className="button-primary" type="submit" disabled={submitting || name.trim().length === 0}>
              {submitting ? 'Submitting…' : automatic ? 'Save name' : 'Submit score'}
            </button>
          </div>
          <p className="daily-nine-leaderboard-note">{automatic ? 'Optional. Your score is listed as Anonymous unless you add a public name.' : 'Optional. Your name and score will be public. Only your first attempt counts.'}</p>
        </form>
      ) : !submission.viewOnly && own === null && !canName ? <p className="daily-nine-leaderboard-note">Only the first eligible attempt can be submitted. Replays do not qualify.</p>
        : !submission.viewOnly && automatic && own === null && canName ? <p className="daily-nine-leaderboard-note">Your eligible score appears after its result is recorded. Refresh if it is not yet listed.</p> : null}
      {message === null ? null : <p className="daily-nine-leaderboard-status" role="status">{message}</p>}
    </section>
  );

  async function submitName(): Promise<void> {
    if (!canShowName || submission.viewOnly || submitting || name.trim().length === 0) return;
    setSubmitting(true);
    setMessage(null);
    try {
      if (submission.signedPrimary) {
        setView(await submitSignedDailyNineLeaderboardName(puzzle, name.trim(), expectedAccountId));
        setName('');
        return;
      }
      if (submission.officialEdition) {
        // The server already committed the signed completion. Never send a
        // primary result, score, attempt ID or client-selected rank authority.
        const updated = await submitOfficialDailyNineLeaderboardName(puzzle, name.trim());
        setView(updated);
        setName('');
        return;
      }
      if (submission.attemptId === null) return;
      const state = await submitCompletedDailyResultIfNeeded({
        puzzle, rulesetVersion: 'points-v4', completedAtBats: submission.completedAtBats,
      }, { allowCreate: false });
      if (state !== 'submitted') {
        setMessage('Your first result has not been recorded yet. Please try again.');
        return;
      }
      const updated = await submitDailyNineLeaderboardName(submission.attemptId, name.trim());
      setView(updated);
      setName('');
    } catch {
      // A lost response may already have committed the immutable name.
      try {
        const restored = submission.signedPrimary
          ? await readSignedDailyNineLeaderboard(puzzle, true, undefined, expectedAccountId)
          : submission.officialEdition ? await readOfficialDailyNineLeaderboard(puzzle)
          : attemptId !== null ? await readOwnDailyNineLeaderboardRank(attemptId, new AbortController().signal) : null;
        if (restored) {
          setView(restored);
          if (savedLeaderboardNameMatches(restored, name)) {
            setName('');
            return;
          }
          if (restored.ownEntry !== null && (!restored.automaticEntries || restored.ownEntry.hasStoredName === true)) {
            setName('');
            setMessage('A name has already been saved for this score.');
            return;
          }
          if (restored.namingPaused) {
            setMessage('Saving names is temporarily unavailable.');
            return;
          }
        }
      } catch { /* Keep the normal retry message. */ }
      setMessage('Could not submit your name. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }
}

/** Keep the active game's optional leaderboard mounted without occupying the play surface. */
export function ActiveDailyNineLeaderboard({ puzzle, officialEdition, signedPrimary = false }: {
  puzzle: DailyNineLeaderboardProps['puzzle']; officialEdition: boolean; signedPrimary?: boolean;
}): JSX.Element {
  return <ActiveLeaderboardDisclosure>
    <DailyNineLeaderboard puzzle={puzzle} officialEdition={officialEdition} signedPrimary={signedPrimary} viewOnly />
  </ActiveLeaderboardDisclosure>;
}

export function ActiveLeaderboardDisclosure({ children }: { children: JSX.Element }): JSX.Element {
  return <details className="game-disclosure active-leaderboard-disclosure">
    <summary><span>Leaderboard</span><span className="active-leaderboard-chevron" aria-hidden="true" /></summary>
    {children}
  </details>;
}
