import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { PAGE_READER_CONFIG } from '../config';
import { finishJobPost, parseJobUrl, readJobPage } from '../lib/page-reader';
import { cleanText } from '../lib/text/clean';

const FAST = { ...PAGE_READER_CONFIG, retryForMs: 0 };
const para = (n: number) =>
  Array.from({ length: n }, (_, i) => `Requirement ${i + 1}: build and ship production React features with TypeScript.`).join(' ');

function load(html: string, url: string, title: string) {
  document.documentElement.innerHTML = html;
  document.title = title;
  history.replaceState(null, '', new URL(url).pathname + new URL(url).search);
}

describe('parseJobUrl', () => {
  it.each([
    ['https://www.linkedin.com/jobs/view/4012345678/', '4012345678'],
    ['https://www.linkedin.com/jobs/view/senior-engineer-at-acme-4012345678', '4012345678'],
    ['https://www.linkedin.com/jobs/search/?currentJobId=4012345678&keywords=react', '4012345678'],
    ['https://www.linkedin.com/jobs/search-results/?currentJobId=4012345678', '4012345678'],
    ['https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678', '4012345678'],
    ['https://uk.linkedin.com/jobs/view/4012345678', '4012345678'],
  ])('%s → %s', (url, id) => expect(parseJobUrl(url)).toBe(id));

  it.each([
    'https://www.linkedin.com/feed/',
    'https://www.linkedin.com/jobs/search/?keywords=react',
    'https://www.linkedin.com.evil.com/jobs/view/123',
    'https://indeed.com/jobs/view/123',
    'chrome://newtab',
    undefined,
  ])('%s → null', (url) => expect(parseJobUrl(url)).toBeNull());
});

describe('cleanText', () => {
  it('drops hidden characters, button labels and extra blank lines', () => {
    const raw = 'About the job\n\nWe​ build things.\n\n\n\n… more\nShow less\n•  React ';
    expect(cleanText(raw)).toBe('We build things.\n\n• React');
  });
});

describe('readJobPage', () => {
  beforeEach(() => (document.documentElement.innerHTML = ''));

  it('signed-in layout: finds the section under "About the job", keeps line breaks, drops benefits box', async () => {
    load(
      `<body><main>
        <div class="xq1"><a href="/jobs/view/111/">Frontend Engineer</a></div>
        <div class="zz9"><h2>About the job</h2>
          <div class="benefits"><h3>Benefits found in job post</h3><span>Medical insurance</span></div>
          <span><p>Join us!</p><p><strong>Compensation</strong></p><ul><li>${para(6)}</li><li>Next.js</li></ul></span>
          <button>… more</button>
        </div></main></body>`,
      'https://www.linkedin.com/jobs/search/?currentJobId=111',
      '(3) Frontend Engineer | Acme | LinkedIn',
    );
    const raw = await readJobPage(FAST, '111');
    expect(raw.foundBy).toBe('heading');
    expect(raw.title).toBe('Frontend Engineer');
    expect(raw.jobIdConfirmed).toBe(true);
    const job = finishJobPost('111', raw);
    if (typeof job === 'string') throw new Error(job);
    expect(job.text).toContain('Join us!\n\nCompensation');
    expect(job.text).not.toMatch(/us!Compensation/);
    expect(job.text).toContain('• Next.js');
    expect(job.text).not.toContain('Medical insurance');
    expect(job.text).not.toContain('… more');
    expect(job.text).not.toMatch(/^About the job/);
  });

  it('signed-out layout: uses the known location and reads clamped text', async () => {
    load(
      `<body><section class="description"><div class="show-more-less-html__markup show-more-less-html__markup--clamp">
        <p>${para(6)}</p></div><button>Show more</button></section></body>`,
      'https://www.linkedin.com/jobs/view/222',
      'Data Engineer | Beta Corp | LinkedIn',
    );
    const raw = await readJobPage(FAST, '222');
    expect(raw.foundBy).toBe('known-location');
    expect(raw.title).toBe('Data Engineer');
    expect(raw.jobIdConfirmed).toBe(true);
  });

  it('falls back to the largest text block', async () => {
    load(
      `<body><nav>Home Jobs Messaging</nav><div class="a"><div class="b"><p>${para(5)}</p><p>${para(2)}</p></div></div></body>`,
      'https://www.linkedin.com/jobs/view/333',
      'Backend Engineer | Gamma | LinkedIn',
    );
    const raw = await readJobPage(FAST, '333');
    expect(raw.foundBy).toBe('largest-block');
    expect(raw.text.length).toBeGreaterThan(300);
  });

  it('short text counts as not found', async () => {
    load('<body><h2>About the job</h2><p>Short.</p></body>', 'https://www.linkedin.com/jobs/view/444', 'X | LinkedIn');
    const raw = await readJobPage(FAST, '444');
    expect(finishJobPost('444', raw)).toBe('job-text-not-found');
  });
});

// Real saved LinkedIn pages: save a job page as "Webpage, HTML only" into tests/fixtures/<name>.html
// with a sidecar <name>.json: { "url": "...", "title": "...", "minChars": 1000 }.
const FIXTURES = join(import.meta.dirname, 'fixtures');
const saved = existsSync(FIXTURES) ? readdirSync(FIXTURES).filter((f) => f.endsWith('.html')) : [];
describe.skipIf(saved.length === 0)('saved LinkedIn pages', () => {
  it.each(saved)('%s', async (file) => {
    const meta = JSON.parse(readFileSync(join(FIXTURES, file.replace(/\.html$/, '.json')), 'utf8'));
    load(readFileSync(join(FIXTURES, file), 'utf8'), meta.url, meta.title);
    const jobId = parseJobUrl(meta.url)!;
    const job = finishJobPost(jobId, await readJobPage(FAST, jobId));
    if (typeof job === 'string') throw new Error(job);
    expect(job.text.length).toBeGreaterThanOrEqual(meta.minChars ?? 1000);
    expect(job.text).not.toMatch(/[a-z][.!?][A-Z][a-z]/); // words running together
  });
});

describe('injection safety', () => {
  it('readJobPage works when rebuilt from its source text (as executeScript does)', async () => {
    load(`<body><h2>About the job</h2><div><p>${para(6)}</p></div></body>`, 'https://www.linkedin.com/jobs/view/555', 'QA | LinkedIn');
    const rebuilt = new Function(`return (${readJobPage.toString()})`)() as typeof readJobPage;
    const raw = await rebuilt(FAST, '555');
    expect(raw.foundBy).toBe('heading');
  });
});
