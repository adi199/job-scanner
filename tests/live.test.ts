// Live check against the real Vercel AI Gateway. Needs AI_GATEWAY_API_KEY (env var or .env.local). Skipped unless LIVE=1:
//   $env:LIVE=1; npx vitest run tests/live.test.ts
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AI_CONFIG } from '../config';
if (process.env.MODEL) AI_CONFIG.model = process.env.MODEL;
import { createGatewayAI } from '../lib/ai/client';
const ai = createGatewayAI(process.env.AI_GATEWAY_API_KEY ?? '');
import { buildProfile, scoreJob } from '../lib/match';

const RESUME = `Jane Doe — Frontend Engineer — jane@example.com
SKILLS
React.js, TypeScript, JavaScript, Redux, Vue, HTML, CSS, Jest, Cypress, Node.js, AWS Lambda, Figma
EXPERIENCE
Senior Frontend Engineer, Acme Corp — Jan 2021 to Present
• Led migration of the customer dashboard from Vue to React and TypeScript, cutting load time by 40%.
• Built a shared component library used by 12 product teams.
• Set up Cypress end-to-end tests and GitHub Actions CI.
Frontend Engineer, Beta Inc — Jun 2018 to Dec 2020
• Built single-page apps in Vue and Redux for 200k monthly users.
• Wrote Node.js REST APIs deployed on AWS Lambda.
EDUCATION
BSc Computer Science, State University, 2018`;

const JOB = `About the job
We're hiring a Senior Frontend Engineer to build our analytics product.
What you'll do
• Build fast, accessible user interfaces in React and TypeScript
• Work with designers in Figma and with backend engineers on GraphQL APIs
• Own frontend testing and CI
Requirements
• 5+ years of professional frontend experience
• Expert in React and TypeScript
• Experience with GraphQL
• Strong testing practices (Jest, Cypress or Playwright)
• Bachelor's degree in Computer Science or related field
Nice to have
• Next.js
• AWS experience
• Experience with data visualisation (D3)
Benefits
• Health insurance, 401k, unlimited PTO. We're a team of passionate people who love to collaborate!`;

describe.skipIf(!process.env.LIVE || !process.env.AI_GATEWAY_API_KEY)(`live AI Gateway (${AI_CONFIG.model}, ${AI_CONFIG.scanMode})`, () => {
  it('builds a profile, scores a job, and gives the same result twice', { timeout: 600_000 }, async () => {
    let t = Date.now();
    const profile = await buildProfile(ai, RESUME);
    console.log(`profile ${((Date.now() - t) / 1000).toFixed(1)}s`, JSON.stringify(profile));

    const run = async () => {
      const t0 = Date.now();
      const r = await scoreJob(ai, { resumeText: RESUME, profile, jobTitle: 'Senior Frontend Engineer', jobText: JOB });
      return { ...r, secs: (Date.now() - t0) / 1000 };
    };
    const a = await run();
    console.log(`scan 1: ${a.score}% in ${a.secs.toFixed(1)}s`);
    console.table(a.requirements.map((r) => ({ req: r.text, imp: r.importance, verdict: r.verdict, downgraded: r.downgraded, quote: r.quote.slice(0, 50) })));
    const b = await run();
    console.log(`scan 2: ${b.score}% in ${b.secs.toFixed(1)}s`);

    expect(a.requirements.length).toBeGreaterThan(3);
    expect(b.score).toBe(a.score);
    expect(b.requirements).toEqual(a.requirements);
  });
});
