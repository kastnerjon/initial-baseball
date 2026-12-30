import type { JSX } from 'react';
import type {
  CanonicalRevealStatLine,
  CanonicalRevealViewModel,
  RevealStatKind,
} from '../canonicalRevealViewModel';
import { careerSummary, detailFields, displayStat, statValue } from '../careerSummary';
import { normalizeCanonicalRevealViewModel } from '../normalizeCanonicalRevealViewModel';
import {
  getRevealColumns,
  type RevealColumnOverrides,
} from '../revealPresentationConfig';

type PlayerRevealCardProps = {
  reveal: CanonicalRevealViewModel;
  columns?: RevealColumnOverrides;
  refined?: boolean;
  /** Resolved games can group the normalized career detail with the score distribution. */
  renderResult?: (careerStats?: JSX.Element) => JSX.Element;
};

const EMPTY_VALUE = '—';

export function PlayerRevealCard({
  reveal,
  columns,
  refined = false,
  renderResult,
}: PlayerRevealCardProps): JSX.Element {
  const viewModel = normalizeCanonicalRevealViewModel(reveal);
  const role = formatRole(viewModel.playerType);
  const position = viewModel.primaryPosition;
  const identity = refined
    ? [position === 'P' ? (viewModel.playerType === 'two-way' ? 'Two-way · P' : 'Pitcher') : position ?? (viewModel.playerType === 'pitcher' ? role : null)]
    : [role, position];
  const meta = [viewModel.yearsPlayedDisplay, ...identity]
    .filter((value) => value !== null)
    .join(' · ') || EMPTY_VALUE;
  const teamsDisplay = viewModel.teamIds.join(', ');

  const careerStats = <SeasonStatsContent refined={refined} reveal={viewModel} columnOverrides={columns} />;
  const paired = refined && renderResult !== undefined;
  const card = (
    <section className="player-reveal-card" aria-label={`Player reveal: ${viewModel.displayName}`}>
      <div className="player-reveal-heading">
        {!refined && <span className="player-reveal-kicker">Player Reveal</span>}
        <h2 className="player-reveal-name">{viewModel.displayName}</h2>
        {refined && typeof viewModel.hallOfFame === 'string' && viewModel.hallOfFame && (
          <p className="reveal-hall"><span aria-hidden="true">★ </span>{viewModel.hallOfFame}</p>
        )}
        <p className="player-reveal-meta">{meta}</p>
        <p className="player-reveal-teams">
          {teamsDisplay.length === 0 ? 'Teams unavailable' : teamsDisplay}
        </p>
      </div>
      {refined ? <CareerStatTiles reveal={viewModel} columnOverrides={columns} />
        : <CareerStatStrip reveal={viewModel} columnOverrides={columns} />}
      {!paired && (
        <details key={viewModel.playerId} className="player-season-stats">
          <summary>Career highs &amp; season-by-season stats</summary>
          {careerStats}
        </details>
      )}
    </section>
  );
  return <>{card}{renderResult?.(paired ? careerStats : undefined)}</>;
}

/** Current summary fields are independent of the full season tables. */
function CareerStatTiles({ reveal, columnOverrides }: {
  reveal: CanonicalRevealViewModel;
  columnOverrides: RevealColumnOverrides | undefined;
}): JSX.Element {
  return <div className="player-reveal-stat-lines">
    {reveal.career.lines.map(line => {
      const fields = careerSummary(line, columnOverrides?.[line.kind]);
      return <section key={line.kind} className="refined-career-tile" aria-label={`Career ${getStatLineLabel(line.kind).toLowerCase()} summary`}>
        <h3>{reveal.career.lines.length > 1 ? `Career ${getStatLineLabel(line.kind).toLowerCase()}` : 'Career stats'}</h3>
        <dl className="refined-career-grid">
          {fields.map(({ label, value }) => <div key={label}>
            <dt><abbr title={STAT_LABELS[label] ?? label}>{label}</abbr></dt>
            <dd>{displayStat(value)}</dd>
          </div>)}
        </dl>
      </section>;
    })}
  </div>;
}

