import type { PageReaderConfig } from '../../config';

export type FoundBy = 'heading' | 'known-location' | 'largest-block';

export interface RawJobPage {
  title: string;
  /** Description text with paragraph and bullet line breaks restored; not yet cleaned. */
  text: string;
  foundBy: FoundBy | null;
  /** True if the job ID from the address also appears near the description. */
  jobIdConfirmed: boolean;
}

/**
 * Runs INSIDE the LinkedIn tab via chrome.scripting.executeScript({ func }).
 * It is serialized, so it must be fully self-contained: no imports, no outside helpers.
 * Reads by visible text and a few known locations, never by scrambled class names.
 */
export async function readJobPage(config: PageReaderConfig, jobId: string): Promise<RawJobPage> {
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'BUTTON', 'SVG', 'TEMPLATE', 'IFRAME']);
  const BLOCK = new Set([
    'P', 'DIV', 'SECTION', 'ARTICLE', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'TABLE', 'TR', 'BLOCKQUOTE', 'HEADER', 'FOOTER', 'DL', 'DT', 'DD', 'PRE',
  ]);
  const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
  const dropPrefixes = config.dropBoxesStartingWith.map((p) => p.toLowerCase());

  // DOM to text with line breaks. Uses text nodes (not innerText) so text hidden behind
  // "… more" / "See more" is read without clicking.
  function toText(root: Element): string {
    const out: string[] = [];
    const walk = (node: Node) => {
      if (node.nodeType === 3) {
        out.push((node.nodeValue ?? '').replace(/\s+/g, ' '));
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node as Element;
      const tag = el.tagName.toUpperCase();
      if (SKIP.has(tag)) return;
      if (el !== root) {
        const t = norm(el.textContent).toLowerCase();
        if (t.length < 1500 && dropPrefixes.some((p) => t.startsWith(p))) return;
      }
      if (tag === 'BR') {
        out.push('\n');
        return;
      }
      if (tag === 'LI') {
        out.push('\n• ');
        el.childNodes.forEach(walk);
        out.push('\n');
        return;
      }
      const block = BLOCK.has(tag);
      if (block) out.push('\n');
      el.childNodes.forEach(walk);
      if (block) out.push('\n');
    };
    walk(root);
    return out
      .join('')
      .split('\n')
      .map((l) => l.replace(/ +/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const textLength = (el: Element) => norm(el.textContent).length;

  // 1) Main: the section under the "About the job" heading.
  function byHeading(): Element | null {
    const want = config.descriptionHeading.toLowerCase();
    const candidates = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,strong,span,div'));
    for (const h of candidates) {
      if (norm(h.textContent).toLowerCase() !== want) continue;
      let el: Element | null = h.parentElement;
      for (let depth = 0; el && depth < 6; depth++, el = el.parentElement) {
        if (textLength(el) - want.length >= config.minChars) return el;
      }
    }
    return null;
  }

  // 2) Backup: known description locations (signed-out layout).
  function byKnownLocation(): Element | null {
    for (const sel of config.knownSelectors) {
      for (const el of Array.from(document.querySelectorAll(sel))) {
        if (textLength(el) >= config.minChars) return el;
      }
    }
    return null;
  }

  // 3) Last resort: the most specific large text block on the page.
  function byLargestBlock(): Element | null {
    let best: Element | null = null;
    let bestLen = 0;
    for (const el of Array.from(document.querySelectorAll('main, article, section, div'))) {
      const len = textLength(el);
      if (len < config.minChars || len <= bestLen) continue;
      // Prefer the specific block over a wrapper whose text is mostly one child's.
      const dominated = Array.from(el.children).some((c) => textLength(c) >= len * 0.8);
      if (dominated) continue;
      best = el;
      bestLen = len;
    }
    return best;
  }

  function jobTitle(): string {
    const fromTab = (document.title.split('|')[0] ?? '').replace(/^\(\d+\+?\)\s*/, '').trim();
    if (fromTab && fromTab.toLowerCase() !== 'linkedin') return fromTab;
    return norm(document.querySelector('h1')?.textContent);
  }

  function confirmJobId(el: Element): boolean {
    let scope: Element | null = el;
    for (let depth = 0; scope && depth < 12; depth++, scope = scope.parentElement) {
      if (scope.querySelector(`a[href*="/jobs/view/${jobId}"], [data-job-id="${jobId}"]`)) return true;
    }
    // A standalone job page has only one job, so the address alone confirms it.
    return /\/jobs\/view\//.test(location.pathname) && location.pathname.includes(jobId);
  }

  function attempt(): RawJobPage | null {
    const found: [Element | null, FoundBy][] = [
      [byHeading(), 'heading'],
      [byKnownLocation(), 'known-location'],
      [byLargestBlock(), 'largest-block'],
    ];
    for (const [el, foundBy] of found) {
      if (!el) continue;
      const text = toText(el);
      if (text.length >= config.minChars) {
        return { title: jobTitle(), text, foundBy, jobIdConfirmed: confirmJobId(el) };
      }
    }
    return null;
  }

  // Wait briefly while the job panel loads.
  const deadline = Date.now() + config.retryForMs;
  for (;;) {
    const result = attempt();
    if (result) return result;
    if (Date.now() >= deadline) break;
    await new Promise((r) => setTimeout(r, config.retryEveryMs));
  }
  return { title: jobTitle(), text: '', foundBy: null, jobIdConfirmed: false };
}
