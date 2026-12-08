import { describe, expect, it } from 'vitest';
import { calculateScore, checkProof, finalScore, normalizeForProof, scoreBand, type Importance, type Verdict } from '../lib/scoring';

const r = (verdict: Verdict, importance: Importance) => ({ verdict, importance });

describe('calculateScore', () => {
  it('PRD worked example as described: 5 must met, Next.js (must) partial, AWS (nice) met, 2 nice missing', () => {
    const judged = [
      ...Array.from({ length: 5 }, () => r('met', 'must')),
      r('partial', 'must'),
      r('met', 'nice'),
      r('missing', 'nice'),
      r('missing', 'nice'),
    ];
    // 5×2 + 0.5×2 + 1×1 = 12 of 15 = 80%. (The PRD says 13.5 of 15 = 90%; its example doesn't add up.)
    expect(calculateScore(judged)).toBe(80);
  });

  it('13.5 of 15 = 90%', () => {
    const judged = [
      ...Array.from({ length: 5 }, () => r('met', 'must')),
      r('partial', 'must'),
      r('met', 'nice'),
      r('met', 'nice'),
      r('partial', 'nice'),
    ];
    expect(calculateScore(judged)).toBe(90);
  });

  it('rounds to a whole % and handles no requirements', () => {
    expect(calculateScore([r('partial', 'nice'), r('met', 'must'), r('missing', 'must')])).toBe(50); // 2.5/5
    expect(calculateScore([r('met', 'nice'), r('missing', 'nice'), r('missing', 'nice')])).toBe(33);
    expect(calculateScore([])).toBe(0);
  });
});

describe('checkProof', () => {
  const resume = 'Senior Frontend Engineer at Acme Corp,\n2020–2026. Built a design   system with React.js and TypeScript.';
  const req = { text: 'React', importance: 'must' as const };

  it('accepts a quote that differs only in spacing, line breaks, case and dashes', () => {
    const out = checkProof(req, { verdict: 'met', quote: 'acme corp, 2020-2026. built a design system' }, resume);
    expect(out).toMatchObject({ verdict: 'met', downgraded: false });
  });

  it('downgrades an invented quote to missing', () => {
    const out = checkProof(req, { verdict: 'met', quote: '5 years of React experience' }, resume);
    expect(out).toMatchObject({ verdict: 'missing', downgraded: true });
  });

  it('accepts exact fragments joined by "…", rejects if any fragment is invented', () => {
    expect(checkProof(req, { verdict: 'met', quote: 'Acme Corp, 2020–2026 … React.js and TypeScript' }, resume).verdict).toBe('met');
    expect(checkProof(req, { verdict: 'met', quote: 'Acme Corp ... 8 years of React' }, resume).verdict).toBe('missing');
  });

  it('downgrades an empty quote; leaves missing alone', () => {
    expect(checkProof(req, { verdict: 'partial', quote: '' }, resume).verdict).toBe('missing');
    expect(checkProof(req, { verdict: 'missing', quote: '' }, resume)).toMatchObject({ verdict: 'missing', downgraded: false });
  });

  it('keeps C++ and C# distinct', () => {
    expect(normalizeForProof('C++')).not.toBe(normalizeForProof('C#'));
  });
});

describe('scoreBand', () => {
  it.each([[70, 'green'], [69, 'amber'], [45, 'amber'], [44, 'red']] as const)('%i → %s', (s, band) =>
    expect(scoreBand(s)).toBe(band),
  );
});

describe('checkProof pieces', () => {
  const resume = 'SKILLS\nJest, Cypress, Node.js\nSet up GitHub Actions CI.\nJan 2021 to Present\n• Led things\nJun 2018 to Dec 2020';
  const req = { text: 'Testing', importance: 'must' as const };
  it('accepts list items and date ranges quoted together from different places', () => {
    expect(checkProof(req, { verdict: 'met', quote: 'Jest, Cypress, GitHub Actions CI' }, resume).verdict).toBe('met');
    expect(checkProof(req, { verdict: 'met', quote: 'Jan 2021 to Present\nJun 2018 to Dec 2020' }, resume).verdict).toBe('met');
  });
  it('still rejects a list with an invented item', () => {
    expect(checkProof(req, { verdict: 'met', quote: 'Jest, Playwright' }, resume).verdict).toBe('missing');
  });
});

describe('finalScore', () => {
  const judged = [r('met', 'must'), r('missing', 'must')]; // 50%
  const facts = (requiredYears: number | null, noSponsorship = false) => ({ requiredYears, noSponsorship });

  it('halves the score when the job asks for more than 5 years', () => {
    expect(finalScore(judged, facts(6))).toMatchObject({ score: 25, baseScore: 50, requiredYears: 6, yearsPenalty: true });
  });

  it('leaves 5 years or fewer, and no years, alone', () => {
    expect(finalScore(judged, facts(5))).toMatchObject({ score: 50, yearsPenalty: false });
    expect(finalScore(judged, facts(null))).toMatchObject({ score: 50, yearsPenalty: false });
  });

  it('passes the no-sponsorship label through without touching the score', () => {
    expect(finalScore(judged, facts(null, true))).toMatchObject({ score: 50, noSponsorship: true });
  });
});