function CareerStatStrip({
  reveal,
  columnOverrides,
}: {
  reveal: CanonicalRevealViewModel;
  columnOverrides: RevealColumnOverrides | undefined;
}): JSX.Element {
  return (
    <div className="player-reveal-stat-lines">
      {reveal.career.lines.map((line) => {
        const columns = getRevealColumns(line.kind, columnOverrides);
        return (
          <StatLineGroup
            key={line.kind}
            line={line}
            columns={columns}
            showHeading={reveal.career.lines.length > 1}
            rows={[{
              key: `career:${line.kind}`,
              label: 'Career',
              values: columns.map(
                (column) => line.stats[column] ?? EMPTY_VALUE,
              ),
            }]}
            ariaLabel={`Career ${getStatLineLabel(line.kind).toLowerCase()} summary`}
          />
        );
      })}
    </div>
  );
}

function CareerSeasonPeaks({ reveal }: { reveal: CanonicalRevealViewModel }): JSX.Element | null {
  const peaks = reveal.career.regularSeasonPeaks;
  const entries = [
    ...(reveal.playerType !== 'pitcher' && peaks?.homeRuns
      ? [{ kind: 'hr', label: 'Home runs', ...peaks.homeRuns }] : []),
    ...(reveal.playerType !== 'hitter' && peaks?.strikeouts
      ? [{ kind: 'so', label: 'Strikeouts', ...peaks.strikeouts }] : []),
  ];
  if (entries.length === 0) return null;

  return (
    <section className="player-reveal-career-peaks" aria-label="Single-season highs">
      <h3>Single-season highs</h3>
      <dl>
        {entries.map((entry) => (
          <div key={entry.kind}>
            <dt>{entry.label}</dt>
            <dd><strong>{entry.value}</strong> <span>({entry.season})</span></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function SeasonStatsContent({
  reveal,
  refined,
  columnOverrides,
}: {
  refined: boolean;
  reveal: CanonicalRevealViewModel;
  columnOverrides: RevealColumnOverrides | undefined;
}): JSX.Element {
  const highs = refined && Array.isArray(reveal.highlights) ? reveal.highlights.filter(item =>
    item && typeof item.label === 'string' && typeof item.display === 'string' && Number.isInteger(item.year)) : [];
  return (
    <>
      {highs.length ? (
        <section className="reveal-highs" aria-label="Single-season highs">
          <h3>Single-season highs</h3>
          <dl>{highs.map(item => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd>{item.display} <span>({item.year})</span></dd>
            </div>
          ))}</dl>
          {highs.some(item => ['AVG','OPS'].includes(item.label)) && <small>AVG and OPS · 400+ AB</small>}
          {highs.some(item => item.label.startsWith('Lowest')) && <small>ERA and WHIP · 50+ IP</small>}
        </section>
      ) : <CareerSeasonPeaks reveal={reveal} />}
      {refined && reveal.seasons.length > 0 && (
        <div className="reveal-season-heading"><h3>Season by season</h3><span>Scroll for more →</span></div>
      )}
      {reveal.seasons.length === 0 && <p>No season stats available.</p>}
      {(refined || reveal.seasons.length > 0) && (
        <SeasonStatTables refined={refined} reveal={reveal} columnOverrides={columnOverrides} />
      )}
    </>
  );
}

function SeasonStatTables({
  reveal,
  columnOverrides,
  refined,
}: {
  refined: boolean;
  reveal: CanonicalRevealViewModel;
  columnOverrides: RevealColumnOverrides | undefined;
}): JSX.Element {
  return (
    <div className="player-reveal-stat-lines">
      {reveal.career.lines.map((careerLine) => {
        const columns = refined && !columnOverrides?.[careerLine.kind]
          ? detailFields[careerLine.kind] : getRevealColumns(careerLine.kind, columnOverrides);
        const values = (line?: CanonicalRevealStatLine) => columns.map(column => {
          if (!line) return EMPTY_VALUE;
          return refined ? displayStat(statValue(line.stats, column)) : line.stats[column] ?? EMPTY_VALUE;
        });
        return (
          <StatLineGroup
            key={careerLine.kind}
            line={careerLine}
            columns={columns}
            showHeading={reveal.career.lines.length > 1}
            rows={[...reveal.seasons.map((season) => {
              const line = season.lines.find(
                (candidate) => candidate.kind === careerLine.kind,
              );
              return {
                key: `${season.season}:${season.teamIds.join(',')}:${careerLine.kind}`,
                label: String(season.season),
                team: season.teamIds.join(', ') || EMPTY_VALUE,
                values: values(line),
              };
            }), ...(refined ? [{ key: 'career', label: 'Career', team: EMPTY_VALUE, values: values(careerLine) }] : [])]}
            ariaLabel={`Season-by-season ${getStatLineLabel(careerLine.kind).toLowerCase()} statistics`}
          />
        );
      })}
    </div>
  );
}

function StatLineGroup({
  line,
  columns,
  showHeading,
  rows,
  ariaLabel,
}: {
  line: CanonicalRevealStatLine;
  columns: readonly string[];
  showHeading: boolean;
  rows: StatTableRow[];
  ariaLabel: string;
}): JSX.Element {
  return (
    <section aria-label={showHeading ? getStatLineLabel(line.kind) : undefined}>
      {showHeading ? <h3>{getStatLineLabel(line.kind)}</h3> : null}
      <StatTable
        columns={columns}
        rows={rows}
        ariaLabel={ariaLabel}
      />
    </section>
  );
}

type StatTableRow = {
  key: string;
  label: string;
  team?: string;
  values: Array<number | string | undefined>;
};

function StatTable({
  columns,
  rows,
  ariaLabel,
}: {
  columns: readonly string[];
  rows: StatTableRow[];
  ariaLabel: string;
}): JSX.Element {
  const isSeasonTable = rows.some((row) => row.team !== undefined);
  return (
    <div className="player-reveal-stat-strip" role="region" aria-label={ariaLabel} tabIndex={0}>
      <table>
        <caption className="sr-only">{ariaLabel}</caption>
        <thead>
          <tr>
            <th scope="col">{isSeasonTable ? 'Season' : 'Summary'}</th>
            {isSeasonTable ? <th scope="col" className="stat-team">Team</th> : null}
            {columns.map((column) => (
              <th key={column} scope="col"><abbr title={STAT_LABELS[column] ?? column}>{column}</abbr></th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={row.key === 'career' ? 'reveal-career-total' : undefined}>
              <th scope="row">{row.label}</th>
              {isSeasonTable ? <td className="stat-team">{row.team}</td> : null}
              {row.values.map((value, index) => (
                <td key={columns[index]}>{value ?? EMPTY_VALUE}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function getStatLineLabel(kind: RevealStatKind): string {
  return kind === 'pitcher' ? 'Pitching' : 'Batting';
}

function formatRole(role: CanonicalRevealViewModel['playerType']): string {
  switch (role) {
    case 'hitter':
      return 'Hitter';
    case 'pitcher':
      return 'Pitcher';
    case 'two-way':
      return 'Two-way';
  }
}

const STAT_LABELS: Record<string, string> = {
  G: 'Games', '2B': 'Doubles', '3B': 'Triples', BB: 'Walks', ER: 'Earned runs',
  TB: 'Total bases', XBH: 'Extra-base hits', 'K/BB': 'Strikeouts per walk',
  'BB/9': 'Walks per nine innings', 'H/9': 'Hits per nine innings',
  AVG: 'Batting average', 'K/9': 'Strikeouts per nine innings',
  AB: 'At bats', H: 'Hits', HR: 'Home runs', BA: 'Batting average',
  R: 'Runs', RBI: 'Runs batted in', SB: 'Stolen bases',
  OBP: 'On-base percentage', SLG: 'Slugging percentage', OPS: 'On-base plus slugging',
  W: 'Wins', L: 'Losses', SV: 'Saves', ERA: 'Earned run average',
  WHIP: 'Walks and hits per inning pitched', K: 'Strikeouts', IP: 'Innings pitched',
};
