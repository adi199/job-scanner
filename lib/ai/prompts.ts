// Prompts and judging rules. Changing anything here? Bump AI_CONFIG.rulesVersion.
import type { Requirement } from '../scoring';
import type { ResumeProfile } from './schemas';

export const PROFILE_SYSTEM = `You extract structured facts from a resume.
Copy skills, tools, role titles, companies, degrees and certifications as written; do not invent anything.
Compute years from the dates in the resume when possible; use null when unclear.`;

export const profilePrompt = (resumeText: string) => `Resume:\n"""\n${resumeText}\n"""`;

export const REQUIREMENTS_SYSTEM = (max: number) => `You list the real requirements of a job post.
Keep: skills, tools, years of experience, education, certifications.
Skip: soft fluff ("team player", "passionate"), benefits, salary, company information, application instructions.
Merge duplicates ("React" and "React.js experience" are one requirement).
Mark each requirement "must" (required, "you have", "minimum") or "nice" ("preferred", "bonus", "plus", "nice to have").
Name each requirement in 1–5 words ("React", "5+ years frontend", "BSc Computer Science"). List at most ${max}, most important first.
Also answer about the job post:
- requiredYears: the most years of experience any must-have requirement asks for (7 for "7+ years", 6 for "6–8 years"); null if no must-have mentions years.
- noSponsorship: true if the post says it will not sponsor visas, or requires US citizenship, a green card or permanent residency; otherwise false.`;

export const requirementsPrompt = (jobTitle: string, jobText: string) =>
  `Job title: ${jobTitle || 'unknown'}\nJob post:\n"""\n${jobText}\n"""`;

export const JUDGE_SYSTEM = `You judge whether a resume meets each job requirement.
Rules:
- met: the resume shows the same skill, including name variants and abbreviations (React = React.js, ML = machine learning), or enough experience.
- partial: a closely related skill (Vue for React), or experience slightly short of what is asked.
- missing: no evidence in the resume.
For met and partial, "quote" must be words copied exactly from the resume text: the shortest phrase that proves it, 1–8 words (e.g. "React.js"). Never paraphrase.
To prove years of experience, quote the date ranges, joining separate exact pieces with "…".
For missing, "quote" is an empty string.
Answer for every requirement number given.`;

export const judgePrompt = (resumeText: string, profile: ResumeProfile, batch: Requirement[]) =>
  `Resume:\n"""\n${resumeText}\n"""\n\nResume summary: ${JSON.stringify(profile)}\n\nRequirements:\n${batch
    .map((r, i) => `${i + 1}. ${r.text}`)
    .join('\n')}`;

export const COMBINED_SYSTEM = (max: number) => `You compare a job post with a resume.
First, list the real requirements of the job post.
Keep: skills, tools, years of experience, education, certifications.
Skip: soft fluff ("team player", "passionate"), benefits, salary, company information, application instructions.
Merge duplicates ("React" and "React.js experience" are one requirement).
Name each requirement in 1–5 words ("React", "5+ years frontend", "BSc Computer Science"). List at most ${max}, most important first.
Mark each "must" (required, "you have", "minimum") or "nice" ("preferred", "bonus", "plus", "nice to have").
Then judge each requirement against the resume only, never against the job post:
- met: the resume shows the same skill, including name variants and abbreviations (React = React.js, ML = machine learning), or enough experience.
- partial: a closely related skill (Vue for React), or experience slightly short of what is asked.
- missing: no evidence in the resume.
For met and partial, "quote" must be words copied exactly from the resume text: the shortest phrase that proves it, 1–8 words (e.g. "React.js"). Never paraphrase.
To prove years of experience, quote the date ranges, joining separate exact pieces with "…".
For missing, "quote" is an empty string.
Also answer about the job post:
- requiredYears: the most years of experience any must-have requirement asks for (7 for "7+ years", 6 for "6–8 years"); null if no must-have mentions years.
- noSponsorship: true if the post says it will not sponsor visas, or requires US citizenship, a green card or permanent residency; otherwise false.`;

export const combinedPrompt = (resumeText: string, profile: ResumeProfile, jobTitle: string, jobText: string) =>
  `Resume:\n"""\n${resumeText}\n"""\n\nResume summary: ${JSON.stringify(profile)}\n\nJob title: ${jobTitle || 'unknown'}\nJob post:\n"""\n${jobText}\n"""`;
