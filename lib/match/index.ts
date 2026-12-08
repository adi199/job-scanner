// The scoring pipeline: AI reads and judges, plain code checks the proof and does the maths.
import type { z } from 'zod';
import { AI_CONFIG } from '../../config';
import {
  COMBINED_SYSTEM,
  combinedPrompt,
  JUDGE_SYSTEM,
  PROFILE_SYSTEM,
  REQUIREMENTS_SYSTEM,
  judgePrompt,
  profilePrompt,
  requirementsPrompt,
} from '../ai/prompts';
import { combinedSchema, judgementsSchema, requirementsSchema, resumeProfileSchema, type ResumeProfile } from '../ai/schemas';
import { checkProof, finalScore, normalizeForProof, type FinalScore, type JobFacts, type JudgedRequirement, type Requirement } from '../scoring';

/** One structured AI call. The real one goes to the Vercel AI Gateway; tests pass a fake. */
export type GenerateObject = <S extends z.ZodType>(args: { schema: S; system: string; prompt: string }) => Promise<z.infer<S>>;

export async function buildProfile(ai: GenerateObject, resumeText: string): Promise<ResumeProfile> {
  return ai({ schema: resumeProfileSchema, system: PROFILE_SYSTEM, prompt: profilePrompt(resumeText) });
}

export async function listRequirements(
  ai: GenerateObject,
  jobTitle: string,
  jobText: string,
): Promise<JobFacts & { requirements: Requirement[] }> {
  const { requirements, requiredYears, noSponsorship } = await ai({
    schema: requirementsSchema,
    system: REQUIREMENTS_SYSTEM(AI_CONFIG.maxRequirements),
    prompt: requirementsPrompt(jobTitle, jobText),
  });
  // Code-side safety: drop empties and exact duplicates, keep the safety limit.
  const seen = new Set<string>();
  const out: Requirement[] = [];
  for (const r of requirements) {
    const key = normalizeForProof(r.text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ text: r.text.trim(), importance: r.importance });
    if (out.length >= AI_CONFIG.maxRequirements) break;
  }
  return { requirements: out, requiredYears, noSponsorship };
}

export async function judgeRequirements(
  ai: GenerateObject,
  resumeText: string,
  profile: ResumeProfile,
  requirements: Requirement[],
): Promise<JudgedRequirement[]> {
  const judged: JudgedRequirement[] = [];
  for (let i = 0; i < requirements.length; i += AI_CONFIG.judgeBatchSize) {
    const batch = requirements.slice(i, i + AI_CONFIG.judgeBatchSize);
    const { judgements } = await ai({
      schema: judgementsSchema,
      system: JUDGE_SYSTEM,
      prompt: judgePrompt(resumeText, profile, batch),
    });
    batch.forEach((req, k) => {
      // Requirements are numbered from 1 in the prompt; an unanswered one counts as missing.
      const j = judgements.find((x) => x.id === k + 1) ?? { verdict: 'missing' as const, quote: '' };
      judged.push(checkProof(req, { verdict: j.verdict, quote: j.quote }, resumeText));
    });
  }
  return judged;
}

export interface MatchResult extends FinalScore {
  requirements: JudgedRequirement[];
}

export async function matchJob(
  ai: GenerateObject,
  input: { resumeText: string; profile: ResumeProfile; jobTitle: string; jobText: string },
  onProgress?: (step: 'requirements' | 'judging') => void,
): Promise<MatchResult> {
  onProgress?.('requirements');
  const { requirements, ...facts } = await listRequirements(ai, input.jobTitle, input.jobText);
  onProgress?.('judging');
  const judged = await judgeRequirements(ai, input.resumeText, input.profile, requirements);
  return { ...finalScore(judged, facts), requirements: judged };
}

/** One-call mode: the AI lists and judges the requirements in a single answer. */
export async function matchJobOneCall(
  ai: GenerateObject,
  input: { resumeText: string; profile: ResumeProfile; jobTitle: string; jobText: string },
): Promise<MatchResult> {
  const { requirements, requiredYears, noSponsorship } = await ai({
    schema: combinedSchema,
    system: COMBINED_SYSTEM(AI_CONFIG.maxRequirements),
    prompt: combinedPrompt(input.resumeText, input.profile, input.jobTitle, input.jobText),
  });
  const seen = new Set<string>();
  const judged: JudgedRequirement[] = [];
  for (const r of requirements) {
    const key = normalizeForProof(r.text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    judged.push(checkProof({ text: r.text.trim(), importance: r.importance }, { verdict: r.verdict, quote: r.quote }, input.resumeText));
    if (judged.length >= AI_CONFIG.maxRequirements) break;
  }
  return { ...finalScore(judged, { requiredYears, noSponsorship }), requirements: judged };
}

/** Scores a job with the pipeline chosen in AI_CONFIG.scanMode. */
export function scoreJob(ai: GenerateObject, input: Parameters<typeof matchJob>[1]): Promise<MatchResult> {
  return AI_CONFIG.scanMode === 'one-call' ? matchJobOneCall(ai, input) : matchJob(ai, input);
}
