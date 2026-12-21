'use client';
import React, { useState, type JSX } from 'react';
import type { DailyNineCompletedComparisonState } from '../useDailyNineCompletedComparison';
import { createFinalDistributionModel } from '../dailyScoreDistributionModels';

export function FinalScoreHistogram({ comparison, showHeading = true, totalAtBats = 9 }: { comparison: DailyNineCompletedComparisonState; showHeading?: boolean; totalAtBats?: number }): JSX.Element {
  const model = createFinalDistributionModel(comparison, totalAtBats);
  const [selectedScore, setSelectedScore] = useState<number | null>(null);
  const selected = model.status === 'ready'
    ? model.bins.find(bin => bin.score === selectedScore) ?? null : null;
  const graphWidth = model.bins.length * 10;
  const markerX = ((model.markerIndex ?? 0) + 0.5) * 10;
  const markerPercent = model.status === 'ready' ? ((model.markerIndex ?? 0) + 0.5) * 100 / model.bins.length : 0;
  return (
    <section className="score-distribution-panel" aria-label="Final score distribution">
      {showHeading ? <h2>Final Score Distribution</h2> : null}
      <p>How many total points other players scored in this game.</p>
      {model.status !== 'ready' ? (
        <p className="score-dist-empty" role="status">
          {model.status === 'loading' ? 'Loading score distribution…'
            : model.status === 'empty' ? 'Waiting for another completed game.'
            : 'Final score distribution unavailable.'}
        </p>
      ) : (
        <>
          <div className="score-final-graph">
            <svg viewBox={`0 0 ${graphWidth} 150`} role="group" aria-label={'Completed scores from ' + model.min + ' through ' + model.max + ', ' + model.count + ' other games'} preserveAspectRatio="none">
              <line x1="0" x2={graphWidth} y1="132" y2="132" className="score-final-baseline" />
              {model.bins.map((bin, index) => bin.count === 0 ? null : (
                <rect key={bin.score} x={index * 10 + 1} y={132 - bin.height}
                  width="8" height={bin.height} rx="1" className={selectedScore === bin.score ? 'score-final-bar score-final-bar-active' : 'score-final-bar'}
                  role="button" tabIndex={0}
                  aria-label={bin.score + ' points: ' + bin.count + ' results, ' + bin.percent.toFixed(1) + '%'}
                  onClick={() => setSelectedScore(bin.score)}
                  onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedScore(bin.score); } }}
                ><title>{bin.score + ' points · ' + bin.count + ' results'}</title></rect>
              ))}
              <line x1={markerX} x2={markerX} y1="28" y2="132" className="score-final-marker-line" />
            </svg>
            <strong className="score-final-marker-label"
              style={{ left: 'clamp(23px, ' + markerPercent + '%, calc(100% - 23px))' }}>
              {model.own}
            </strong>
          </div>
          <div className="score-final-ticks" aria-hidden="true">
            {Array.from({ length: 5 }, (_, i) => <span key={i}>{model.min + (model.max - model.min) * i / 4}</span>)}
          </div>
          <label className="score-final-select">
            <span>Explore score</span>
            <input type="range" min={model.min} max={model.max} step={model.step}
              value={selectedScore ?? model.own ?? model.min}
              onChange={event => setSelectedScore(Number((event.target as unknown as { value: string }).value))}
              aria-label="Inspect completed-game score bucket" />
          </label>
          <p className="score-dist-detail" role="status" aria-live="polite">
            {selected === null ? 'Your score: ' + model.own + ' points. Select a bar or use the slider to inspect the other results.'
              : selected.score + ' points · ' + selected.count + ' completed game' + (selected.count === 1 ? '' : 's')
                + ' · ' + selected.percent.toFixed(1) + '% of ' + model.count + ' other results'}
          </p>
        </>
      )}
    </section>
  );
}
