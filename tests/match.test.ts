import { describe, expect, it, onTestFinished } from 'vitest';
import type { z } from 'zod';
import { AI_CONFIG } from '../config';
import { combinedSchema, judgementsSchema, requirementsSchema, resumeProfileSchema } from '../lib/ai/schemas';
import { matchJob, matchJobOneCall, type GenerateObject } from '../lib/match';

const resumeText = 'Jane Doe. Senior Frontend Engineer at Acme, 2019–2026. React.js, TypeScript, Vue, AWS Lambda. BSc Computer Science.';
const profile = resumeProfileSchema.parse({
  skills: ['React.js'], tools: ['TypeScript', 'AWS'], totalYearsExperience: 7,
  roles: [{ title: 'Senior Frontend Engineer', company: 'Acme', years: 7 }],
  education: [{ degree: 'BSc', field: 'Computer Science', institution: '' }], certifications: [],
});

/** Fake AI: answers by schema, records calls. */
function fakeAI(answers: { requirements: unknown; judge: (prompt: string) => unknown }) {
  const calls: string[] = [];
  const ai: GenerateObject = async ({ schema, prompt }) => {
    const s = schema as z.ZodType;
    if (s === requirementsSchema) return calls.push("requirements"), schema.parse(answers.requirements);
    if (s === judgementsSchema) return calls.push("judge"), schema.parse(answers.judge(prompt));
    throw new Error('unexpected schema');
  };
  return { ai, calls };
}

describe('matchJob', () => {
  it('judges, checks the proof and scores; invented quotes count as missing', async () => {
    const { ai, calls } = fakeAI({
      requirements: {
        requirements: [
          { text: 'React', importance: 'must' },
          { text: 'react', importance: 'must' }, // duplicate → dropped
          { text: 'TypeScript', importance: 'must' },
          { text: 'GraphQL', importance: 'nice' },
          { text: 'Kubernetes', importance: 'nice' },
        ],
        requiredYears: '7',
        noSponsorship: 'yes',
      },
      judge: () => ({
        judgements: [
          { id: 1, verdict: 'met', quote: 'React.js' },
          { id: 2, verdict: 'met', quote: 'TypeScript' },
          { id: 3, verdict: 'partial', quote: 'GraphQL APIs' }, // not in resume → missing
          // id 4 unanswered → missing
        ],
      }),
    });
    const result = await matchJob(ai, { resumeText, profile, jobTitle: 'Frontend Engineer', jobText: '...' });
    expect(calls).toEqual(['requirements', 'judge']);
    expect(result.requirements.map((r) => r.verdict)).toEqual(['met', 'met', 'missing', 'missing']);
    expect(result.requirements[2]!.downgraded).toBe(true);
    expect(result.baseScore).toBe(67); // 4 of 6
    expect(result).toMatchObject({ requiredYears: 7, yearsPenalty: true, score: 34, noSponsorship: true }); // halved
  });

  it('judges in batches of 8 and maps answers back by number', async () => {
    const saved = AI_CONFIG.judgeBatchSize;
    AI_CONFIG.judgeBatchSize = 8;
    onTestFinished(() => void (AI_CONFIG.judgeBatchSize = saved));
    const reqs = Array.from({ length: 19 }, (_, i) => ({ text: `Skill ${i + 1}`, importance: 'nice' }));
    const { ai, calls } = fakeAI({
      requirements: { requirements: reqs },
      // Every batch says only its 2nd requirement is met (quoting "Vue").
      judge: () => ({ judgements: [{ id: 2, verdict: 'met', quote: 'Vue' }] }),
    });
    const result = await matchJob(ai, { resumeText, profile, jobTitle: '', jobText: '' });
    expect(calls).toEqual(['requirements', 'judge', 'judge', 'judge']);
    const met = result.requirements.flatMap((r, i) => (r.verdict === 'met' ? [i + 1] : []));
    expect(met).toEqual([2, 10, 18]);
  });
});

describe('matchJobOneCall', () => {
  it('dedupes, checks the proof and scores a single combined answer', async () => {
    const ai: GenerateObject = async ({ schema }) => {
      if ((schema as z.ZodType) !== combinedSchema) throw new Error('unexpected schema');
      return schema.parse({
        requirements: [
          { text: 'React', importance: 'must', verdict: 'met', quote: 'React.js' },
          { text: 'React', importance: 'must', verdict: 'met', quote: 'React.js' }, // duplicate → dropped
          { text: 'GraphQL', importance: 'must', verdict: 'met', quote: 'GraphQL APIs' }, // invented → missing
          { text: 'AWS', importance: 'nice', verdict: 'partial', quote: 'AWS Lambda' },
        ],
      });
    };
    const r = await matchJobOneCall(ai, { resumeText, profile, jobTitle: '', jobText: '' });
    expect(r.requirements.map((x) => x.verdict)).toEqual(['met', 'missing', 'partial']);
    expect(r.score).toBe(50); // (2 + 0 + 0.5) / 5
    // Facts left out of the answer default to no penalty and no label.
    expect(r).toMatchObject({ requiredYears: null, yearsPenalty: false, noSponsorship: false });
  });
});
