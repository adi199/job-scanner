import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { AIError } from '../../lib/ai/client';
import { getState, saveApiKey, sendScan, uploadResume, type ScanError, type ScanResponse } from '../../lib/messages';
import { extractResumeText } from '../../lib/resume/extract';
import { resumeKind } from '../../lib/resume/validate';
import { scoreBand } from '../../lib/scoring';

type ResumeView =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'reading'; fileName: string }
  | { kind: 'ready'; fileName: string }
  | { kind: 'error' };

type ScanView = { kind: 'idle' } | { kind: 'scanning' } | { kind: 'done'; res: ScanResponse };

const SCAN_ERROR_TEXT: Record<ScanError, { title: string; hint: string; settings?: boolean }> = {
  'not-a-job-page': { title: 'Not a job page', hint: 'Pick a job, then scan.' },
  'job-text-not-found': { title: 'Job text not found', hint: 'Click a job, then scan again.' },
  'no-api-key': { title: 'Add your AI Gateway key', hint: 'Scoring needs a Vercel AI Gateway API key.', settings: true },
  'invalid-api-key': { title: 'API key not accepted', hint: 'Check or replace your AI Gateway key.', settings: true },
  'ai-refused': { title: 'AI Gateway refused the request', hint: 'Your key works, but this model or request is not allowed:' },
  'ai-out-of-credits': { title: 'Out of AI Gateway credits', hint: 'Top up on vercel.com, then scan again.' },
  'ai-rate-limited': { title: 'Too many scans', hint: 'The free model is busy. Wait a minute, then scan again.' },
  'ai-timeout': { title: 'The AI took too long', hint: 'The free model may be busy. Scan again in a moment.' },
  'ai-unreachable': { title: "Can't reach the AI", hint: 'Check your connection, then scan again.' },
  'no-resume': { title: 'No resume', hint: 'Add your resume first.' },
  unexpected: { title: 'Something went wrong', hint: 'Try scanning again.' },
};

const KEY_ERROR_TEXT: Record<AIError, string> = {
  'no-api-key': 'Paste a key first.',
  'invalid-api-key': 'That key was not accepted.',
  'ai-refused': 'The gateway refused the request.',
  'ai-out-of-credits': 'Key works, but the account is out of credits.',
  'ai-rate-limited': 'Vercel is rate-limiting requests; try again in a minute.',
  'ai-timeout': 'Vercel took too long to answer; try again.',
  'ai-unreachable': "Couldn't reach Vercel to check the key.",
};

