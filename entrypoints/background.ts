import { AI_CONFIG, PAGE_READER_CONFIG, aiVersion } from '../config';
import { AICallError, checkApiKey, createGatewayAI } from '../lib/ai/client';
import { buildProfile, scoreJob, type GenerateObject } from '../lib/match';
import type { PopupState, Request, SaveKeyResponse, ScanResponse, UploadResponse } from '../lib/messages';
import { finishJobPost, parseJobUrl, readJobPage, type RawJobPage } from '../lib/page-reader';
import { fingerprint, finishResumeText } from '../lib/resume/validate';
import {
  getApiKey,
  getRememberedScore,
  getResume,
  rememberScore,
  saveResume,
  scoreKey,
  setApiKey,
  type StoredResume,
} from '../lib/storage';

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((msg: Request, _sender, sendResponse) => {
    const handler = handlers[msg?.type];
    if (!handler) return false;
    handler(msg as never)
      .catch((e: any) => {
        if (e instanceof AICallError) return { ok: false, error: e.code, detail: e.message };
        console.error(e);
        return { ok: false, error: 'unexpected', detail: String(e?.message ?? e) };
      })
      .then(sendResponse);
    return true; // keep the channel open for the async answer
  });
});

const handlers: { [K in Request['type']]: (msg: Extract<Request, { type: K }>) => Promise<unknown> } = {
  getState,
  uploadResume,
  saveApiKey,
  scan,
};

async function getState(): Promise<PopupState> {
  const [resume, apiKey] = await Promise.all([getResume(), getApiKey()]);
  return { resume: resume ? { fileName: resume.fileName } : null, hasApiKey: !!apiKey, model: AI_CONFIG.model };
}

async function saveApiKey(msg: { apiKey: string | null }): Promise<SaveKeyResponse> {
  const key = msg.apiKey?.trim() || null;
  if (key) {
    const check = await checkApiKey(key);
    if (!check.ok) return check;
  }
  await setApiKey(key);
  return { ok: true };
}

async function uploadResume(msg: { fileName: string; text: string }): Promise<UploadResponse> {
  const text = finishResumeText(msg.text);
  if (text === 'cant-read-file') return { ok: false, error: text };
  const fp = await fingerprint(text);
  const old = await getResume();
  // Same file uploaded again → same fingerprint, so the saved profile is reused.
  const profile = old?.fingerprint === fp ? old.profile : undefined;
  const resume: StoredResume = { fileName: msg.fileName, text, fingerprint: fp, savedAt: Date.now(), profile };
  await saveResume(resume);

  // Build the AI profile now if a key is set; otherwise (or on failure) it is built on the first scan.
  const apiKey = await getApiKey();
  if (apiKey) {
    try {
      await ensureProfile(createGatewayAI(apiKey), resume);
    } catch (e) {
      console.warn('Profile build failed; will retry on first scan', e);
    }
  }
  return { ok: true, fileName: msg.fileName };
}

/** Builds (or rebuilds, when the model or rules changed) and saves the resume's AI profile. */
async function ensureProfile(ai: GenerateObject, resume: StoredResume) {
  const version = aiVersion();
  if (resume.profile?.version === version) return resume.profile.data;
  const data = await buildProfile(ai, resume.text);
  resume.profile = { version, data };
  await saveResume(resume);
  return data;
}

async function scan(): Promise<ScanResponse> {
  const resume = await getResume();
  if (!resume) return { ok: false, error: 'no-resume' };
  const apiKey = await getApiKey();
  if (!apiKey) return { ok: false, error: 'no-api-key' };

  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const jobId = parseJobUrl(tab?.url);
  if (!tab?.id || !jobId) return { ok: false, error: 'not-a-job-page' };

  // Already scored this job with this resume (and model/rules)? Return it without reading the page or calling the AI.
  const key = scoreKey(resume.fingerprint, jobId, aiVersion());
  const remembered = await getRememberedScore(key);
  if (remembered) {
    return {
      ok: true,
      score: remembered.score,
      title: remembered.title,
      cached: true,
      baseScore: remembered.baseScore ?? remembered.score,
      requiredYears: remembered.requiredYears ?? null,
      yearsPenalty: remembered.yearsPenalty ?? false,
      noSponsorship: remembered.noSponsorship ?? false,
    };
  }

  // activeTab grants access to this tab only, and only because the popup was opened on it.
  const [injection] = await browser.scripting.executeScript({
    target: { tabId: tab.id },
    func: readJobPage,
    args: [PAGE_READER_CONFIG, jobId],
  });
  const raw = injection?.result as RawJobPage | undefined;
  if (!raw) return { ok: false, error: 'job-text-not-found' };
  const job = finishJobPost(jobId, raw);
  if (typeof job === 'string') return { ok: false, error: job };

  const ai = createGatewayAI(apiKey);
  const profile = await ensureProfile(ai, resume);
  const started = Date.now();
  const result = await scoreJob(ai, { resumeText: resume.text, profile, jobTitle: job.title, jobText: job.text });
  console.info(`Scored "${job.title}" ${result.score}% in ${((Date.now() - started) / 1000).toFixed(1)}s`);

  const { score, baseScore, requiredYears, yearsPenalty, noSponsorship } = result;
  await rememberScore(key, { score, title: job.title, at: Date.now(), baseScore, requiredYears, yearsPenalty, noSponsorship });
  return {
    ok: true,
    score,
    title: job.title,
    cached: false,
    baseScore,
    requiredYears,
    yearsPenalty,
    noSponsorship,
    requirements: result.requirements,
  };
}
