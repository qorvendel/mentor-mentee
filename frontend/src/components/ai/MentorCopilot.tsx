import React, { useCallback, useEffect, useState } from 'react';
import {
  api,
  ApiError,
  type CopilotResult,
  type CopilotGrammarResult,
} from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';
import {
  BarChart3,
  Bot,
  CheckCircle2,
  FilePenLine,
  GraduationCap,
  Info,
  ListChecks,
  MessagesSquare,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  TriangleAlert,
} from 'lucide-react';

/**
 * ============================================================================
 * AI MENTOR COPILOT (Step 11) — structured, advisory, read-only
 * ============================================================================
 * ONE component serves Admin, HOD, mentor and the student's own view (the
 * Principal keeps full API access with no tab, matching Steps 9/10 scoping —
 * `GET /students` excludes the Principal, so no picker is possible).
 *
 * Every request goes to `POST /api/ai/copilot`, and the SERVER decides, per
 * role and per capability, which student may be asked about. The screen never
 * computes facts: the "Verified facts" panel renders server-derived lines
 * verbatim, and the "AI recommendation" panel renders the model's advisory
 * text under a permanent advisory heading. When the provider is down, the
 * server still returns the verified facts with an honest error — this screen
 * shows exactly that (facts intact + provider error) instead of hiding it.
 *
 * GRAMMAR is the local rule engine: the caller's original text is kept
 * verbatim until they press "Apply correction", the swap is local-only, and
 * nothing here is ever saved to any student record by the copilot itself.
 *
 * The layout reuses the audited `ew-*` filter classes and `btn` classes and
 * adds a small `cop-*` block, so the Step-7 responsive behaviour is inherited.
 */

/** Capability catalogue — labels mirror the server's COPILOT_CAPABILITY_LABEL. */
const CAPABILITIES = [
  {
    key: 'ACADEMIC_SUMMARY',
    label: 'Academic performance summary',
    blurb: 'IA1 / IA2 / End-Semester averages, subject declines and active arrears.',
    icon: GraduationCap,
  },
  {
    key: 'EARLY_WARNING_EXPLANATION',
    label: 'Early-warning explanation',
    blurb: 'What the active marks-decline and arrear warnings mean, in plain language.',
    icon: ShieldAlert,
  },
  {
    key: 'COUNSELLING_PREP',
    label: 'Counselling preparation',
    blurb: 'Focused questions for the next mentoring conversation, grounded in the records.',
    icon: MessagesSquare,
    staffOnly: true,
  },
  {
    key: 'GROWTH_PLAN_SUGGESTION',
    label: 'Growth plan suggestions',
    blurb: 'Measurable goal ideas that build on the existing plan, never duplicating it.',
    icon: Target,
  },
  {
    key: 'FOLLOW_UP_RECOMMENDATION',
    label: 'Follow-up recommendations',
    blurb: 'Suggested next follow-up actions, ordered by the derived urgency.',
    icon: ListChecks,
  },
  {
    key: 'PROGRESS_SUMMARY',
    label: 'Student progress summary',
    blurb: 'A concise all-round view: academics, counselling, achievements, goals.',
    icon: BarChart3,
  },
  {
    key: 'GRAMMAR',
    label: 'Mentoring note grammar check',
    blurb: 'Improve a note before you record it. Local engine — no student record is read.',
    icon: FilePenLine,
    textOnly: true,
  },
];

