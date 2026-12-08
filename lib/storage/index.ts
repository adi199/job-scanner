// Chrome local extension storage only (never synced storage). The original file is never stored.
import type { ResumeProfile } from '../ai/schemas';

export interface StoredResume {
  fileName: string;
  /** Cleaned text: the proof check needs it. */
  text: string;
  /** SHA-256 of `text`. */
  fingerprint: string;
  savedAt: number;
  /** Built by the AI once; missing until an API key is set and the AI has been reachable. */
  profile?: { version: string; data: ResumeProfile };
}

export interface RememberedScore {
  score: number;
  title: string;
  at: number;
  /** Score before the years penalty, and the years asked for. */
  baseScore?: number;
  requiredYears?: number | null;
  yearsPenalty?: boolean;
  noSponsorship?: boolean;
}

const RESUME_KEY = 'resume';
const SCORES_KEY = 'scores';
const MAX_SCORES = 300;

export async function getResume(): Promise<StoredResume | null> {
  const got = await browser.storage.local.get(RESUME_KEY);
  return (got[RESUME_KEY] as StoredResume | undefined) ?? null;
}

export async function saveResume(resume: StoredResume): Promise<void> {
  await browser.storage.local.set({ [RESUME_KEY]: resume });
}

/** Same resume + same job text + same model build and rules = same key. */
/** Same resume + same LinkedIn job ID + same model and rules = same key, so a job is scored only once. */
export const scoreKey = (resumeFingerprint: string, jobId: string, aiVersion: string) =>
  `${resumeFingerprint.slice(0, 16)}|job:${jobId}|${aiVersion}`;

export async function getRememberedScore(key: string): Promise<RememberedScore | null> {
  const got = await browser.storage.local.get(SCORES_KEY);
  return (got[SCORES_KEY] as Record<string, RememberedScore> | undefined)?.[key] ?? null;
}

export async function rememberScore(key: string, value: RememberedScore): Promise<void> {
  const got = await browser.storage.local.get(SCORES_KEY);
  const all = { ...((got[SCORES_KEY] as Record<string, RememberedScore> | undefined) ?? {}), [key]: value };
  const keys = Object.keys(all);
  if (keys.length > MAX_SCORES) {
    keys.sort((a, b) => all[a]!.at - all[b]!.at);
    for (const k of keys.slice(0, keys.length - MAX_SCORES)) delete all[k];
  }
  await browser.storage.local.set({ [SCORES_KEY]: all });
}

// AI Gateway API key: entered by the user in the popup's settings, kept only in local extension storage.
const API_KEY = 'apiKey';

export async function getApiKey(): Promise<string | null> {
  const got = await browser.storage.local.get(API_KEY);
  return (got[API_KEY] as string | undefined) || null;
}

export async function setApiKey(key: string | null): Promise<void> {
  if (key) await browser.storage.local.set({ [API_KEY]: key });
  else await browser.storage.local.remove(API_KEY);
}
