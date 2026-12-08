// Fixed answer shapes. Sent to the model as a JSON schema and spelled out in the instructions,
// then checked here. Forgiving where it is harmless: extra fields are dropped, enum values are
// matched case-insensitively, and missing lists or unknown numbers become empty / null.
import { z } from 'zod';

/** An enum that also accepts " Must ", "MET", etc. */
const looseEnum = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v), z.enum(values));

/** A number that also accepts "8" or "8 years"; anything else becomes null. */
const looseNumber = z.preprocess((v) => {
  if (typeof v === 'number') return v;
  const n = typeof v === 'string' ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : null;
}, z.number().nullable());

const list = <T extends z.ZodType>(item: T) => z.array(item).default([]);

/** A boolean that also accepts "true" / "yes"; anything else becomes false. */
const looseBoolean = z.preprocess(
  (v) => (typeof v === 'string' ? ['true', 'yes'].includes(v.trim().toLowerCase()) : v),
  z.boolean(),
);

/** Facts about the job post itself, asked for alongside the requirements. */
const jobFacts = {
  requiredYears: looseNumber
    .default(null)
    .describe('Most years of experience any must-have requirement asks for (e.g. 7 for "7+ years"); null if none'),
  noSponsorship: looseBoolean
    .default(false)
    .describe('true if the post says it will not sponsor visas, or requires US citizenship, a green card or permanent residency'),
};

export const resumeProfileSchema = z.object({
  skills: list(z.string()).describe('Technical and domain skills, as written in the resume'),
  tools: list(z.string()).describe('Tools, frameworks, platforms, languages'),
  totalYearsExperience: looseNumber.default(null).describe('Total years of professional experience, or null if unclear'),
  roles: list(
    z.object({
      title: z.string(),
      company: z.string().default(''),
      years: looseNumber.default(null).describe('Years in this role, or null if unclear'),
    }),
  ),
  education: list(
    z.object({ degree: z.string(), field: z.string().default(''), institution: z.string().default('') }),
  ),
  certifications: list(z.string()),
});
export type ResumeProfile = z.infer<typeof resumeProfileSchema>;

export const requirementsSchema = z.object({
  requirements: z.array(
    z.object({
      text: z.string().describe('One concrete requirement, short (e.g. "5+ years of React", "AWS")'),
      importance: looseEnum(['must', 'nice']).describe('must = required; nice = preferred / bonus / plus'),
    }),
  ),
  ...jobFacts,
});

export const judgementsSchema = z.object({
  judgements: z.array(
    z.object({
      id: z.coerce.number().int().describe('The requirement number'),
      verdict: looseEnum(['met', 'partial', 'missing']),
      quote: z.string().default('').describe('Exact words copied from the resume that prove it; empty string when missing'),
    }),
  ),
});

/** One-call mode: list the requirements and judge them in the same answer. */
export const combinedSchema = z.object({
  requirements: z.array(
    z.object({
      text: z.string().describe('One concrete requirement, 1–5 words'),
      importance: looseEnum(['must', 'nice']),
      verdict: looseEnum(['met', 'partial', 'missing']),
      quote: z.string().default('').describe('Exact words copied from the resume that prove it; empty string when missing'),
    }),
  ),
  ...jobFacts,
});
