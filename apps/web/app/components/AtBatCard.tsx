'use client';

import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import {
  type PlayerSearchResult,
} from '@initial-baseball/engine';
import { DEFAULT_ALPHA_SETTINGS, POINTS_V3_DAILY_RULESET_VERSION, POINTS_V4_DAILY_RULESET_VERSION } from '@initial-baseball/shared';
import type {
  DailyGuessResult,
  DailyPublicPuzzlePitch,
  DailyRulesetVersion,
} from '@initial-baseball/shared';
import type { DailyAtBatUiState } from '../dailyClientState';
import type { DailyNineAtBatComparisonState } from '../dailyNineAtBatComparisonState';
import { DailyNineAtBatComparison } from './DailyNineAtBatComparison';
import { PlayerRevealCard } from './PlayerRevealCard';
import { ResultDisplay } from './ResultDisplay';
import { ResultsDropdown } from './ResultsDropdown';
import { SearchInput } from './SearchInput';
import { ConfirmGiveUp } from './ConfirmGiveUp';

type AtBatCardProps = {
  atBat: DailyPublicPuzzlePitch;
  rulesetVersion: DailyRulesetVersion;
  state: DailyAtBatUiState;
  requestPending: boolean;
  giveUpPending: boolean;
  requestError: string | null;
  comparison: DailyNineAtBatComparisonState;
  practiceOnly?: boolean;
  terminalAwardedPoints: number | null;
  nextActionLabel?: string;
  onQueryChange: (query: string) => void;
  onSelectPlayer: (result: PlayerSearchResult) => void;
  onRevealHint: () => void;
  onSubmit: () => void;
  onGiveUp: () => void;
  onNextPitch: () => void;
};

