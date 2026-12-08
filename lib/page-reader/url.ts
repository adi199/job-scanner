import { JOB_LIST_PATHS } from '../../config';

/**
 * Returns the LinkedIn job ID if the address is a job page or a jobs list with a selected job,
 * otherwise null ("Not a job page").
 */
export function parseJobUrl(url: string | undefined): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (host !== 'linkedin.com' && !host.endsWith('.linkedin.com')) return null;

  const view = u.pathname.match(/^\/jobs\/view\/(?:[^/]*?-)?(\d+)\/?/);
  if (view?.[1]) return view[1];

  const path = u.pathname.replace(/\/+$/, '');
  const isList = JOB_LIST_PATHS.some((p) => path === p || path.startsWith(p + '/'));
  if (isList) {
    const id = u.searchParams.get('currentJobId');
    if (id && /^\d+$/.test(id)) return id;
  }
  return null;
}
