import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  analyse,
  REC_LABEL,
  REC_ORDER,
  SCORE_LABEL,
  type Loop,
  type Recommendation,
  type Score,
  type Scorecard,
  type Signal,
} from './model';
import './debrief.css';

type View = 'matrix' | 'cards';
type Cell = { row: number; col: number };

const firstName = (name: string) => name.split(' ')[0];
const initials = (name: string) =>
  name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2);

export default function Debrief({ loop }: { loop: Loop }) {
  const { signals, flagged, splitRows, recs, submittedCount } = useMemo(() => analyse(loop), [loop]);
  const cards = loop.scorecards;
  const comps = loop.competencies;

  const [view, setView] = useState<View>('matrix');
  const [focusOnly, setFocusOnly] = useState(false);
  const [active, setActive] = useState<Cell>(() => cellForSignal(signals[0]) ?? { row: 0, col: 0 });
  const [nudged, setNudged] = useState<Set<string>>(new Set());
  const gridRef = useRef<HTMLTableElement>(null);

  function cellForSignal(s?: Signal): Cell | null {
    if (!s) return null;
    if (s.kind === 'split') {
      return { row: comps.findIndex((c) => c.id === s.competencyId), col: cards.findIndex((c) => c.id === s.low) };
    }
    const col = cards.findIndex((c) => c.id === s.scorecardId);
    if (s.kind === 'pending') return { row: 0, col };
    // mismatch: jump to that interviewer's lowest score
    const card = cards[col];
    let row = 0;
    let lowest = 5;
    comps.forEach((c, i) => {
      const sc = card.ratings[c.id]?.score;
      if (sc != null && sc < lowest) {
        lowest = sc;
        row = i;
      }
    });
    return { row, col };
  }

  function goTo(s: Signal) {
    const cell = cellForSignal(s);
    if (!cell) return;
    setView('matrix');
    setActive(cell);
    requestAnimationFrame(() => focusCell(cell));
  }

  function focusCell({ row, col }: Cell) {
    gridRef.current?.querySelector<HTMLElement>(`[data-cell="${row}-${col}"]`)?.focus();
  }

  function onGridKey(e: KeyboardEvent) {
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    let next: Cell | null = null;
    if (moves[e.key]) {
      const [dr, dc] = moves[e.key];
      next = {
        row: Math.min(comps.length - 1, Math.max(0, active.row + dr)),
        col: Math.min(cards.length - 1, Math.max(0, active.col + dc)),
      };
    } else if (e.key === 'Home') next = { row: active.row, col: 0 };
    else if (e.key === 'End') next = { row: active.row, col: cards.length - 1 };
    if (!next) return;
    e.preventDefault();
    setActive(next);
    focusCell(next);
  }

  const selCard = cards[active.col];
  const selComp = comps[active.row];

  return (
    <div className="debrief">
      {/* ---------- 1. who + where things stand ---------- */}
      <header className="db-head">
        <div className="db-who">
          <span className="db-avatar" aria-hidden="true">{initials(loop.candidate)}</span>
          <div>
            <h3>{loop.candidate}</h3>
            <p>
              {loop.role} · {loop.stage}
            </p>
          </div>
        </div>
        <RecBar recs={recs} submitted={submittedCount} total={cards.length} />
      </header>

      {/* ---------- 2. what needs attention, before any detail ---------- */}
      <section className="db-signals" aria-labelledby="db-signals-title">
        <h4 id="db-signals-title">
          Worth a look <span className="db-count">{signals.length}</span>
        </h4>
        <ul>
          {signals.map((s, i) => (
            <li key={i}>
              <SignalRow
                signal={s}
                loop={loop}
                nudged={s.kind === 'pending' && nudged.has(s.scorecardId)}
                onOpen={() => goTo(s)}
                onNudge={
                  s.kind === 'pending' ? () => setNudged((n) => new Set(n).add(s.scorecardId)) : undefined
                }
              />
            </li>
          ))}
        </ul>
      </section>

      {/* ---------- 3. controls ---------- */}
      <div className="db-toolbar">
        <div className="seg" role="group" aria-label="View">
          <button type="button" aria-pressed={view === 'matrix'} onClick={() => setView('matrix')}>
            Matrix
          </button>
          <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>
            Scorecards
          </button>
        </div>
        {view === 'matrix' && (
          <button
            type="button"
            role="switch"
            aria-checked={focusOnly}
            className="switch"
            onClick={() => setFocusOnly((v) => !v)}
          >
            <span className="switch-track" aria-hidden="true">
              <span />
            </span>
            Only disagreements
          </button>
        )}
      </div>

      {/* ---------- 4. detail ---------- */}
      {view === 'matrix' ? (
        <div className="db-body">
          <div className="db-scroll">
            <table
              ref={gridRef}
              role="grid"
              aria-label={`Scores for ${loop.candidate}. Use arrow keys to move between cells.`}
              className={focusOnly ? 'is-focus' : undefined}
              onKeyDown={onGridKey}
            >
              <thead>
                <tr>
                  <th scope="col" className="db-corner">
                    <span className="sr-only">Competency</span>
                  </th>
                  {cards.map((c, col) => (
                    <th
                      key={c.id}
                      scope="col"
                      className={`${c.status === 'pending' ? 'is-pending' : ''} ${col === active.col ? 'is-col' : ''}`}
                    >
                      <span className="db-int">{c.interviewer}</span>
                      <span className="db-type">{c.interview}</span>
                      {c.recommendation ? (
                        <RecChip rec={c.recommendation} />
                      ) : (
                        <span className="chip chip--warn">{c.dueLabel ?? 'Pending'}</span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comps.map((comp, row) => (
                  <tr key={comp.id}>
                    <th scope="row" className={row === active.row ? 'is-row' : undefined}>
                      {comp.label}
                      {splitRows.has(comp.id) && <span className="chip chip--split">Split</span>}
                    </th>
                    {cards.map((card, col) => {
                      const score = card.ratings[comp.id]?.score ?? null;
                      const key = `${card.id}:${comp.id}`;
                      const isFlag = flagged.has(key);
                      const isSel = row === active.row && col === active.col;
                      return (
                        <td
                          key={card.id}
                          role="gridcell"
                          data-cell={`${row}-${col}`}
                          tabIndex={isSel ? 0 : -1}
                          aria-selected={isSel}
                          onClick={() => setActive({ row, col })}
                          onFocus={() => setActive({ row, col })}
                          className={[
                            'db-cell',
                            card.status === 'pending' ? 'is-pending' : score === null ? 'is-na' : `s${score}`,
                            isFlag ? 'is-flag' : 'is-calm',
                          ].join(' ')}
                        >
                          <CellLabel card={card} score={score} flagged={isFlag} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Detail card={selCard} compId={selComp.id} compLabel={selComp.label} loop={loop} flagged={flagged} />
        </div>
      ) : (
        <div className="db-cards">
          {cards.map((c) => (
            <ScorecardView key={c.id} card={c} loop={loop} mismatch={signals.some((s) => s.kind === 'mismatch' && s.scorecardId === c.id)} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ================================================================ pieces */

function RecBar({ recs, submitted, total }: { recs: { rec: Recommendation; count: number }[]; submitted: number; total: number }) {
  const positive = recs.filter((r) => r.rec === 'yes' || r.rec === 'strong_yes').reduce((a, r) => a + r.count, 0);
  return (
    <div className="db-recs">
      <p>
        <b>
          {positive} of {submitted}
        </b>{' '}
        recommend hire · {submitted}/{total} scorecards in
      </p>
      <div className="db-recbar" role="img" aria-label={recs.map((r) => `${REC_LABEL[r.rec]}: ${r.count}`).join(', ')}>
        {recs.map(
          (r) =>
            r.count > 0 && <span key={r.rec} className={`r-${r.rec}`} style={{ flexGrow: r.count }} />,
        )}
        {total - submitted > 0 && <span className="r-pending" style={{ flexGrow: total - submitted }} />}
      </div>
      <ul className="db-legend" aria-hidden="true">
        {REC_ORDER.map((r) => (
          <li key={r} className={`r-${r}`}>
            <i />
            {REC_LABEL[r]}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RecChip({ rec }: { rec: Recommendation }) {
  return <span className={`chip rec rec--${rec}`}>{REC_LABEL[rec]}</span>;
}

function CellLabel({ card, score, flagged }: { card: Scorecard; score: Score | null; flagged: boolean }) {
  if (card.status === 'pending') return <span className="db-na">Awaiting</span>;
  if (score === null) return <span className="db-na">Not assessed</span>;
  return (
    <span className="db-score">
      <b>{score}</b>
      <span className="db-word">{SCORE_LABEL[score]}</span>
      {flagged && (
        <span className="db-flag" title="Disagrees with another interviewer">
          <span className="sr-only">, disagrees with another interviewer</span>
        </span>
      )}
    </span>
  );
}

function Pips({ score }: { score: Score }) {
  return (
    <span className={`pips s${score}`} aria-hidden="true">
      {[1, 2, 3, 4].map((n) => (
        <i key={n} className={n <= score ? 'on' : undefined} />
      ))}
    </span>
  );
}

function Detail({
  card,
  compId,
  compLabel,
  loop,
  flagged,
}: {
  card: Scorecard;
  compId: string;
  compLabel: string;
  loop: Loop;
  flagged: Set<string>;
}) {
  const rating = card.ratings[compId];
  const score = rating?.score ?? null;
  const others = loop.scorecards.filter(
    (c) => c.id !== card.id && c.status === 'submitted' && c.ratings[compId]?.score != null,
  );

  return (
    <aside className="db-detail" aria-live="polite" aria-label="Selected score">
      <span className="eyebrow">{compLabel}</span>
      <h4>
        {card.interviewer}
        <small>{card.interview}</small>
      </h4>

      {card.status === 'pending' ? (
        <p className="db-note">
          This scorecard hasn’t been submitted ({card.dueLabel?.toLowerCase() ?? 'pending'}). Its column is held open so the
          gap is visible instead of silently missing.
        </p>
      ) : score === null ? (
        <p className="db-note">This interview didn’t cover {compLabel.toLowerCase()}.</p>
      ) : (
        <>
          <p className="db-big">
            <Pips score={score} /> {score} · {SCORE_LABEL[score]}
          </p>
          {rating?.note && <blockquote className="db-note">{rating.note}</blockquote>}
          {flagged.has(`${card.id}:${compId}`) && <p className="db-warn">Rated differently by other interviewers.</p>}
        </>
      )}

      {others.length > 0 && (
        <div className="db-compare">
          <span className="eyebrow">Others on {compLabel.toLowerCase()}</span>
          <ul>
            {others.map((o) => {
              const s = o.ratings[compId]!.score as Score;
              return (
                <li key={o.id}>
                  <span>{firstName(o.interviewer)}</span>
                  <Pips score={s} />
                  <b>{s}</b>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </aside>
  );
}

function SignalRow({
  signal: s,
  loop,
  nudged,
  onOpen,
  onNudge,
}: {
  signal: Signal;
  loop: Loop;
  nudged: boolean;
  onOpen: () => void;
  onNudge?: () => void;
}) {
  const card = (id: string) => loop.scorecards.find((c) => c.id === id)!;
  const comp = (id: string) => loop.competencies.find((c) => c.id === id)!;

  let tone = '';
  let title = '';
  let detail = '';
  if (s.kind === 'split') {
    const lo = card(s.low);
    const hi = card(s.high);
    const loS = lo.ratings[s.competencyId].score as Score;
    const hiS = hi.ratings[s.competencyId].score as Score;
    tone = 'split';
    title = `Split on ${comp(s.competencyId).label.toLowerCase()}`;
    detail = `${firstName(hi.interviewer)} rated ${hiS} · ${SCORE_LABEL[hiS]}, ${firstName(lo.interviewer)} rated ${loS} · ${SCORE_LABEL[loS]}`;
  } else if (s.kind === 'mismatch') {
    const c = card(s.scorecardId);
    tone = 'mismatch';
    title = `${firstName(c.interviewer)}’s “${REC_LABEL[c.recommendation!]}” doesn’t match their scores`;
    detail = `Average score ${s.mean.toFixed(1)} of 4 in ${c.interview.toLowerCase()}`;
  } else {
    const c = card(s.scorecardId);
    tone = 'pending';
    title = `${firstName(c.interviewer)}’s scorecard is missing`;
    detail = `${c.interview} · ${c.dueLabel ?? 'Pending'}`;
  }

  return (
    <div className={`signal signal--${tone}`}>
      <i aria-hidden="true" />
      <button type="button" className="signal-main" onClick={onOpen}>
        <b>{title}</b>
        <span>{detail}</span>
      </button>
      {onNudge && (
        <button
          type="button"
          className="btn btn--sm"
          onClick={onNudge}
          disabled={nudged}
          aria-label={nudged ? 'Reminder sent' : 'Send reminder'}
        >
          {nudged ? 'Sent' : 'Remind'}
        </button>
      )}
    </div>
  );
}

function ScorecardView({ card, loop, mismatch }: { card: Scorecard; loop: Loop; mismatch: boolean }) {
  return (
    <article className={`db-sc ${card.status === 'pending' ? 'is-pending' : ''}`}>
      <header>
        <div>
          <h4>{card.interviewer}</h4>
          <p>{card.interview}</p>
        </div>
        {card.recommendation ? <RecChip rec={card.recommendation} /> : <span className="chip chip--warn">{card.dueLabel}</span>}
      </header>
      {mismatch && <p className="db-warn">Recommendation is more positive than the scores below.</p>}
      {card.summary && <p className="db-summary">{card.summary}</p>}
      {card.status === 'submitted' && (
        <ul>
          {loop.competencies.map((c) => {
            const r = card.ratings[c.id];
            if (!r || r.score === null) return null;
            return (
              <li key={c.id}>
                <div>
                  <b>{c.label}</b>
                  <span>
                    <Pips score={r.score} /> {r.score} · {SCORE_LABEL[r.score]}
                  </span>
                </div>
                {r.note && <p>{r.note}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}
