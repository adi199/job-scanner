// Model benchmark against the real Vercel AI Gateway. Needs AI_GATEWAY_API_KEY (env var or .env.local).
// Skipped unless BENCH=1:
//   $env:BENCH=1; $env:MODELS="nvidia/nemotron-3.5-lightning-free"; npx vitest run tests/bench.test.ts --silent=false
// @vitest-environment node
import { describe, it } from 'vitest';
import { AI_CONFIG } from '../config';
import { aiStats, createGatewayAI } from '../lib/ai/client';
const gatewayAI = createGatewayAI(process.env.AI_GATEWAY_API_KEY ?? '');
if (process.env.JUDGE_BATCH) AI_CONFIG.judgeBatchSize = Number(process.env.JUDGE_BATCH);
import { buildProfile, judgeRequirements, matchJob as matchTwoCalls, matchJobOneCall, type GenerateObject } from '../lib/match';
if (process.env.MODE) AI_CONFIG.scanMode = process.env.MODE as typeof AI_CONFIG.scanMode;
const matchJob = AI_CONFIG.scanMode === 'one-call' ? matchJobOneCall : matchTwoCalls;
import { calculateScore, type Importance, type Verdict } from '../lib/scoring';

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

type Label = [text: string, importance: Importance, ...ok: Verdict[]]; // first verdict = expected; others also acceptable

const CASES: { name: string; title: string; job: string; labels: Label[] }[] = [
  {
    name: 'frontend (strong)',
    title: 'Senior Frontend Engineer',
    job: `About the job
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
• Health insurance, 401k, unlimited PTO. We're a team of passionate people who love to collaborate!`,
    labels: [
      ['5+ years of professional frontend experience', 'must', 'met'],
      ['React', 'must', 'met'],
      ['TypeScript', 'must', 'met'],
      ['GraphQL', 'must', 'missing'],
      ['Testing with Jest, Cypress or Playwright', 'must', 'met'],
      ["Bachelor's degree in Computer Science", 'must', 'met'],
      ['Next.js', 'nice', 'missing', 'partial'],
      ['AWS', 'nice', 'met', 'partial'],
      ['Data visualisation with D3', 'nice', 'missing'],
    ],
  },
  {
    name: 'data engineer (weak)',
    title: 'Data Engineer',
    job: `About the job
Join our data platform team to build reliable batch and streaming pipelines.
Responsibilities
• Design and maintain ETL pipelines in Python and Apache Spark
• Model data in Snowflake and BigQuery
• Orchestrate workflows with Airflow
Qualifications
• 3+ years building data pipelines in production
• Strong Python and SQL
• Hands-on experience with Apache Spark
• Data warehousing experience (Snowflake or BigQuery)
• Experience with AWS (S3, Glue, Lambda)
Preferred
• Airflow
• Node.js for internal tooling
• CI/CD experience
We offer a competitive salary, remote-first culture and a learning budget.`,
    labels: [
      ['3+ years building data pipelines', 'must', 'missing', 'partial'],
      ['Python', 'must', 'missing'],
      ['SQL', 'must', 'missing'],
      ['Apache Spark', 'must', 'missing'],
      ['Data warehousing with Snowflake or BigQuery', 'must', 'missing'],
      ['AWS (S3, Glue, Lambda)', 'must', 'partial', 'met'],
      ['Airflow', 'nice', 'missing'],
      ['Node.js', 'nice', 'met'],
      ['CI/CD', 'nice', 'met', 'partial'],
    ],
  },
  {
    name: 'full-stack (medium)',
    title: 'Full-Stack Developer',
    job: `About the job
We're a small SaaS company looking for a Full-Stack Developer.
You will
• Build features end to end in Vue.js and Node.js
• Design REST APIs backed by PostgreSQL
• Ship with Docker and Kubernetes
Must have
• 3+ years of JavaScript development
• Vue.js
• Node.js and REST API design
• PostgreSQL
• Docker
• Kubernetes
Nice to have
• Angular
• Redux or Vuex
• Figma
Great team, flexible hours, and free lunches on Fridays.`,
    labels: [
      ['3+ years of JavaScript development', 'must', 'met'],
      ['Vue.js', 'must', 'met'],
      ['Node.js and REST API design', 'must', 'met'],
      ['PostgreSQL', 'must', 'missing'],
      ['Docker', 'must', 'missing'],
      ['Kubernetes', 'must', 'missing'],
      ['Angular', 'nice', 'partial', 'missing'],
      ['Redux or Vuex', 'nice', 'met'],
      ['Figma', 'nice', 'met'],
    ],
  },
];

