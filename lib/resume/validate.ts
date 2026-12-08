import { RESUME_CONFIG } from '../../config';
import { cleanText } from '../text/clean';

export type ResumeKind = 'pdf' | 'docx';
export type ResumeError = 'cant-read-file';

/** Accepts only .pdf / .docx up to the size limit; checked before reading the file. */
export function resumeKind(file: { name: string; size: number }): ResumeKind | null {
  if (file.size === 0 || file.size > RESUME_CONFIG.maxBytes) return null;
  const ext = file.name.toLowerCase().split('.').pop();
  return ext === 'pdf' || ext === 'docx' ? ext : null;
}

/** Cleans extracted text; too little text means a scanned image or an empty file. */
export function finishResumeText(raw: string): string | ResumeError {
  const text = cleanText(raw);
  return text.length >= RESUME_CONFIG.minChars ? text : 'cant-read-file';
}

/** SHA-256 of the cleaned text: ties the profile and remembered scores to this exact resume. */
export async function fingerprint(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
