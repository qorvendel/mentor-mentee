import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Crown,
  GraduationCap,
  Info,
  Medal,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  University,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  api,
  type LeaderboardCertificateCategory,
  type LeaderboardDepartmentOption,
  type LeaderboardEntry,
  type LeaderboardResponse,
  type LeaderboardVerificationSummary,
} from '../../api/client';
import { EmptyState } from '../common/EmptyState';
import { Skeleton } from '../common/Skeleton';

/**
 * Shared, read-only achievement leaderboard (presentation layer only).
 *
 * Renders exactly what `GET /api/leaderboard` returns: the scope label, the
 * caller's own rank (students), the Top-3 podium, the deterministic point
 * ranking, the per-category point totals, the certificate/verification
 * breakdown and the server definitions. Ranking, points, tie-breaking, scope
 * and authorization are computed server-side and shown verbatim - this
 * component never scores or reorders anything.
 *
 * Step 6: the search box and department dropdown call the SAME endpoint with
 * `?q=` / `?department=`. Both are validated server-side against the caller's
 * scope (the dropdown only ever lists `availableDepartments`), the server
 * echoes the applied filters, and a rank is always the scope-wide rank -
 * narrowing the list never moves anybody up or down. Podium eligibility and
 * every count come from server data; nothing is fabricated client-side.
 */

type ScopeKey = LeaderboardResponse['scope'];

const SCOPE_ICON: Record<ScopeKey, React.ReactNode> = {
  COLLEGE: <University size={14} aria-hidden="true" />,
  DEPARTMENT: <Building2 size={14} aria-hidden="true" />,
  MENTEES: <GraduationCap size={14} aria-hidden="true" />,
};

const PODIUM_TITLE: Record<ScopeKey, string> = {
  COLLEGE: 'Top performers',
  DEPARTMENT: 'Department top performers',
  MENTEES: 'Mentee top performers',
};

const ordinal = (rank: number) => {
  if (rank === 1) return '1st';
  if (rank === 2) return '2nd';
  if (rank === 3) return '3rd';
  return `${rank}th`;
};

const initialsOf = (name: string, fallback: string) => {
  const src = (name || fallback || '').trim();
  if (!src) return '?';
  const parts = src.split(/\s+/);
  const first = parts[0]?.charAt(0) ?? '';
  const second = parts.length > 1 ? parts[1]?.charAt(0) ?? '' : '';
  return (first + second).toUpperCase() || '?';
};

interface LevelStyle {
  label: string;
  className: string;
}

/**
 * Presentational status only - derived from the server's rank and verified
 * points. It never feeds back into scoring, ordering or the API.
 */
const levelFor = (entry: LeaderboardEntry): LevelStyle => {
  if (entry.totalPoints <= 0) return { label: 'No verified points yet', className: 'lb-level--muted' };
  if (entry.rank === 1) return { label: 'Gold - Rank 1', className: 'lb-level--gold' };
  if (entry.rank === 2) return { label: 'Silver - Rank 2', className: 'lb-level--silver' };
  if (entry.rank === 3) return { label: 'Bronze - Rank 3', className: 'lb-level--bronze' };
  return { label: 'Verified achiever', className: 'lb-level--scored' };
};

const rankFill = (entry: LeaderboardEntry) => {
  if (entry.rank === 1 && entry.totalPoints > 0) return 'var(--gold-500)';
  if (entry.rank === 2 && entry.totalPoints > 0) return 'var(--slate-400)';
  if (entry.rank === 3 && entry.totalPoints > 0) return '#D97706';
  return 'var(--primary-600)';
};

const rankIcon = (rank: number, size = 14) => {
  if (rank === 1) return <Crown size={size} color="var(--gold-700)" aria-hidden="true" />;
  if (rank === 2) return <Medal size={size} color="var(--slate-500)" aria-hidden="true" />;
  if (rank === 3) return <Medal size={size} color="#B45309" aria-hidden="true" />;
  return null;
};

const getCategoryIcon = (category: string) => {
  const cat = (category || '').toLowerCase();
  if (cat.includes('workshop')) return <Users size={20} aria-hidden="true" />;
  if (cat.includes('hackathon')) return <Trophy size={20} aria-hidden="true" />;
  if (cat.includes('symposium') || cat.includes('paper')) return <BookOpen size={20} aria-hidden="true" />;
  if (cat.includes('certif')) return <ShieldCheck size={20} aria-hidden="true" />;
  if (cat.includes('compet') || cat.includes('event')) return <Medal size={20} aria-hidden="true" />;
  if (cat.includes('project')) return <Target size={20} aria-hidden="true" />;
  return <Award size={20} aria-hidden="true" />;
};

