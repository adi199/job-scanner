import { describe, expect, it } from 'vitest';
import { withAnswerShape } from '../lib/ai/client';
import { combinedSchema, resumeProfileSchema } from '../lib/ai/schemas';

describe('answer shapes', () => {
  it('accepts harmless variations: case, extra fields, missing lists, numbers as text', () => {
    const profile = resumeProfileSchema.parse({
      name: 'Someone', // extra field → dropped
      skills: ['React'],
      totalYearsExperience: '8 years',
      roles: [{ title: 'Engineer', years: '3' }],
    });
    expect(profile).toEqual({
      skills: ['React'],
      tools: [],
      totalYearsExperience: 8,
      roles: [{ title: 'Engineer', company: '', years: 3 }],
      education: [],
      certifications: [],
    });

    const combined = combinedSchema.parse({
      requirements: [{ text: 'React', importance: ' Must ', verdict: 'MET', quote: 'React.js', note: 'x' }],
    });
    expect(combined.requirements[0]).toEqual({ text: 'React', importance: 'must', verdict: 'met', quote: 'React.js' });
  });

  it('still rejects a wrong shape', () => {
    expect(combinedSchema.safeParse({ requirements: [{ text: 'React', importance: 'maybe', verdict: 'met' }] }).success).toBe(false);
    expect(combinedSchema.safeParse({ name: 'Someone', contact: {} }).success).toBe(false);
  });

  it('spells out the exact shape in the instructions', () => {
    const system = withAnswerShape('You compare a job post with a resume.', combinedSchema);
    expect(system).toContain('Reply with ONLY one JSON object');
    expect(system).toContain('"requirements"');
    expect(system).toContain('"importance"');
    expect(system).toMatch(/"enum":\["must","nice"\]/);
  });
});
