// One place for everything that may need tuning when LinkedIn (or anything else) changes.

export const PAGE_READER_CONFIG = {
  /** Heading that marks the description in signed-in layouts (matched case-insensitively). */
  descriptionHeading: 'About the job',
  /** Known description locations, tried in order when the heading is not found (signed-out layout). */
  knownSelectors: [
    '.show-more-less-html__markup',
    '.description__text',
    '#job-details',
    '.jobs-description__content',
    '.jobs-box__html-content',
  ],
  /** Boxes LinkedIn adds inside the description that are not part of the job post. */
  dropBoxesStartingWith: ['Benefits found in job post'],
  /** Below this many characters the description counts as not found. */
  minChars: 300,
  /** How long to keep retrying while the job panel loads. */
  retryForMs: 2000,
  retryEveryMs: 200,
};

export type PageReaderConfig = typeof PAGE_READER_CONFIG;

export const AI_CONFIG = {
  /** Vercel AI Gateway model id ("provider/model"). Part of the score cache key, so changing it re-scores. */
  model: 'nvidia/nemotron-3.5-lightning-free',
  /** Zero randomness and a fixed seed (where the provider supports it); remembered scores guarantee the same %. */
  temperature: 0,
  seed: 42,
  /** Thinking off (as the PRD asked): reasoning models otherwise spend many seconds thinking before answering. */
  reasoning: 'none' as const,
  /** Free-tier requests can be queued; give up after this long. */
  timeoutMs: 60_000,
  /**
   * one-call: the AI lists and judges the requirements in one answer.
   * two-call: list first, then judge; the PRD's original pipeline.
   */
  scanMode: 'one-call' as 'one-call' | 'two-call',
  /** Requirements judged per AI call in two-call mode (one call fits the 30-requirement limit). */
  judgeBatchSize: 30,
  /** Safety limit on requirements per job. */
  maxRequirements: 30,
  /** Bump when prompts or judging rules change: rebuilds profiles and clears remembered scores. */
  rulesVersion: 5,
};

export const SCORING_CONFIG = {
  /** A job whose must-haves ask for more than this many years of experience cuts the score. */
  maxYearsBeforePenalty: 5,
  /** The score is multiplied by this when the penalty applies (0.5 = halved). */
  yearsPenaltyFactor: 0.5,
};

/** Identifies the model + prompts/rules a profile or score was made with. */
export const aiVersion = () => `${AI_CONFIG.model}#r${AI_CONFIG.rulesVersion}`;

export const RESUME_CONFIG = {
  /** About 5 MB. */
  maxBytes: 5 * 1024 * 1024,
  /** Below this many characters after cleaning, the file is treated as a scanned image. */
  minChars: 200,
};

/** Job-list paths that carry the selected job in `currentJobId`. */
export const JOB_LIST_PATHS = ['/jobs/search', '/jobs/search-results', '/jobs/collections'];