const LaurelWreathBadge: React.FC<{ rank: number; tier: 'first' | 'second' | 'third' }> = ({ rank, tier }) => {
  const leafColor = tier === 'first' 
    ? '#FEF08A' 
    : tier === 'second' 
    ? '#F1F5F9' 
    : '#FED7AA';

  return (
    <span className="lb-step-wreath" aria-hidden="true">
      <svg width="44" height="26" viewBox="0 0 44 26" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M15 22C12 19 9 14.5 10 7.5" stroke={leafColor} strokeWidth="1.4" strokeLinecap="round" />
        <path d="M13 20C10.5 19.5 8 18 7.5 16C7 14 8.5 14.5 11 16" fill={leafColor} opacity="0.95" />
        <path d="M11 15.5C8.5 14.5 6.5 12.5 6.5 10.5C6.5 8.5 8 9.5 10 11.5" fill={leafColor} opacity="0.95" />
        <path d="M10 10.5C8 9 7 6.5 7.5 5C8 3.5 9.5 4.5 10.5 7" fill={leafColor} opacity="0.95" />
        <path d="M10.5 6.5C9.5 4.5 9.5 2 10.5 1C11.5 0 12 1.5 12 4" fill={leafColor} opacity="0.95" />

        <path d="M29 22C32 19 35 14.5 34 7.5" stroke={leafColor} strokeWidth="1.4" strokeLinecap="round" />
        <path d="M31 20C33.5 19.5 36 18 36.5 16C37 14 35.5 14.5 33 16" fill={leafColor} opacity="0.95" />
        <path d="M33 15.5C35.5 14.5 37.5 12.5 37.5 10.5C37.5 8.5 36 9.5 34 11.5" fill={leafColor} opacity="0.95" />
        <path d="M34 10.5C36 9 37 6.5 36.5 5C36 3.5 34.5 4.5 33.5 7" fill={leafColor} opacity="0.95" />
        <path d="M33.5 6.5C34.5 4.5 34.5 2 33.5 1C32.5 0 32 1.5 32 4" fill={leafColor} opacity="0.95" />

        <text
          x="22"
          y="18.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="15"
          fontWeight="900"
          fontFamily="system-ui, -apple-system, sans-serif"
          style={{ textShadow: '0 1px 2px rgba(0,0,0,0.35)' }}
        >
          {rank}
        </text>
      </svg>
    </span>
  );
};

/* ------------------------------------------------------------------ loading */

const LeaderboardSkeleton: React.FC = () => (
  <div style={{ display: 'grid', gap: '1.25rem' }} aria-hidden="true">
    <Skeleton height="132px" borderRadius="14px" />
    <div className="lb-stat-grid" style={{ marginBottom: 0 }}>
      <Skeleton height="92px" borderRadius="14px" />
      <Skeleton height="92px" borderRadius="14px" />
      <Skeleton height="92px" borderRadius="14px" />
      <Skeleton height="92px" borderRadius="14px" />
    </div>
    <div className="lb-royal-stage" style={{ padding: '1.25rem 1rem 1rem' }}>
      <div className="lb-podium lb-podium--three">
        <div className="lb-podium-item lb-podium-item--second">
          <Skeleton height="176px" borderRadius="12px 12px 0 0" />
          <div className="lb-podium-step lb-podium-step--second" />
        </div>
        <div className="lb-podium-item lb-podium-item--first">
          <div className="lb-podium-crown" aria-hidden="true">
            <Skeleton height="40px" width="40px" borderRadius="50%" />
          </div>
          <Skeleton height="188px" borderRadius="12px 12px 0 0" />
          <div className="lb-podium-step lb-podium-step--first" />
        </div>
        <div className="lb-podium-item lb-podium-item--third">
          <Skeleton height="176px" borderRadius="12px 12px 0 0" />
          <div className="lb-podium-step lb-podium-step--third" />
        </div>
      </div>
    </div>
    <div className="card" style={{ padding: '1.25rem' }}>
      <Skeleton variant="table" rows={6} />
    </div>
  </div>
);

/* ---------------------------------------------------------------- component */

