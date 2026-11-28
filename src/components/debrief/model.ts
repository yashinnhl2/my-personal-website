/**
 * Debrief — data model for a hiring-loop overview.
 *
 * The UI shaped this model: to show disagreement at a glance, every interview
 * has to rate against ONE shared competency list. An interview that doesn't
 * cover a competency stores `null` ("not assessed"), which the UI keeps
 * visually distinct from a scorecard that hasn't been submitted yet.
 */

export type Score = 1 | 2 | 3 | 4;
export type Recommendation = 'strong_no' | 'no' | 'yes' | 'strong_yes';

export interface Competency {
  id: string;
  label: string;
}

export interface Rating {
  score: Score | null; // null = not covered by this interview
  note?: string;
}

export interface Scorecard {
  id: string;
  interviewer: string;
  interview: string;
  status: 'submitted' | 'pending';
  dueLabel?: string;
  recommendation?: Recommendation;
  ratings: Record<string, Rating>;
  summary?: string;
}

export interface Loop {
  candidate: string;
  role: string;
  stage: string;
  competencies: Competency[];
  scorecards: Scorecard[];
}

export const SCORE_LABEL: Record<Score, string> = {
  1: 'Strong concern',
  2: 'Concern',
  3: 'Good',
  4: 'Strong',
};

export const REC_LABEL: Record<Recommendation, string> = {
  strong_no: 'Strong no',
  no: 'No',
  yes: 'Yes',
  strong_yes: 'Strong yes',
};

export const REC_ORDER: Recommendation[] = ['strong_no', 'no', 'yes', 'strong_yes'];

/* ---------------------------------------------------------------- signals */

export type Signal =
  | { kind: 'split'; competencyId: string; low: string; high: string; spread: number }
  | { kind: 'mismatch'; scorecardId: string; mean: number }
  | { kind: 'pending'; scorecardId: string };

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Cells worth a second look, keyed `${scorecardId}:${competencyId}`. */
export function analyse(loop: Loop) {
  const submitted = loop.scorecards.filter((c) => c.status === 'submitted');
  const signals: Signal[] = [];
  const flagged = new Set<string>();
  const splitRows = new Set<string>();

  for (const comp of loop.competencies) {
    const rated = submitted
      .map((c) => ({ c, s: c.ratings[comp.id]?.score ?? null }))
      .filter((x): x is { c: Scorecard; s: Score } => x.s !== null);
    if (rated.length < 2) continue;

    const scores = rated.map((r) => r.s);
    const spread = Math.max(...scores) - Math.min(...scores);
    if (spread < 2) continue;

    splitRows.add(comp.id);
    const mid = median(scores);
    for (const r of rated) {
      // with two ratings both sides of the split matter; with more, flag the outliers
      if (rated.length === 2 || Math.abs(r.s - mid) >= 1.5) flagged.add(`${r.c.id}:${comp.id}`);
    }
    const low = rated.reduce((a, b) => (b.s < a.s ? b : a));
    const high = rated.reduce((a, b) => (b.s > a.s ? b : a));
    signals.push({ kind: 'split', competencyId: comp.id, low: low.c.id, high: high.c.id, spread });
  }

  for (const c of submitted) {
    const scores = Object.values(c.ratings)
      .map((r) => r.score)
      .filter((s): s is Score => s !== null);
    if (!scores.length || !c.recommendation) continue;
    const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
    const positive = c.recommendation === 'yes' || c.recommendation === 'strong_yes';
    if ((positive && mean < 2.5) || (!positive && mean > 3)) {
      signals.push({ kind: 'mismatch', scorecardId: c.id, mean });
    }
  }

  for (const c of loop.scorecards) {
    if (c.status === 'pending') signals.push({ kind: 'pending', scorecardId: c.id });
  }

  const recs = REC_ORDER.map((r) => ({
    rec: r,
    count: submitted.filter((c) => c.recommendation === r).length,
  }));

  return { signals, flagged, splitRows, recs, submittedCount: submitted.length };
}