export function AtBatCard({
  atBat,
  rulesetVersion,
  state,
  requestPending,
  giveUpPending,
  requestError,
  comparison,
  practiceOnly = false,
  terminalAwardedPoints,
  nextActionLabel = 'Next At Bat',
  onQueryChange,
  onSelectPlayer,
  onRevealHint,
  onSubmit,
  onGiveUp,
  onNextPitch,
}: AtBatCardProps): JSX.Element {
  const [results, setResults] = useState<PlayerSearchResult[]>([]);
  const refined = rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION;
  const hasRevealedAllHints = state.revealCount >= 4;
  const guessPending = requestPending && !giveUpPending;
  const resolvedTerminalResult = state.submittedResult !== null && state.submittedResult.kind !== 'incorrect'
    ? state.submittedResult
    : null;

  useEffect(() => {
    const query = state.query.trim();
    if (query.length === 0 || state.selectedPlayerId !== null) {
      setResults([]);
      return;
    }
    const controller = new AbortController();
    const timer = globalThis.setTimeout(() => {
      void fetch(`/api/players/search?q=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error(`Search failed with ${response.status}.`);
          return response.json() as Promise<{ results?: PlayerSearchResult[] }>;
        })
        .then((payload) => setResults(Array.isArray(payload.results) ? payload.results.slice(0, 5) : []))
        .catch((error: unknown) => {
          if (!(error instanceof DOMException && error.name === 'AbortError')) setResults([]);
        });
    }, 120);
    return () => {
      globalThis.clearTimeout(timer);
      controller.abort();
    };
  }, [state.query, state.selectedPlayerId]);

  if (resolvedTerminalResult !== null) {
    const isPointsV4 = rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION;
    if (isPointsV4 && terminalAwardedPoints === null) {
      throw new Error('A resolved Daily Nine result requires authoritative awarded points.');
    }
    return (
      <div className={isPointsV4 ? 'at-bat-card at-bat-card-resolved at-bat-card-resolved-tiles' : 'at-bat-card at-bat-card-resolved'}>
        {!isPointsV4 && <div className="pitch-meta">
          <span className="pitch-number">{`At Bat ${atBat.pitchNumber}`}</span>
          <CountIndicator label="Strikes" filledCount={state.strikeCount} total={3} />
        </div>}
        {isPointsV4 && <p className={resolvedTerminalResult.outcome === 'K' ? 'refined-reveal-outcome refined-reveal-outcome-strikeout' : 'refined-reveal-outcome'} aria-live="polite">{formatRevealOutcome(resolvedTerminalResult.outcome)}</p>}
        {state.reveal === null ? null : <PlayerRevealCard reveal={state.reveal} refined={isPointsV4} />}
        <div className="terminal-result-stack">
          {isPointsV4 ? null : (
            <ResultDisplay
              result={resolvedTerminalResult}
              rulesetVersion={rulesetVersion}
              {...(terminalAwardedPoints === null ? {} : { awardedPoints: terminalAwardedPoints })}
            />
          )}
          <DailyNineAtBatComparison
            state={comparison}
            practiceOnly={practiceOnly}
            {...(isPointsV4 && terminalAwardedPoints !== null
              ? { summaryPoints: terminalAwardedPoints, summaryOutcome: resolvedTerminalResult.outcome }
              : {})}
          />
        </div>
        <button
          type="button"
          className="button-primary button-next-at-bat"
          onClick={onNextPitch}
        >
          {nextActionLabel}
        </button>
      </div>
    );
  }

  const submitButton = <button
    type="button"
    className="button-primary"
    onClick={onSubmit}
    disabled={state.selectedPlayerId === null || requestPending}
    aria-busy={guessPending}
    aria-label={guessPending ? undefined : 'Submit Guess'}
  >{guessPending ? 'Checking…' : refined ? 'Submit' : 'Submit Guess'}</button>;
  const hintButton = <button
    type="button"
    className="button-secondary button-hint"
    onClick={onRevealHint}
    disabled={hasRevealedAllHints || requestPending}
    aria-label={refined && hasRevealedAllHints ? 'All Hints Revealed' : undefined}
  >{refined ? 'Reveal hint' : hasRevealedAllHints ? 'All Hints Revealed'
    : rulesetVersion === POINTS_V3_DAILY_RULESET_VERSION ? 'Reveal Next Hint · −1 point'
    : 'Reveal Next Hint'}</button>;
  const giveUp = <ConfirmGiveUp
    key={`${atBat.pitchNumber}:${state.revealCount}:${state.strikeCount}:${state.selectedPlayerId ?? ''}:${state.query}`}
    className="button-secondary button-give-up"
    onConfirm={onGiveUp} disabled={requestPending} pending={giveUpPending}
  />;
  const hints = state.revealedHints.length > 0 ? <div className="hint-list">
    {state.revealedHints.map(hint => <div key={hint.hintLabel} className={hint.hintLabel === 'Teams' ? 'revealed-hint hint-teams' : 'revealed-hint'}>
      <span className="hint-label">{hint.hintLabel}</span>
      <p className="hint-value">{hint.hintValue}</p>
    </div>)}
  </div> : null;
  const initials = <div className="initials-block"><strong className="initials-value">{atBat.initials}</strong></div>;
  return (
    <div className={refined ? 'at-bat-card at-bat-card-refined' : 'at-bat-card'}>
      {!refined && <div className="pitch-meta">
        <span className="pitch-number">Who is the player?</span>
        <CountIndicator label="Strikes" filledCount={state.strikeCount} total={3} />
      </div>}
      {refined ? <div className="refined-clue">
        {initials}
        <FixedDailyHintCard revealedHints={state.revealedHints.slice(0, state.revealCount)} />
      </div> : <>
        {initials}
        <section className="hint-block" aria-label="Revealed hints">
          <div className="hint-heading"><span className="hint-label">Hints</span><span className="hint-progress">{`${state.revealCount}/4 hints`}</span></div>
          {hints}
        </section>
      </>}
      <div className={state.selectedPlayerId === null ? 'search-shell' : 'search-shell search-shell-selected'}>
        <div className={refined ? 'refined-guess-bar' : undefined}>
          <SearchInput value={state.query} onChange={onQueryChange} compact={refined} />
          {refined && submitButton}
        </div>
        <ResultsDropdown
          results={results}
          visible={state.query.trim().length > 0 && state.selectedPlayerId === null}
          selectedPlayerId={state.selectedPlayerId}
          onSelect={handleSelect}
        />
      </div>

      {rulesetVersion === POINTS_V4_DAILY_RULESET_VERSION && (state.wrongGuesses?.length ?? 0) > 0 ? (
        <section className="wrong-guess-history" aria-label="Wrong guesses for this at-bat" aria-live="polite">
          <span className="wrong-guess-history-label">Already guessed</span>
          <ul>
            {state.wrongGuesses?.map((guess, index) => (
              <li key={index}>{guess.displayName}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {state.submittedResult !== null && state.submittedResult.kind === 'incorrect' ? (
        <ResultDisplay result={state.submittedResult} rulesetVersion={rulesetVersion} />
      ) : null}
      {requestError === null ? null : <p className="request-error" role="alert">{requestError}</p>}

      <div className={refined ? 'at-bat-actions refined-actions' : 'at-bat-actions'}>
        {refined ? <><CountIndicator label="Strikes" filledCount={state.strikeCount} total={3} />{hintButton}{giveUp}</> : <>{giveUp}<div className="at-bat-actions-right">{hintButton}{submitButton}</div></>}
      </div>
    </div>
  );

  function handleSelect(result: PlayerSearchResult): void {
    onSelectPlayer(result);
  }
}

function formatRevealOutcome(outcome: string): string {
  switch (outcome) {
    case 'HR': return 'Home run';
    case '3B': return 'Triple';
    case '2B': return 'Double';
    case '1B': return 'Single';
    case 'BB': return 'Walk';
    case 'K': return 'Strikeout';
    default: return outcome;
  }
}

/** Fixed public categories, not a preview of the unrevealed clue payload.
 * The existing signed reveal action is the sole way values enter this view. */
function FixedDailyHintCard({ revealedHints }: { revealedHints: DailyAtBatUiState['revealedHints'] }): JSX.Element {
  return <section className="hint-block hint-block-daily-nine" aria-label="Hints">
    <div className="hint-list">
      {DEFAULT_ALPHA_SETTINGS.hintConfig.map(({ hintType, displayLabel }) => {
        const hint = revealedHints.find(item => item.hintType === hintType);
        const stats = hintType === 'stats';
        return <div key={hintType} className={`hint-slot hint-slot-${hintType}${hint ? ' revealed-hint' : ' masked-hint'}`}>
          <span className="hint-label">{hintType === 'main_decade' ? 'Decade' : hint?.hintLabel ?? displayLabel}</span>
          <div className="hint-slot-content" aria-live="polite">
            {hint ? (stats ? <StatsHintValue value={hint.hintValue} /> : <p className="hint-value">{hint.hintValue}</p>)
              : <><span className="sr-only">Not revealed</span>
                {stats ? <div className="hint-stat-grid hint-stat-placeholders" aria-hidden="true">
                  {Array.from({ length: 6 }, (_, index) => <div className="hint-stat-tile" key={index}><span className="hint-mask hint-mask-label" /><span className="hint-mask" /></div>)}
                </div> : <div className="hint-value-placeholder" aria-hidden="true"><span className="hint-mask" /></div>}
              </>}
          </div>
        </div>;
      })}
    </div>
  </section>;
}

/** Render only the already authorized, frozen stat string. Preserve unusual
 * historical or unavailable values verbatim rather than guessing their format. */
function StatsHintValue({ value }: { value: string }): JSX.Element {
  const entries = value.split(' / ').map(part =>
    /^([A-Z][A-Z0-9%+]*?) ([-+]?(?:\d[\d,]*(?:\.\d+)?|\.\d+))$/.exec(part));
  if (entries.some(entry => entry === null)) return <p className="hint-value">{value}</p>;
  return <dl className="hint-stat-grid">
    {entries.map((entry, index) => <div className="hint-stat-tile" key={index}>
      <dt>{entry![1]}</dt><dd>{entry![2]}</dd>
    </div>)}
  </dl>;
}

function CountIndicator({
  label,
  filledCount,
  total,
}: {
  label: string;
  filledCount: number;
  total: number;
}): JSX.Element {
  return (
    <div className="at-bat-count">
      <span className="at-bat-count-label">{label}</span>
      <div className="at-bat-count-markers" aria-label={`${filledCount} of ${total} ${label.toLowerCase()}`} role="img">
        {Array.from({ length: total }, (_, index) => (
          <span
            key={`${label}-${index}`}
            className={index < filledCount ? 'at-bat-count-marker filled' : 'at-bat-count-marker'}
            aria-hidden="true"
          >
            {index < filledCount ? '●' : '○'}
          </span>
        ))}
      </div>
    </div>
  );
}