const models = (process.env.MODELS ?? AI_CONFIG.model).split(',').map((s) => s.trim());

/** Wraps the AI call to time each kind of call. */
function timed() {
  const times: Record<string, number[]> = {};
  const tokens: Record<string, (typeof aiStats)[number][]> = {};
  const ai: GenerateObject = async (args) => {
    const kind = args.system.startsWith('You compare') ? 'combined' : args.system.startsWith('You list') ? 'requirements' : args.system.startsWith('You judge') ? 'judge' : 'profile';
    const t = performance.now();
    try {
      return await gatewayAI(args);
    } finally {
      (times[kind] ??= []).push((performance.now() - t) / 1000);
      (tokens[kind] ??= []).push(aiStats[aiStats.length - 1]!);
    }
  };
  return { ai, times, tokens };
}

describe.skipIf(!process.env.BENCH || !process.env.AI_GATEWAY_API_KEY)('model benchmark', () => {
  it('compares models', { timeout: 3_600_000 }, async () => {
    const rows: Record<string, unknown>[] = [];
    for (const model of models) {
      AI_CONFIG.model = model;
      const { ai, times, tokens } = timed();
      const failures: string[] = [];
      try {
        const profile = await buildProfile(ai, RESUME); // also warms up the connection (excluded from scan times)
        delete times.profile;
        delete tokens.profile;

        let correct = 0, total = 0, scoreErr = 0, scanSecs = 0, reqCount = 0;
        for (const c of CASES) {
          // Full scan: the model lists requirements itself.
          const t = performance.now();
          const scan = await matchJob(ai, { resumeText: RESUME, profile, jobTitle: c.title, jobText: c.job });
          scanSecs += (performance.now() - t) / 1000;
          reqCount += scan.requirements.length;
          const labelled = calculateScore(c.labels.map(([, importance, v]) => ({ importance, verdict: v! })));
          scoreErr += Math.abs(scan.score - labelled);
          // Judging accuracy on the fixed, labelled requirement list.
          const judged = await judgeRequirements(ai, RESUME, profile, c.labels.map(([text, importance]) => ({ text, importance })));
          judged.forEach((j, i) => {
            const ok = c.labels[i]!.slice(2) as Verdict[];
            total++;
            if (ok.includes(j.verdict)) correct++;
            else failures.push(`${c.name}: "${j.text}" → ${j.verdict}${j.downgraded ? ' (bad quote)' : ''}, want ${ok.join('/')}`);
          });
          console.log(`${model} · ${c.name}: scan ${scan.score}% (labels ${labelled}%), ${scan.requirements.length} reqs`);
        }
        const avg = (xs: number[] = []) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
        rows.push({
          model,
          'scan s (avg)': +(scanSecs / CASES.length).toFixed(1),
          'requirements call s': +avg(times.requirements).toFixed(1),
          'judge call s': +avg(times.judge).toFixed(1),
          'verdicts right': `${correct}/${total}`,
          'score error (avg pts)': +(scoreErr / CASES.length).toFixed(1),
          'reqs found (avg)': +(reqCount / CASES.length).toFixed(1),
        });
      } catch (e) {
        rows.push({ model, error: String((e as Error).message).slice(0, 80) });
      }
      for (const [kind, st] of Object.entries(tokens)) {
        const sum = (k: keyof (typeof st)[number]) => st.reduce((a, x) => a + x[k], 0);
        console.log(`${model} ${kind} x${st.length}: input ${Math.round(sum('inputTokens') / st.length)} tok, output ${Math.round(sum('outputTokens') / st.length)} tok, ${(sum('secs') / st.length).toFixed(2)}s per call`);
      }
      if (failures.length) console.log(`${model} wrong verdicts:\n  ${failures.join('\n  ')}`);
    }
    console.table(rows);
  });
});
