// @vitest-environment node
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { extractResumeText } from '../lib/resume/extract';
import { fingerprint, finishResumeText, resumeKind } from '../lib/resume/validate';

// Tests run in Node, not Chrome: use pdf.js's Node-compatible build, and feed mammoth's Node
// build a Buffer (its browser build, used in the extension, takes the ArrayBuffer directly).
vi.mock('pdfjs-dist', () => import('pdfjs-dist/legacy/build/pdf.mjs'));
vi.mock('mammoth', async () => {
  const real = ((await vi.importActual<any>('mammoth')).default ?? (await vi.importActual<any>('mammoth'))) as any;
  return {
    default: {
      extractRawText: (o: { arrayBuffer: ArrayBuffer }) => real.extractRawText({ buffer: Buffer.from(o.arrayBuffer) }),
    },
  };
});

const RESUME_LINES = [
  'Jane Doe — Frontend Engineer',
  'Skills: React, TypeScript, Next.js, Node.js, AWS, GraphQL, Jest, Playwright',
  'Experience: Senior Frontend Engineer at Acme Corp, 2020–2026. Built a design system used by 40 teams.',
  'Frontend Engineer at Beta Inc, 2017–2020. Shipped a React Native app with 1M installs.',
  'Education: BSc Computer Science, State University, 2017',
];

beforeAll(async () => {
  // Node has no extension URL: point pdf.js at its worker file directly.
  const pdfjs = await import('pdfjs-dist');
  const require = createRequire(import.meta.url);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs')).href;
});

/** A minimal one-page text PDF, one line of text per resume line. */
function makePdf(lines: string[]): ArrayBuffer {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => '\\' + c).replace(/[^\x20-\x7e]/g, '-');
  const stream = ['BT', '/F1 10 Tf', '14 TL', '50 780 Td', ...lines.map((l) => `(${esc(l)}) Tj T*`), 'ET'].join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out).buffer as ArrayBuffer;
}

/** A minimal .docx, one paragraph per resume line. */
async function makeDocx(lines: string[]): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  const paras = lines.map((l) => `<w:p><w:r><w:t xml:space="preserve">${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</w:t></w:r></w:p>`).join('');
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'arraybuffer' });
}

describe('resumeKind', () => {
  it.each([
    [{ name: 'cv.pdf', size: 1000 }, 'pdf'],
    [{ name: 'My CV.DOCX', size: 1000 }, 'docx'],
    [{ name: 'cv.doc', size: 1000 }, null],
    [{ name: 'cv.txt', size: 1000 }, null],
    [{ name: 'cv.pdf', size: 0 }, null],
    [{ name: 'cv.pdf', size: 6 * 1024 * 1024 }, null],
  ])('%o → %s', (file, kind) => expect(resumeKind(file)).toBe(kind));
});

describe('finishResumeText', () => {
  it('rejects near-empty text (scanned PDF)', () => expect(finishResumeText('  \n Jane Doe \n')).toBe('cant-read-file'));
  it('accepts and cleans real text', () => {
    const text = finishResumeText(RESUME_LINES.join('\n') + '​\n\n\n');
    expect(text).toBe(RESUME_LINES.join('\n'));
  });
});

describe('fingerprint', () => {
  it('is stable and changes with the text', async () => {
    expect(await fingerprint('abc')).toBe(await fingerprint('abc'));
    expect(await fingerprint('abc')).not.toBe(await fingerprint('abd'));
    expect(await fingerprint('abc')).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('extractResumeText', () => {
  it('reads a text PDF, one line per line', async () => {
    const text = finishResumeText(await extractResumeText('pdf', makePdf(RESUME_LINES)));
    if (text === 'cant-read-file') throw new Error(text);
    expect(text).toContain('Skills: React, TypeScript, Next.js');
    expect(text.split('\n').length).toBeGreaterThanOrEqual(RESUME_LINES.length);
  });

  it('reads a .docx', async () => {
    const text = finishResumeText(await extractResumeText('docx', await makeDocx(RESUME_LINES)));
    if (text === 'cant-read-file') throw new Error(text);
    expect(text).toContain('Jane Doe — Frontend Engineer');
    expect(text).toContain('Education: BSc Computer Science');
  });

  it('a PDF with no text is unreadable', async () => {
    const text = finishResumeText(await extractResumeText('pdf', makePdf([])));
    expect(text).toBe('cant-read-file');
  });
});