export const MentorCopilot: React.FC = () => {
  const { user } = useAuth();
  const role = user?.role || '';
  const isStudent = role === 'STUDENT';

  const [capability, setCapability] = useState<string>('ACADEMIC_SUMMARY');
  const [studentId, setStudentId] = useState('');
  const [note, setNote] = useState('');
  /** Set when the user pressed "Apply correction" — enables honest revert. */
  const [preApply, setPreApply] = useState<string | null>(null);

  /** Staff roster for the picker (already role-scoped by the server). */
  const [roster, setRoster] = useState<Array<{ id: string; label: string }> | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);

  /** Honest provider availability, straight from /api/ai/status. */
  const [provider, setProvider] = useState<{
    available: boolean;
    provider?: string;
    model?: string;
  } | null>(null);

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<CopilotResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visibleCapabilities = CAPABILITIES.filter((c) => !(isStudent && c.staffOnly));
  const activeMeta = visibleCapabilities.find((c) => c.key === capability) || visibleCapabilities[0];
  const isGrammar = activeMeta.key === 'GRAMMAR';

  /** Staff pick WHICH authorized student to ask about; students never do. */
  const needsStudent = !isStudent && !isGrammar;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.ai.status();
        if (!cancelled) setProvider(res.data || null);
      } catch {
        /* the run handler surfaces connectivity honestly on demand */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (isStudent) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.students.list({});
        if (cancelled) return;
        const rows: any[] = res.data?.students || [];
        setRoster(
          rows.map((s) => ({
            id: String(s.id || s._id),
            label: `${s.register_number || ''} — ${s.full_name || s.fullName || ''}`.replace(
              /^ — /,
              ''
            ),
          }))
        );
      } catch (err: any) {
        if (cancelled) return;
        setRosterError(
          err instanceof ApiError ? err.message : err?.message || 'Could not load the student list.'
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isStudent]);

  const run = useCallback(async () => {
    if (running) return;
    if (isGrammar && !note.trim()) {
      setError('Write or paste a note first — the grammar check reads only your text.');
      return;
    }
    setRunning(true);
    setError(null);
    setResult(null);
    setPreApply(null);
    try {
      const res = await api.ai.copilot(
        isGrammar
          ? { capability: 'GRAMMAR', text: note }
          : needsStudent && studentId
            ? { capability, studentId }
            : { capability }
      );
      setResult(res.data);
    } catch (err: any) {
      // On an honest provider failure the server still returns the verified
      // facts alongside the error status — render them, never hide them.
      if (err instanceof ApiError && Array.isArray(err.data?.facts)) {
        setResult(err.data as CopilotResult);
      } else if (err instanceof ApiError && err.statusCode === 429) {
        setError(err.message);
      } else {
        setError(
          err instanceof ApiError
            ? err.message
            : err?.message || 'The copilot could not be reached. Please try again.'
        );
      }
    } finally {
      setRunning(false);
    }
  }, [running, isGrammar, note, needsStudent, studentId, capability]);

  const applyCorrection = () => {
    if (!result?.grammar) return;
    setPreApply(result.grammar.original);
    setNote(result.grammar.corrected);
  };

  const revertCorrection = () => {
    if (preApply === null) return;
    setNote(preApply);
    setPreApply(null);
  };

  const grammar: CopilotGrammarResult | null = result?.grammar || null;
  const aiError = result?.aiError || null;

  return (
    <div className="cop-shell">
      <PageHeader
        eyebrow="MENTORING TOOLS"
        title="AI Mentor Copilot"
        subtitle="Ask for a summary, an explanation or a suggestion. Every answer arrives in two parts: VERIFIED FACTS derived by the server from stored records, and an AI-generated recommendation that is advisory only — confirm before acting on it. The copilot never edits or saves any record."
        actions={
          provider ? (
            <span
              className={`cop-chip ${provider.available ? 'cop-chip-ok' : 'cop-chip-warn'}`}
              title={
                provider.available
                  ? `Provider ${provider.provider || ''} ${provider.model || ''}`.trim()
                  : 'The server will still return verified facts if no provider answers.'
              }
            >
              <Bot size={13} aria-hidden="true" />
              {provider.available
                ? `AI provider: ${provider.provider || 'configured'}`
                : 'AI provider unavailable'}
            </span>
          ) : null
        }
      />

      {/* What the SERVER will enforce for this role — same honesty as the API. */}
      <div className="cop-scope">
        <ShieldCheck size={16} aria-hidden="true" />
        <span>
          <strong>Your scope:</strong>{' '}
          {isStudent
            ? 'your OWN record only. The server re-checks every request; another student’s data can never be requested.'
            : 'the students the server lets you mentor. The chosen student is re-checked server-side on every request.'}
        </span>
      </div>

      {/* Roster picker — staff only, and only for student-scoped capabilities. */}
      {needsStudent && (
        <div className="ew-filters" role="search">
          <label className="ew-search">
            <Search size={15} aria-hidden="true" />
            <select
              className="ew-select"
              value={studentId}
              onChange={(e) => {
                setStudentId(e.target.value);
                setResult(null);
                setError(null);
              }}
              aria-label="Choose the student to ask the copilot about"
              disabled={Boolean(rosterError)}
            >
              <option value="">
                {rosterError
                  ? `Roster unavailable: ${rosterError}`
                  : roster === null
                    ? 'Loading your students…'
                    : 'Choose a student…'}
              </option>
              {roster?.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Capability cards — one request type each; students never see the
          counselling-prep tool the server refuses them. */}
      <div className="cop-grid" role="group" aria-label="Copilot capabilities">
        {visibleCapabilities.map((c) => {
          const Icon = c.icon;
          const selected = c.key === capability;
          return (
            <button
              key={c.key}
              type="button"
              className={`cop-card${selected ? ' cop-card-active' : ''}`}
              onClick={() => {
                setCapability(c.key);
                setResult(null);
                setError(null);
                setPreApply(null);
              }}
              aria-pressed={selected}
            >
              <span className="cop-card-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              <span className="cop-card-body">
                <span className="cop-card-title">{c.label}</span>
                <span className="cop-card-blurb">{c.blurb}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Grammar mode: the caller's note (read only by the local engine). */}
      {isGrammar && (
        <div className="cop-note">
          <label className="cop-note-label" htmlFor="cop-note-input">
            Your mentoring note
          </label>
          <textarea
            id="cop-note-input"
            className="cop-note-input"
            rows={5}
            maxLength={4000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. The student have not completed the asignment yesterday."
          />
          <p className="cop-note-hint">
            This text never leaves the server unencrypted and is read only by the grammar engine —
            no student record is opened for a grammar check.
          </p>
        </div>
      )}

      <div className="cop-run-row">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void run()}
          disabled={
            running ||
            (needsStudent && !studentId) ||
            Boolean(needsStudent && rosterError)
          }
          aria-busy={running}
        >
          <Sparkles size={15} aria-hidden="true" />
          {running
            ? 'Deriving facts and asking the provider…'
            : isGrammar
              ? 'Check grammar'
              : 'Generate from verified facts'}
        </button>
        {result && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setResult(null);
              setError(null);
              setPreApply(null);
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Clear result
          </button>
        )}
      </div>

      {error && (
        <div className="cop-alert cop-alert-error" role="alert">
          <TriangleAlert size={16} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Result: verified facts (server-derived) — always shown when present. */}
      {result && (
        <>
          {result.student && (
            <p className="cop-for">
              Answer for <strong>{result.student.fullName}</strong> ({result.student.registerNumber})
              {' · '}
              {result.capabilityLabel}
            </p>
          )}

          {aiError && (
            <div className="cop-alert cop-alert-warn" role="alert">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>
                <strong>The AI provider did not answer</strong> ({aiError.kind}).{' '}
                {aiError.message} The verified facts below are server-derived from stored records
                and are shown regardless — only the advisory recommendation is missing.
              </span>
            </div>
          )}

          {result.facts.length > 0 && (
            <section className="cop-panel" aria-label="Verified facts">
              <h2 className="cop-panel-title">
                <ShieldCheck size={16} aria-hidden="true" />
                Verified facts (server-derived)
                <span className="cop-tag cop-tag-facts">from stored records</span>
              </h2>
              <ul className="cop-facts">
                {result.facts.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </section>
          )}

          {result.recommendation !== null && (
            <section className="cop-panel cop-panel-rec" aria-label="AI recommendation">
              <h2 className="cop-panel-title">
                <Sparkles size={16} aria-hidden="true" />
                AI recommendation
                <span className="cop-tag cop-tag-ai">advisory — confirm before acting</span>
              </h2>
              <div className="cop-rec-text">{result.recommendation}</div>
              <p className="cop-meta">
                Provider: {result.provider || 'unknown'}
                {result.model ? ` · Model: ${result.model}` : ''}
              </p>
            </section>
          )}

          {grammar && (
            <section className="cop-panel" aria-label="Original note">
              <h2 className="cop-panel-title">
                <FilePenLine size={16} aria-hidden="true" />
                Your original note
                <span className="cop-tag cop-tag-facts">kept until you accept a correction</span>
              </h2>
              <pre className="cop-orig">{grammar.original}</pre>
            </section>
          )}

          {grammar && grammar.hasCorrections && grammar.corrected !== grammar.original && (
            <section className="cop-panel cop-panel-rec" aria-label="Suggested correction">
              <h2 className="cop-panel-title">
                <CheckCircle2 size={16} aria-hidden="true" />
                Suggested correction
                <span className="cop-tag cop-tag-ai">local rule engine</span>
              </h2>
              <pre className="cop-orig cop-orig-suggested">{grammar.corrected}</pre>
              <div className="cop-grammar-actions">
                <button type="button" className="btn btn-secondary" onClick={applyCorrection}>
                  <CheckCircle2 size={14} aria-hidden="true" />
                  Apply correction
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={revertCorrection}
                  disabled={preApply === null}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  Revert to original
                </button>
              </div>
              <p className="cop-meta">
                Applying a correction only changes the text in the box above — your original stays
                exactly as written, and nothing here is saved to any record.
              </p>
            </section>
          )}

          {grammar && !grammar.hasCorrections && (
            <div className="cop-alert" role="status">
              <Info size={16} aria-hidden="true" />
              <span>The engine found no reliable corrections — your text is unchanged.</span>
            </div>
          )}

          {result.disclaimer && (
            <p className="cop-disclaimer">{result.disclaimer}</p>
          )}
        </>
      )}

      {!result && !error && (
        <div className="cop-policy">
          <Info size={15} aria-hidden="true" />
          <span>
            The copilot is read-only: it derives facts from stored records, asks the configured AI
            provider for ONE advisory reply, and persists nothing — no conversation, no record, no
            notification. If no provider is configured or it fails, you will still receive the
            verified facts and an honest error message instead of an invented answer.
          </span>
        </div>
      )}
    </div>
  );
};
