import type { AIError } from './ai/client';
import type { JobReadError } from './page-reader';
import type { ResumeError } from './resume/validate';
import type { JudgedRequirement } from './scoring';

// Popup → worker requests.
export type Request =
  | { type: 'getState' }
  | { type: 'uploadResume'; fileName: string; text: string }
  | { type: 'saveApiKey'; apiKey: string | null }
  | { type: 'scan' };

export interface PopupState {
  resume: { fileName: string } | null;
  hasApiKey: boolean;
  model: string;
}

export type UploadResponse = { ok: true; fileName: string } | { ok: false; error: ResumeError };

export type SaveKeyResponse = { ok: true } | { ok: false; error: AIError; detail?: string };

export type ScanError = JobReadError | AIError | 'no-resume' | 'unexpected';

export type ScanResponse =
  | {
      ok: true;
      score: number;
      title: string;
      cached: boolean;
      /** Score before the years penalty. */
      baseScore: number;
      requiredYears: number | null;
      /** True when a must-have asks for more years than SCORING_CONFIG allows; the score was cut. */
      yearsPenalty: boolean;
      /** True when the post rules out visa sponsorship or needs US citizenship / a green card. */
      noSponsorship: boolean;
      /** For checking the judgement while tuning; not shown in the MVP popup. */
      requirements?: JudgedRequirement[];
    }
  | { ok: false; error: ScanError; detail?: string };

const send = <T>(req: Request): Promise<T> => browser.runtime.sendMessage(req);

export const getState = () => send<PopupState>({ type: 'getState' });
export const uploadResume = (fileName: string, text: string) =>
  send<UploadResponse>({ type: 'uploadResume', fileName, text });
export const saveApiKey = (apiKey: string | null) => send<SaveKeyResponse>({ type: 'saveApiKey', apiKey });
export const sendScan = () => send<ScanResponse>({ type: 'scan' });