export function App() {
  const [resume, setResume] = useState<ResumeView>({ kind: 'loading' });
  const [scanView, setScanView] = useState<ScanView>({ kind: 'idle' });
  const [hasApiKey, setHasApiKey] = useState(true);
  const [model, setModel] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    getState()
      .then((s) => {
        setResume(s.resume ? { kind: 'ready', fileName: s.resume.fileName } : { kind: 'none' });
        setHasApiKey(s.hasApiKey);
        setModel(s.model);
      })
      .catch(() => setResume({ kind: 'none' }));
  }, []);

  const pickFile = () => fileInput.current?.click();

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow picking the same file again
    if (!file) return;
    setScanView({ kind: 'idle' });
    const kind = resumeKind(file);
    if (!kind) return setResume({ kind: 'error' });
    setResume({ kind: 'reading', fileName: file.name });
    try {
      const text = await extractResumeText(kind, await file.arrayBuffer());
      const res = await uploadResume(file.name, text);
      setResume(res.ok ? { kind: 'ready', fileName: res.fileName } : { kind: 'error' });
    } catch (err) {
      console.error('Resume reading failed', err);
      setResume({ kind: 'error' });
    }
  }

  async function scan() {
    setScanView({ kind: 'scanning' });
    try {
      const res = await sendScan();
      if (res.ok && res.requirements) console.table(res.requirements); // for tuning the judging rules
      setScanView({ kind: 'done', res });
    } catch (e) {
      setScanView({ kind: 'done', res: { ok: false, error: 'unexpected', detail: String(e) } });
    }
  }

  const scanning = scanView.kind === 'scanning';
  const res = scanView.kind === 'done' ? scanView.res : null;

  if (settingsOpen) {
    return (
      <Settings
        hasApiKey={hasApiKey}
        model={model}
        onDone={(nowHasKey) => {
          setHasApiKey(nowHasKey);
          setSettingsOpen(false);
          setScanView({ kind: 'idle' });
        }}
      />
    );
  }

  let button: { label: string; disabled: boolean };
  if (resume.kind === 'reading') button = { label: 'Reading resume…', disabled: true };
  else if (scanning) button = { label: 'Scanning…', disabled: true };
  else button = { label: res?.ok ? 'Re-Scan job' : 'Scan job', disabled: resume.kind !== 'ready' };

  return (
    <main className="popup">
      <input
        ref={fileInput}
        type="file"
        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        hidden
        onChange={onFile}
      />

      <div className="top-row">
        {resume.kind === 'ready' || resume.kind === 'reading' ? (
          <div className="resume-row">
            <span className="file-name" title={resume.fileName}>{resume.fileName}</span>
            <button className="link" onClick={pickFile} disabled={resume.kind === 'reading' || scanning}>
              Replace
            </button>
          </div>
        ) : (
          <span />
        )}
        <button className="icon-button" onClick={() => setSettingsOpen(true)} disabled={scanning} aria-label="Settings" title="Settings">
          ⚙
        </button>
      </div>

      <section className="body">
        {resume.kind === 'none' && (
          <div className="upload-area">
            <p className="upload-title">Add your resume</p>
            <p className="muted">PDF or Word (.docx)</p>
            <button className="secondary" onClick={pickFile}>Choose file</button>
          </div>
        )}

        {resume.kind === 'error' && (
          <div className="error center">
            <p className="error-title">Can't read file</p>
            <p className="muted">Try a text PDF or .docx.</p>
            <button className="secondary" onClick={pickFile}>Replace resume</button>
          </div>
        )}

        {resume.kind === 'reading' && <div className="spinner" aria-label="Reading resume" />}

        {resume.kind === 'ready' && (
          <>
            {scanView.kind === 'idle' &&
              (hasApiKey ? (
                <ScoreRing score={null} />
              ) : (
                <ScanErrorView error="no-api-key" onOpenSettings={() => setSettingsOpen(true)} />
              ))}
            {scanning && <div className="spinner" aria-label="Scanning" />}
            {res && !res.ok && <ScanErrorView error={res.error} detail={res.detail} onOpenSettings={() => setSettingsOpen(true)} />}
            {res?.ok && (
              <div className="center">
                <ScoreRing score={res.score} />
                <p className="job-title score-title" title={res.title}>{res.title || 'Untitled job'}</p>
                {res.noSponsorship && <span className="tag warn">No sponsorship</span>}
                {res.yearsPenalty && (
                  <p className="muted small" title={`${res.baseScore}% before the cut`}>
                    Halved: asks for {res.requiredYears}+ years
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </section>

      <button className="primary" onClick={scan} disabled={button.disabled}>
        {button.label}
      </button>
    </main>
  );
}

function Settings({ hasApiKey, model, onDone }: { hasApiKey: boolean; model: string; onDone: (hasKey: boolean) => void }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!key.trim()) return setError(KEY_ERROR_TEXT['no-api-key']);
    setBusy(true);
    setError(null);
    try {
      const res = await saveApiKey(key);
      if (res.ok) onDone(true);
      else setError(res.detail ? `${KEY_ERROR_TEXT[res.error]} (${res.detail})` : KEY_ERROR_TEXT[res.error]);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    await saveApiKey(null).catch(() => undefined);
    setBusy(false);
    onDone(false);
  }

  return (
    <main className="popup">
      <div className="top-row">
        <span className="settings-title">Settings</span>
        <button className="link" onClick={() => onDone(hasApiKey)} disabled={busy}>Back</button>
      </div>
      <form className="settings" onSubmit={save}>
        <label className="field-label" htmlFor="api-key">Vercel AI Gateway API key</label>
        <input
          id="api-key"
          className="text-input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={hasApiKey ? 'Saved — paste a new key to replace' : 'Paste your key'}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          disabled={busy}
        />
        {error && <p className="field-error">{error}</p>}
        <p className="muted small">
          Kept only in this browser's extension storage. Your resume and job text are sent to Vercel AI Gateway and the model
          provider for scoring.
        </p>
        <p className="muted small">Model: {model}</p>
        <div className="settings-actions">
          {hasApiKey && (
            <button type="button" className="link danger" onClick={remove} disabled={busy}>Remove key</button>
          )}
          <button type="submit" className="primary grow" disabled={busy}>{busy ? 'Checking…' : 'Save key'}</button>
        </div>
      </form>
    </main>
  );
}

function ScoreRing({ score }: { score: number | null }) {
  const r = 60;
  const circumference = 2 * Math.PI * r;
  const band = score === null ? 'empty' : scoreBand(score);
  return (
    <svg className={`ring-svg ${band}`} width="150" height="150" viewBox="0 0 150 150" role="img" aria-label={score === null ? 'No score yet' : `${score}% match`}>
      <circle className="ring-track" cx="75" cy="75" r={r} />
      {score !== null && (
        <circle
          className="ring-value"
          cx="75"
          cy="75"
          r={r}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - score / 100)}
          transform="rotate(-90 75 75)"
        />
      )}
      <text x="75" y="75" dominantBaseline="central" textAnchor="middle" className="ring-text">
        {score === null ? '–%' : `${score}%`}
      </text>
    </svg>
  );
}

function ScanErrorView({ error, detail, onOpenSettings }: { error: ScanError; detail?: string; onOpenSettings: () => void }) {
  const info = SCAN_ERROR_TEXT[error];
  return (
    <div className="error center">
      <p className="error-title">{info.title}</p>
      <p className="muted">{info.hint}</p>
      {info.settings && <button className="secondary" onClick={onOpenSettings}>Open settings</button>}
      {detail && <p className="detail">{detail}</p>}
    </div>
  );
}