export const LeaderboardView: React.FC<{
  onViewStudent?: (studentId: string) => void;
  highlightStudentId?: string | null;
}> = ({ onViewStudent, highlightStudentId = null }) => {
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  // Step 6 filters. `searchInput` is what the box shows; `query` is the
  // debounced value actually sent to the server (server-side search, never a
  // client-side slice of server rows).
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('');

  const load = useCallback(
    async (params?: { q?: string; department?: string }) => {
      setError(null);
      setRetrying(true);
      try {
        const res = await api.leaderboard.get(params);
        setData(res.data ?? (res as any));
      } catch (e: any) {
        setError(e?.message || 'Unable to load the leaderboard.');
      } finally {
        setRetrying(false);
      }
    },
    []
  );

  useEffect(() => {
    const t = setTimeout(() => setQuery(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    void load({ q: query || undefined, department: department || undefined });
  }, [load, query, department]);

  /* ---------------------------------------------------- derived presentation */
  // NOTE: every hook must run on EVERY render, so this `useMemo` is declared
  // BEFORE the early returns below. Placing it after `if (error) …` / `if (!data) …`
  // made the hook count change between the loading and loaded renders, which React
  // rejects with "Rendered more hooks than during the previous render" at runtime.

  const entries: LeaderboardEntry[] = data?.entries ?? [];

  const derived = useMemo(() => {
    const totalPointsAwarded = entries.reduce((sum, e) => sum + (Number(e.totalPoints) || 0), 0);
    const scorers = entries.filter((e) => e.totalPoints > 0);
    // Podium eligibility (Step 6): every student with at least one verified
    // achievement. The server's ranking guarantees eligible students always
    // occupy ranks 1..k, so slicing the ranked list keeps rank order intact
    // and degrades gracefully to 1-2 podium cards (or none) on its own.
    const podium = entries.filter((e) => e.achievementCount > 0).slice(0, 3);
    const leaderPoints = podium[0]?.totalPoints ?? 0;
    const maxPoints = Math.max(1, leaderPoints);
    const hasStudents = entries.length > 0;
    const hasVerifiedPoints = (data?.verifiedAchievements ?? 0) > 0;

    // Distinct batch names present in the scope (server data, display only).
    const batches: string[] = [];
    for (const e of entries) {
      const b = (e.batchName || '').trim();
      if (b && !batches.includes(b)) batches.push(b);
      if (batches.length >= 8) break;
    }

    // Verified points per achievement category, summed across the scope rows.
    const catIndex = new Map<string, { category: string; points: number; count: number }>();
    for (const e of entries) {
      for (const [cat, pts] of Object.entries(e.categoryPoints ?? {})) {
        let row = catIndex.get(cat);
        if (!row) {
          row = { category: cat, points: 0, count: 0 };
          catIndex.set(cat, row);
        }
        row.points += Number(pts) || 0;
        row.count += Number(e.categoryCounts?.[cat]) || 0;
      }
    }
    const categoryTotals = [...catIndex.values()]
      .filter((c) => c.points > 0 || c.count > 0)
      .sort((a, b) => b.points - a.points || b.count - a.count || a.category.localeCompare(b.category));
    const maxCategoryPoints = Math.max(1, ...categoryTotals.map((c) => c.points));

    const meEntry = data?.me
      ? entries.find((e) => e.studentId === data.me!.studentId) ?? null
      : null;

    return {
      totalPointsAwarded,
      scorers,
      podium,
      leaderPoints,
      maxPoints,
      hasStudents,
      hasVerifiedPoints,
      batches,
      categoryTotals,
      maxCategoryPoints,
      meEntry,
    };
  }, [data, entries]);

  if (error) {
    return (
      <div className="card" role="alert">
        <div className="card-body" style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <AlertTriangle size={20} color="var(--danger-600)" aria-hidden="true" style={{ marginTop: 2, flexShrink: 0 }} />
          <div>
            <p style={{ color: 'var(--tone-danger-fg)', fontWeight: 700, margin: '0 0 0.75rem' }}>
              {error}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void load({ q: query || undefined, department: department || undefined })}
              disabled={retrying}
            >
              {retrying ? 'Retrying...' : 'Retry'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!data) return <LeaderboardSkeleton />;

  const {
    totalPointsAwarded,
    scorers,
    podium,
    leaderPoints,
    maxPoints,
    hasStudents,
    hasVerifiedPoints,
    batches,
    categoryTotals,
    maxCategoryPoints,
    meEntry,
  } = derived;

  const serverScopeNote: string | undefined = (data as any)?.definitions?.scope;

  // Step 6 data the UI offers conditionally - absent fields degrade to the
  // pre-Step 6 experience rather than an error.
  const departmentOptions: LeaderboardDepartmentOption[] = data.availableDepartments ?? [];
  const certificateCategories: LeaderboardCertificateCategory[] = data.certificateCategories ?? [];
  const verificationSummary: LeaderboardVerificationSummary | undefined = data.verificationSummary;
  const filters = data.filters;
  const filtering = Boolean(query || department);
  const showDepartmentFilter = departmentOptions.length > 1;

  const clearFilters = () => {
    setSearchInput('');
    setQuery('');
    setDepartment('');
  };

  const nameNode = (entry: LeaderboardEntry, className: string) => {
    const label = entry.fullName || entry.registerNumber;
    if (!onViewStudent) return <span className={className}>{label}</span>;
    return (
      <button
        type="button"
        className={`${className} lb-name-btn`}
        onClick={() => onViewStudent(entry.studentId)}
        aria-label={`View ${label}`}
      >
        {label}
      </button>
    );
  };

  const scrollToSelf = () => {
    const node = document.getElementById('lb-self-row');
    if (!node) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    node.focus({ preventScroll: true });
  };

  const showSelfJump =
    data.me?.rank != null && data.me.rank > 10 && entries.some((e) => e.studentId === data.me!.studentId);

  /* ------------------------------------------------------------------ view */

  return (
    <div className="lb-root">
      <h2 className="sr-only" id="lb-main-heading">Achievement Leaderboard</h2>

      {/* --------------------------------------------------- summary cards */}
      <div className="lb-stat-grid">
        <div className="lb-stat-card" style={{ '--lb-accent': '#2563EB', '--lb-icon-bg': '#EFF6FF' } as React.CSSProperties}>
          <span className="lb-stat-icon" aria-hidden="true">
            <Users size={20} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="lb-stat-value">{data.totalStudents}</div>
            <div className="lb-stat-label">Total students</div>
            <div className="lb-stat-foot">{data.scopeLabel} scope</div>
          </div>
        </div>

        <div className="lb-stat-card" style={{ '--lb-accent': '#10B981', '--lb-icon-bg': '#ECFDF5' } as React.CSSProperties}>
          <span className="lb-stat-icon" aria-hidden="true">
            <Award size={20} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="lb-stat-value">{data.verifiedAchievements}</div>
            <div className="lb-stat-label">Verified achievements</div>
            <div className="lb-stat-foot">Approved rows only</div>
          </div>
        </div>

        <div className="lb-stat-card" style={{ '--lb-accent': '#F59E0B', '--lb-icon-bg': '#FFFBEB' } as React.CSSProperties}>
          <span className="lb-stat-icon" aria-hidden="true">
            <Target size={20} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="lb-stat-value">{totalPointsAwarded}</div>
            <div className="lb-stat-label">Total points awarded</div>
            <div className="lb-stat-foot">
              {scorers.length} {scorers.length === 1 ? 'scorer' : 'scorers'} on the board
            </div>
          </div>
        </div>

        <div className="lb-stat-card" style={{ '--lb-accent': '#D97706', '--lb-icon-bg': '#FEF3C7' } as React.CSSProperties}>
          <span className="lb-stat-icon" aria-hidden="true">
            <Crown size={20} />
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="lb-stat-value lb-stat-value--name">
              {podium[0] ? podium[0].fullName || podium[0].registerNumber : 'TOP PERFORMER'}
            </div>
            <div className="lb-stat-label">Top performer</div>
            <div className="lb-stat-foot">
              {podium[0]
                ? `${podium[0].totalPoints} pts - ${podium[0].departmentName || 'department n/a'}`
                : 'Awaiting verified points'}
            </div>
          </div>
        </div>
      </div>

      {/* -------------------------------------------------- current user */}
      {data.me && (
        <section className="card lb-me-card" aria-label="Your leaderboard position">
          <div className="lb-me">
            <div className="lb-me-id">
              <div className="lb-rank-circle" aria-hidden="true">
                {data.me.rank ?? '-'}
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="lb-me-kicker">Your position</div>
                <div className="lb-me-name">
                  {meEntry?.fullName || data.me.registerNumber}
                </div>
                <div className="lb-me-reg">
                  {data.me.registerNumber}
                  {meEntry?.departmentName ? ` - ${meEntry.departmentName}` : ''}
                </div>
              </div>
            </div>

            <div className="lb-me-stats">
              <div className="lb-me-stat">
                <span className="lb-me-stat-label">Your Rank</span>
                <span className="lb-me-stat-value">
                  {data.me.rank ?? '-'}
                  <span className="lb-me-stat-sub"> of {data.totalStudents}</span>
                </span>
              </div>
              <div className="lb-me-stat">
                <span className="lb-me-stat-label">Your Points</span>
                <span className="lb-me-stat-value">{data.me.totalPoints}</span>
              </div>
              <div className="lb-me-stat">
                <span className="lb-me-stat-label">Your Achievements</span>
                <span className="lb-me-stat-value">{data.me.achievementCount}</span>
              </div>
            </div>

            {leaderPoints > 0 && (
              <div className="lb-me-progress">
                <div className="lb-me-progress-head">
                  <span>Your points vs. the leader</span>
                  <span>
                    {data.me.totalPoints} / {leaderPoints}
                  </span>
                </div>
                <div
                  className="progress-track"
                  role="img"
                  aria-label={`Your ${data.me.totalPoints} verified points compared with the leader's ${leaderPoints}`}
                >
                  <div
                    className="progress-fill lb-fill--self"
                    style={{ width: `${Math.max(2, (data.me.totalPoints / leaderPoints) * 100)}%` }}
                  />
                </div>
              </div>
            )}

            {showSelfJump && (
              <div className="lb-me-jump">
                <button type="button" className="btn btn-outline btn-sm" onClick={scrollToSelf}>
                  View your row
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ------------------------------------------------------- podium */}
      {podium.length > 0 && (
        <section className="lb-royal" aria-labelledby="lb-podium-title">
          <div className="lb-section-head lb-royal-head">
            <div className="lb-royal-title-group">
              <h3 id="lb-podium-title" className="lb-section-title">
                <Trophy size={20} className="lb-title-trophy" aria-hidden="true" />
                <span>{PODIUM_TITLE[data.scope]}</span>
              </h3>
              <p className="lb-section-sub">
                Ranked by verified achievement points, exactly as the server awarded them.
              </p>
            </div>

            {showDepartmentFilter ? (
              <div className="lb-dept-selector-wrap">
                <Building2 size={16} className="lb-dept-icon" aria-hidden="true" />
                <select
                  id="lb-dept-filter"
                  className="lb-dept-select-pill"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  aria-label="Filter leaderboard by department"
                >
                  <option value="">All departments ({departmentOptions.length})</option>
                  {departmentOptions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name || d.code || 'Department'}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="lb-dept-chevron" aria-hidden="true" />
              </div>
            ) : departmentOptions.length === 1 ? (
              <div className="lb-dept-badge-pill">
                <Building2 size={16} className="lb-dept-icon" aria-hidden="true" />
                <span>{departmentOptions[0]?.name || data.scopeLabel || 'Department'}</span>
              </div>
            ) : null}
          </div>

          <div className="lb-royal-stage">
            <ol
              className={`lb-podium lb-podium--${
                podium.length === 3 ? 'three' : podium.length === 2 ? 'two' : 'one'
              }`}
            >
              {podium.map((entry, index) => {
                const tier = index === 0 ? 'first' : index === 1 ? 'second' : 'third';
                const isSelf = data.me?.studentId === entry.studentId;
                const isHighlighted = highlightStudentId
                  ? entry.studentId === highlightStudentId
                  : isSelf;
                return (
                  <li
                    key={entry.studentId}
                    className={[
                      'lb-podium-item',
                      `lb-podium-item--${tier}`,
                      isHighlighted ? 'lb-podium-item--self' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    {/* The winner's crown sits above the card in normal flow,
                        with a small intentional gap - it never overlaps the
                        card, the avatar or the rank badge. Purely decorative:
                        it carries no data and never changes the server's
                        ranking. */}
                    {tier === 'first' && (
                      <div className="lb-podium-crown" aria-hidden="true">
                        <span className="lb-podium-crown-medal">
                          <Crown size={20} />
                        </span>
                      </div>
                    )}
                    <div
                      className={[
                        'lb-podium-card',
                        `lb-podium-card--${tier}`,
                        isHighlighted ? 'lb-podium-card--self' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      {/* The rank marker is the server's own rank, verbatim. It
                          sits in the flow at the top of every card so it can
                          never collide with the avatar or a long name. */}
                      <span className={`lb-podium-rank lb-podium-rank--${tier}`}>
                        {ordinal(entry.rank)}
                      </span>
                      <div className={`lb-avatar lb-avatar--${tier}`} aria-hidden="true">
                        {initialsOf(entry.fullName, entry.registerNumber)}
                      </div>
                      <div className="lb-podium-name">
                        {nameNode(entry, 'lb-podium-name-text')}
                        {isSelf && <span className="badge badge-info lb-you-chip">You</span>}
                      </div>
                      <div className="lb-podium-reg">{entry.registerNumber}</div>
                      <div className="lb-podium-meta">
                        {entry.departmentName || 'Department n/a'}
                        {entry.batchName ? ` - ${entry.batchName}` : ''}
                      </div>
                      <div className="lb-podium-stats">
                        <div className="lb-podium-points">
                          <Trophy size={14} aria-hidden="true" style={{ color: tier === 'first' ? '#B45309' : '#64748B' }} />
                          <strong>{entry.totalPoints}</strong>{' '}
                          <span>pts</span>
                        </div>
                        <div className="lb-podium-ach">
                          <Award size={13} aria-hidden="true" />
                          {entry.achievementCount} verified{' '}
                          {entry.achievementCount === 1 ? 'achievement' : 'achievements'}
                        </div>
                      </div>
                      {entry.achievementCount > 0 && (
                        <span className="badge badge-success lb-verified-chip">
                          <ShieldCheck size={12} aria-hidden="true" />
                          Verified achievements
                        </span>
                      )}
                      <div
                        className="progress-track"
                        role="img"
                        aria-label={`${entry.totalPoints} of ${maxPoints} leader points`}
                      >
                        <div
                          className="progress-fill lb-fill--podium"
                          style={{
                            width: `${Math.max(3, (entry.totalPoints / maxPoints) * 100)}%`,
                            background: index === 0 ? 'var(--gold-500)' : 'var(--slate-400)',
                          }}
                        />
                      </div>
                    </div>
                    {/* Podium plinth: the 1st block is the tallest (centre), 2nd
                        sits on the left, 3rd on the right. */}
                    <div className={`lb-podium-step lb-podium-step--${tier}`} aria-hidden="true">
                      <span className="lb-podium-step-rank">
                        <LaurelWreathBadge rank={entry.rank} tier={tier} />
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      )}

      {/* --------------------------------------- empty: nothing verified */}
      {hasStudents && !hasVerifiedPoints && (
        <div style={{ marginBottom: '1.25rem' }}>
          <EmptyState
            icon={<Award size={28} />}
            title="No verified achievements yet"
            description="Achievements appear on this board once a mentor, HOD or administrator verifies them. Until then every student in scope stays at 0 points."
          />
        </div>
      )}

      {/* ----------------------------------------- achievement breakdown */}
      {hasVerifiedPoints && categoryTotals.length > 0 && (
        <section className="card lb-breakdown" aria-labelledby="lb-breakdown-title">
          <div className="lb-section-head">
            <div className="lb-cat-head-title">
              <h3 id="lb-breakdown-title" className="lb-section-title">
                <Sparkles size={18} className="lb-title-sparkles" aria-hidden="true" />
                Verified points by category
              </h3>
            </div>
            <p className="lb-section-sub">
              How the {totalPointsAwarded} verified points in {data.scopeLabel.toLowerCase()} scope are
              distributed across achievement categories.
            </p>
          </div>
          <ul className="lb-cat-list">
            {categoryTotals.map((c) => {
              const pct = totalPointsAwarded > 0 ? Math.round((c.points / totalPointsAwarded) * 100) : 0;
              return (
                <li key={c.category} className="lb-cat-row">
                  <div className="lb-cat-icon" aria-hidden="true">
                    {getCategoryIcon(c.category)}
                  </div>
                  <div className="lb-cat-info">
                    <span className="lb-cat-name">{c.category}</span>
                    <span className="lb-cat-count">
                      {c.count} verified {c.count === 1 ? 'achievement' : 'achievements'}
                    </span>
                  </div>
                  <div className="progress-track" aria-hidden="true">
                    <div
                      className="progress-fill lb-fill--cat"
                      style={{ width: `${Math.max(4, totalPointsAwarded > 0 ? (c.points / totalPointsAwarded) * 100 : (c.points / maxCategoryPoints) * 100)}%` }}
                    />
                  </div>
                  <div className="lb-cat-metrics">
                    <span className="lb-cat-points">{c.points} pts</span>
                    <span className="lb-cat-pct">{pct}%</span>
                  </div>
                  <ChevronRight size={18} className="lb-cat-arrow" aria-hidden="true" />
                </li>
              );
            })}
          </ul>
          <p className="lb-footnote">
            <Sparkles size={13} aria-hidden="true" />
            <span>
              Point values come from the institution's achievement point table; this view only sums the
              points the server already awarded on verification.
            </span>
          </p>
        </section>
      )}

      {/* --------------------------------------------- search + department toolbar */}
      <section className="card lb-toolbar" aria-label="Search and filter the leaderboard">
        <div className="lb-toolbar-row">
          <div className="lb-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              className="lb-search-input"
              placeholder="Search by name or register number"
              aria-label="Search the leaderboard by student name or register number"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          {filtering && (
            <button type="button" className="btn btn-outline btn-sm lb-toolbar-clear" onClick={clearFilters}>
              <X size={14} aria-hidden="true" />
              Clear
            </button>
          )}
        </div>
        <p className="lb-toolbar-note" role="status">
          {filtering ? (
            <>
              Showing {entries.length} of {data.totalStudents} students in scope. Ranks stay scope-wide -
              searching or filtering never moves anybody up or down.
            </>
          ) : (
            <>
              Search matches student names and register numbers across your authorized scope.
            </>
          )}
        </p>
      </section>

      {/* ------------------------------------------ filtered: no matches */}
      {filtering && entries.length === 0 && (
        <EmptyState
          icon={<Search size={40} aria-hidden="true" />}
          title="No students match"
          description={`No student in your ${data.scopeLabel.toLowerCase()} scope matches the current search or department filter. The scope totals above are unchanged.`}
          action={
            <button type="button" className="btn btn-secondary" onClick={clearFilters}>
              Clear search and filters
            </button>
          }
        />
      )}

      {/* ------------------------------------ certificates + verification */}
      {certificateCategories.length > 0 && (
        <section className="card lb-cert" aria-labelledby="lb-cert-title">
          <div className="lb-section-head">
            <h3 id="lb-cert-title" className="lb-section-title">
              <ShieldCheck size={17} aria-hidden="true" />
              Certificates &amp; verification
            </h3>
            <p className="lb-section-sub">
              Document and achievement records in the current view. Only Approved achievement rows ever
              award leaderboard points; certificates are counted, never scored.
            </p>
          </div>

          {verificationSummary && (
            <ul className="lb-verif-strip" aria-label="Verification status summary">
              <li className="lb-verif-item lb-verif-item--verified">
                <CheckCircle2 size={15} aria-hidden="true" />
                <strong>{verificationSummary.achievements.approved}</strong>{' '}
                <span>
                  verified achievements - {verificationSummary.achievements.approvedPoints} pts
                </span>
              </li>
              <li className="lb-verif-item lb-verif-item--pending">
                <Clock size={15} aria-hidden="true" />
                <strong>{verificationSummary.achievements.pending}</strong>{' '}
                <span>pending verification</span>
              </li>
              <li className="lb-verif-item lb-verif-item--rejected">
                <XCircle size={15} aria-hidden="true" />
                <strong>{verificationSummary.achievements.rejected}</strong>{' '}
                <span>rejected - 0 pts</span>
              </li>
              {verificationSummary.achievements.duplicatesIgnored > 0 && (
                <li className="lb-verif-item lb-verif-item--dup">
                  <Info size={15} aria-hidden="true" />
                  <strong>{verificationSummary.achievements.duplicatesIgnored}</strong>{' '}
                  <span>
                    duplicate {verificationSummary.achievements.duplicatesIgnored === 1 ? 'record' : 'records'}{' '}
                    ignored (counted once)
                  </span>
                </li>
              )}
              <li className="lb-verif-item">
                <Award size={15} aria-hidden="true" />
                <strong>
                  {verificationSummary.certificates.verified}/{verificationSummary.certificates.total}
                </strong>{' '}
                <span>
                  certificates verified (
                  {verificationSummary.certificates.pending} pending,{' '}
                  {verificationSummary.certificates.rejected} rejected)
                </span>
              </li>
            </ul>
          )}

          <ul className="lb-cert-list">
            {certificateCategories.map((c) => (
              <li key={c.key} className="lb-cert-row">
                <div className="lb-cert-head">
                  <span className="lb-cert-name">{c.label}</span>
                  <span className="lb-cert-total">
                    {c.certificates.total === 0
                      ? 'No certificates yet'
                      : `${c.certificates.total} ${c.certificates.total === 1 ? 'certificate' : 'certificates'}`}
                  </span>
                </div>
                <div className="lb-cert-counts">
                  <span className="lb-cert-count lb-cert-count--verified">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    {c.certificates.verified} verified
                  </span>
                  <span className="lb-cert-count lb-cert-count--pending">
                    <Clock size={12} aria-hidden="true" />
                    {c.certificates.pending} pending
                  </span>
                  <span className="lb-cert-count lb-cert-count--rejected">
                    <XCircle size={12} aria-hidden="true" />
                    {c.certificates.rejected} rejected
                  </span>
                </div>
                <div className="lb-cert-ach">
                  {c.achievements ? (
                    <>
                      <Target size={13} aria-hidden="true" />
                      <span>
                        {c.achievements.verified} verified{' '}
                        {c.achievements.verified === 1 ? 'achievement' : 'achievements'} -{' '}
                        {c.achievements.verifiedPoints} pts
                        {c.achievements.pending > 0 && ` - ${c.achievements.pending} pending`}
                        {c.achievements.rejected > 0 && ` - ${c.achievements.rejected} rejected`}
                      </span>
                    </>
                  ) : (
                    <span className="lb-cert-ach--none">
                      No dedicated achievement category exists for this view - certificates only.
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="lb-footnote">
            <Info size={13} aria-hidden="true" />
            <span>
              Buckets mirror the certificate categories stored in the system. Pending and rejected records
              are shown for transparency and always contribute 0 points.
            </span>
          </p>
        </section>
      )}

      {/* ------------------------------------------------- full ranking */}
      {!hasStudents ? (
        <EmptyState
          icon={<Trophy size={28} />}
          title="No students in scope"
          description="Once students are active in your scope, the leaderboard builds itself from verified achievement points only."
        />
      ) : (
        <section className="lb-table" aria-labelledby="lb-ranking-title">
          <div className="lb-section-head">
            <h3 id="lb-ranking-title" className="lb-section-title">
              <Users size={17} aria-hidden="true" />
              Full ranking
            </h3>
            <p className="lb-section-sub">
              {filtering
                ? `Showing ${entries.length} of ${data.totalStudents} ${data.totalStudents === 1 ? 'student' : 'students'} in scope - ranks stay scope-wide.`
                : hasVerifiedPoints
                  ? `All ${data.totalStudents} ${data.totalStudents === 1 ? 'student' : 'students'} in scope, ranked by verified points.`
                  : 'No verified points yet - every student in scope is listed at 0 points.'}
            </p>
          </div>
          <div className="card lb-table-card">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col" className="lb-c-rank">
                      Rank
                    </th>
                    <th scope="col" className="lb-c-student">
                      Student
                    </th>
                    <th scope="col" className="lb-c-dept">
                      Department
                    </th>
                    <th scope="col" className="lb-c-year">
                      Year
                    </th>
                    <th scope="col" className="lb-c-ach">
                      Achievements
                    </th>
                    <th scope="col" className="lb-c-points">
                      Points
                    </th>
                    <th scope="col" className="lb-c-level">
                      Level
                    </th>
                    <th scope="col" className="lb-c-score">
                      Score
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => {
                    const isSelf = data.me?.studentId === entry.studentId;
                    const isHighlighted = highlightStudentId
                      ? entry.studentId === highlightStudentId
                      : isSelf;
                    const level = levelFor(entry);
                    // Podium rows mirror podium eligibility: any student with a
                    // verified achievement inside the top ranks (Step 6).
                    const podiumRow = entry.achievementCount > 0 && entry.rank <= 3;
                    const rowClass = [
                      'lb-row',
                      podiumRow ? `lb-row--${entry.rank}` : '',
                      isHighlighted ? 'lb-row--self' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <tr
                        key={entry.studentId}
                        id={isSelf ? 'lb-self-row' : undefined}
                        className={rowClass}
                        tabIndex={isSelf ? -1 : undefined}
                        aria-current={isHighlighted ? 'true' : undefined}
                      >
                        <td className="lb-c-rank">
                          <span className={`lb-rank-chip lb-rank-chip--${podiumRow ? entry.rank : 'n'}`}>
                            {podiumRow && rankIcon(entry.rank)}
                            <span>{entry.rank}</span>
                          </span>
                        </td>
                        <td className="lb-c-student" data-label="Student">
                          <div className="lb-cell-student">
                            <span className="lb-cell-name">{nameNode(entry, 'lb-cell-name-inner')}</span>
                            <span className="lb-cell-reg">
                              {entry.registerNumber}
                              {isSelf && <span className="badge badge-info lb-you-chip">You</span>}
                            </span>
                          </div>
                        </td>
                        <td className="lb-c-dept" data-label="Department">
                          {entry.departmentName || '-'}
                        </td>
                        <td className="lb-c-year" data-label="Year">
                          {entry.year || '-'}
                        </td>
                        <td className="lb-c-ach" data-label="Achievements">
                          {entry.achievementCount}
                        </td>
                        <td className="lb-c-points" data-label="Points">
                          {entry.totalPoints}
                        </td>
                        <td className="lb-c-level" data-label="Level">
                          <span className={`lb-level ${level.className}`}>{level.label}</span>
                        </td>
                        <td className="lb-c-score">
                          <div
                            className="progress-track"
                            role="img"
                            aria-label={`${entry.totalPoints} of ${maxPoints} leader points`}
                          >
                            <div
                              className="progress-fill"
                              style={{
                                width: `${Math.max(3, (entry.totalPoints / maxPoints) * 100)}%`,
                                background: rankFill(entry),
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="lb-footnote">
              <Sparkles size={13} aria-hidden="true" />
              <span>
                Ranking: total verified points DESC, then verified count DESC, then register number ASC.
                Points are server-awarded on verification only.
              </span>
            </p>
          </div>
        </section>
      )}
    </div>
  );
};
