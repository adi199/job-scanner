// Shared clean-up rules for job text (and, later, resume text).

const HIDDEN_CHARS = /[​-‍⁠﻿­]/g;
const NBSP = /[   ]/g;

/** Lines that are button labels or LinkedIn chrome, not job content. */
const NOISE_LINES = [
  /^(…|\.\.\.)\s*(see\s+)?more$/i,
  /^see more$/i,
  /^show more$/i,
  /^show less$/i,
  /^about the job$/i,
];

export function cleanText(raw: string): string {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .replace(HIDDEN_CHARS, '')
    .replace(NBSP, ' ')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => !NOISE_LINES.some((re) => re.test(line)));

  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
