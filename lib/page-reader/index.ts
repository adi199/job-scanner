import { PAGE_READER_CONFIG } from '../../config';
import { cleanText } from '../text/clean';
import type { FoundBy, RawJobPage } from './read-page';

export { parseJobUrl } from './url';
export { readJobPage } from './read-page';
export type { FoundBy, RawJobPage } from './read-page';

export interface JobPost {
  jobId: string;
  title: string;
  text: string;
  foundBy: FoundBy;
  jobIdConfirmed: boolean;
}

export type JobReadError = 'not-a-job-page' | 'job-text-not-found';

/** Cleans and validates what the in-page reader returned. */
export function finishJobPost(jobId: string, raw: RawJobPage): JobPost | JobReadError {
  const text = cleanText(raw.text);
  if (!raw.foundBy || text.length < PAGE_READER_CONFIG.minChars) return 'job-text-not-found';
  return { jobId, title: raw.title, text, foundBy: raw.foundBy, jobIdConfirmed: raw.jobIdConfirmed };
}
