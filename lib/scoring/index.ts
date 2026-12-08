// Plain code: turns the AI's judgements into the %. The AI never produces the score itself.
import { SCORING_CONFIG } from '../../config';

export type Importance = 'must' | 'nice';
export type Verdict = 'met' | 'partial' | 'missing';

export interface Requirement {
  text: string;
  importance: Importance;
}

export interface Judgement {
  verdict: Verdict;
  /** Exact quote from the resume as proof; empty when missing. */
  quote: string;
}

export interface JudgedRequirement extends Requirement, Judgement {
  /** True if the proof check downgraded the AI's answer to missing. */
  downgraded: boolean;
}

const POINTS: Record<Verdict, number> = { met: 1, partial: 0.5, missing: 0 };
const WEIGHT: Record<Importance, number> = { must: 2, nice: 1 };

/** Lowercase, unify quotes/dashes, drop punctuation and all spacing/line breaks. */
export function normalizeForProof(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[“”„‟]/g, '"')
    .replace(/[‐-―−]/g, '-')
    .replace(/[^\p{L}\p{N}+#]/gu, '');
}

/** A quote that is not in the resume downgrades the answer to missing. */
export function checkProof(req: Requirement, j: Judgement, resumeText: string): JudgedRequirement {
  if (j.verdict === 'missing') return { ...req, ...j, downgraded: false };
  // A quote may join exact pieces with "…", line breaks, commas or semicolons (e.g. two date ranges,
  // or list items that are not side by side); every piece must be found word for word.
  const resume = normalizeForProof(resumeText);
  const fragments = j.quote.split(/\.\.\.|…|\n|[,;]/).map(normalizeForProof).filter(Boolean);
  const found = fragments.length > 0 && fragments.every((f) => f.length >= 2 && resume.includes(f));
  return found
    ? { ...req, ...j, downgraded: false }
    : { ...req, verdict: 'missing', quote: j.quote, downgraded: true };
}

/** Must-haves count ×2, nice-to-haves ×1; points earned ÷ maximum points, rounded to a whole %. */
export function calculateScore(judged: Pick<JudgedRequirement, 'verdict' | 'importance'>[]): number {
  let earned = 0;
  let max = 0;
  for (const r of judged) {
    earned += POINTS[r.verdict] * WEIGHT[r.importance];
    max += WEIGHT[r.importance];
  }
  return max === 0 ? 0 : Math.round((earned / max) * 100);
}

/** What the AI says about the job post itself. */
export interface JobFacts {
  /** Most years of experience a must-have asks for; null if none. */
  requiredYears: number | null;
  /** The post rules out visa sponsorship or needs US citizenship / a green card. */
  noSponsorship: boolean;
}

export interface FinalScore extends JobFacts {
  /** The % shown: the requirement score, halved when the job asks for too many years. */
  score: number;
  /** The requirement score before any penalty. */
  baseScore: number;
  yearsPenalty: boolean;
}

/** Requirement score, then the years penalty; the no-sponsorship label is passed through. */
export function finalScore(judged: Pick<JudgedRequirement, 'verdict' | 'importance'>[], facts: JobFacts): FinalScore {
  const baseScore = calculateScore(judged);
  const yearsPenalty = facts.requiredYears !== null && facts.requiredYears > SCORING_CONFIG.maxYearsBeforePenalty;
  return {
    score: yearsPenalty ? Math.round(baseScore * SCORING_CONFIG.yearsPenaltyFactor) : baseScore,
    baseScore,
    requiredYears: facts.requiredYears,
    yearsPenalty,
    noSponsorship: facts.noSponsorship,
  };
}

/** Green at 70% and above, amber at 45–69%, red below 45%. */
export function scoreBand(score: number): 'green' | 'amber' | 'red' {
  return score >= 70 ? 'green' : score >= 45 ? 'amber' : 'red';
}
