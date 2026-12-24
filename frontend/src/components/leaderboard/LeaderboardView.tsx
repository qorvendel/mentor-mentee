import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  Crown,
  GraduationCap,
  Info,
  Layers,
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
 * Shared, read-only Achievement Leaderboard (presentation layer only).
 *
 * Renders strictly what `GET /api/leaderboard` returns: scope label, caller's
 * own rank (for students), Top-3 podium, category point breakdown, full
 * ranking table with search/department filtering/pagination, and certificate /
 * verification counts. All ranking, tie-breaking, point calculation, and
 * department scoping stay strictly server-side.
 */

type ScopeKey = LeaderboardResponse['scope'];
type PodiumTier = 'first' | 'second' | 'third';
type CategoryTone = 'blue' | 'terracotta' | 'indigo' | 'rose' | 'emerald' | 'teal' | 'amber';

const PAGE_SIZE = 10;

const SCOPE_ICON: Record<ScopeKey, React.ReactNode> = {
  COLLEGE: <University size={14} aria-hidden="true" />,
  DEPARTMENT: <Building2 size={14} aria-hidden="true" />,
  MENTEES: <GraduationCap size={14} aria-hidden="true" />,
};

const PODIUM_TITLE: Record<ScopeKey, string> = {
  COLLEGE: 'Top Performers',
  DEPARTMENT: 'Department Top Performers',
  MENTEES: 'Mentee Top Performers',
};

const initialsOf = (name: string, fallback: string) => {
  const src = (name || fallback || '').trim();
  if (!src) return '?';
  const parts = src.split(/\s+/);
  const first = parts[0]?.charAt(0) ?? '';
  const second = parts.length > 1 ? parts[1]?.charAt(0) ?? '' : '';
  return (first + second).toUpperCase() || '?';
};

const categoryVisual = (category: string): { icon: React.ReactNode; tone: CategoryTone; shortLabel: string } => {
  const cat = (category || '').toLowerCase();
  if (cat.includes('workshop')) {
    return { icon: <Users size={19} aria-hidden="true" />, tone: 'blue', shortLabel: category };
  }
  if (cat.includes('symposium') || cat.includes('paper') || cat.includes('seminar')) {
    return { icon: <BookOpen size={19} aria-hidden="true" />, tone: 'terracotta', shortLabel: category };
  }
  if (cat.includes('hackathon')) {
    return { icon: <Code2 size={19} aria-hidden="true" />, tone: 'indigo', shortLabel: category };
  }
  if (cat.includes('certif')) {
    return { icon: <Award size={19} aria-hidden="true" />, tone: 'rose', shortLabel: category };
  }
  if (cat.includes('compet') || cat.includes('event')) {
    return { icon: <Medal size={19} aria-hidden="true" />, tone: 'emerald', shortLabel: category };
  }
  if (cat.includes('project')) {
    return { icon: <Target size={19} aria-hidden="true" />, tone: 'teal', shortLabel: category };
  }
  return { icon: <Trophy size={19} aria-hidden="true" />, tone: 'amber', shortLabel: category };
};

/** Decorative laurel leaves flanking the HTML rank numeral inside each plinth or rank medallion. */
const LaurelWing: React.FC<{ side: 'left' | 'right'; className?: string }> = ({ side, className }) => (
  <svg
    width="18"
    height="22"
    viewBox="0 0 18 22"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <g transform={side === 'right' ? 'translate(18,0) scale(-1,1)' : undefined}>
      <path d="M13 19C9.5 16.5 7 12.2 8 5.5" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <path d="M11 17C8.2 16.8 5.8 15.5 5.2 13.7C4.8 12.1 6.3 12.5 8.8 14" fill="currentColor" opacity="0.95" />
      <path d="M8.8 13C6.2 12.2 4.3 10.4 4.3 8.6C4.3 6.9 5.9 7.7 7.9 9.5" fill="currentColor" opacity="0.95" />
      <path d="M7.9 8.5C5.9 7.2 4.8 5 5.4 3.5C6 2.1 7.6 3.1 8.5 5.4" fill="currentColor" opacity="0.95" />
      <path d="M8.5 5C7.6 3.2 7.7 1.2 8.8 0.5C9.7 0 10.2 1.2 10.1 3.3" fill="currentColor" opacity="0.95" />
    </g>
  </svg>
);

const PodiumTopBadge: React.FC<{ tier: PodiumTier; rank: number }> = ({ tier, rank }) => {
  if (tier === 'first') {
    return (
      <div className="lb-podium-crown" aria-hidden="true">
        <LaurelWing side="left" className="lb-crown-laurel lb-crown-laurel--left" />
        <span className="lb-crown-emblem">
          <Crown size={22} />
        </span>
        <LaurelWing side="right" className="lb-crown-laurel lb-crown-laurel--right" />
      </div>
    );
  }
  return (
    <div className={`lb-podium-orb lb-podium-orb--${tier}`} aria-hidden="true">
      {rank}
    </div>
  );
};

/* ------------------------------------------------------------------ loading */

const LeaderboardSkeleton: React.FC = () => (
  <div className="lb-root" aria-hidden="true">
    <Skeleton height="108px" borderRadius="16px" />
    <div className="lb-top-strip">
      <Skeleton height="64px" borderRadius="14px" />
      <Skeleton height="64px" width="230px" borderRadius="14px" />
    </div>
    <div className="lb-royal card" style={{ padding: '1.5rem' }}>
      <Skeleton height="28px" width="220px" borderRadius="8px" />
      <div className="lb-podium lb-podium--three" style={{ marginTop: '1.5rem' }}>
        <Skeleton height="240px" borderRadius="16px" />
        <Skeleton height="280px" borderRadius="16px" />
        <Skeleton height="225px" borderRadius="16px" />
      </div>
    </div>
    <div className="card" style={{ padding: '1.25rem' }}>
      <Skeleton height="120px" borderRadius="12px" />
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

  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [department, setDepartment] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const pendingScrollSelfRef = useRef(false);

  const load = useCallback(async (params?: { q?: string; department?: string; page?: number; limit?: number }) => {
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
  }, []);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === query) return;
    const t = setTimeout(() => setQuery(trimmed), 300);
    return () => clearTimeout(t);
  }, [searchInput, query]);

  const prevFilterRef = useRef({ query, department });
  useEffect(() => {
    const changedFilter =
      prevFilterRef.current.query !== query || prevFilterRef.current.department !== department;
    if (changedFilter) {
      prevFilterRef.current = { query, department };
      if (currentPage !== 1) {
        setCurrentPage(1);
        return;
      }
    }
    void load({
      q: query || undefined,
      department: department || undefined,
      page: currentPage,
      limit: PAGE_SIZE,
    });
  }, [load, query, department, currentPage]);

  const entries: LeaderboardEntry[] = data?.entries ?? [];
  const serverSummary = data?.summary;
  const serverPagination = data?.pagination;

  const derived = useMemo(() => {
    if (serverSummary) {
      return {
        totalPointsAwarded: serverSummary.totalPointsAwarded,
        scorersCount: serverSummary.scorersCount,
        podium: serverSummary.podium,
        leaderPoints: serverSummary.leaderPoints,
        hasStudents: (serverPagination?.total ?? entries.length) > 0,
        hasVerifiedPoints: (data?.verifiedAchievements ?? 0) > 0,
        categoryTotals: serverSummary.categoryTotals,
        meIndex: serverSummary.meIndex,
        meEntry: serverSummary.meEntry,
      };
    }

    const totalPointsAwarded = entries.reduce((sum, e) => sum + (Number(e.totalPoints) || 0), 0);
    const scorers = entries.filter((e) => e.totalPoints > 0);
    const podium = entries.filter((e) => e.achievementCount > 0).slice(0, 3);
    const leaderPoints = podium[0]?.totalPoints ?? 0;
    const hasStudents = entries.length > 0;
    const hasVerifiedPoints = (data?.verifiedAchievements ?? 0) > 0;

    // Collect categories strictly from the server's entry `categoryPoints` keys.
    const catIndex = new Map<string, { category: string; points: number; count: number; order: number }>();
    let orderSeq = 0;
    for (const e of entries) {
      for (const [cat, pts] of Object.entries(e.categoryPoints ?? {})) {
        let row = catIndex.get(cat);
        if (!row) {
          row = { category: cat, points: 0, count: 0, order: orderSeq++ };
          catIndex.set(cat, row);
        }
        row.points += Number(pts) || 0;
        row.count += Number(e.categoryCounts?.[cat]) || 0;
      }
    }
    const categoryTotals = [...catIndex.values()]
      .filter((c) => c.category !== 'Saturday Meeting Attendance' || c.points > 0 || c.count > 0)
      .sort((a, b) => b.points - a.points || b.count - a.count || a.order - b.order);

    const meIndex = data?.me
      ? entries.findIndex((e) => e.studentId === data.me!.studentId)
      : -1;
    const meEntry = meIndex >= 0 ? entries[meIndex] : null;

    return {
      totalPointsAwarded,
      scorersCount: scorers.length,
      podium,
      leaderPoints,
      hasStudents,
      hasVerifiedPoints,
      categoryTotals,
      meIndex,
      meEntry,
    };
  }, [data, entries, serverSummary, serverPagination]);

  const totalMatched = serverPagination?.total ?? entries.length;
  const totalPages = serverPagination?.pages ?? Math.max(1, Math.ceil(totalMatched / PAGE_SIZE));
  const safePage = serverPagination ? Math.min(serverPagination.page, totalPages) : Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pageEntries = serverPagination ? entries : entries.slice(pageStart, pageStart + PAGE_SIZE);

  // When a student triggers "Jump to Your Row", switch page first and scroll once the row is mounted.
  useEffect(() => {
    if (!pendingScrollSelfRef.current) return;
    const node = document.getElementById('lb-self-row');
    if (!node) return;
    pendingScrollSelfRef.current = false;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    node.focus({ preventScroll: true });
  }, [safePage, entries]);

  if (error) {
    return (
      <div className="card" role="alert">
        <div className="card-body" style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
          <AlertTriangle size={20} color="var(--danger-600)" aria-hidden="true" style={{ marginTop: 2, flexShrink: 0 }} />
          <div>
            <p style={{ color: 'var(--tone-danger-fg)', fontWeight: 700, margin: '0 0 0.75rem' }}>{error}</p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void load({ q: query || undefined, department: department || undefined, page: safePage, limit: PAGE_SIZE })}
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
    scorersCount,
    podium,
    leaderPoints,
    hasStudents,
    hasVerifiedPoints,
    categoryTotals,
    meIndex,
    meEntry,
  } = derived;

  const departmentOptions: LeaderboardDepartmentOption[] = data.availableDepartments ?? [];
  const certificateCategories: LeaderboardCertificateCategory[] = data.certificateCategories ?? [];
  const verificationSummary: LeaderboardVerificationSummary | undefined = data.verificationSummary;
  const filtering = Boolean(query || department);
  const showDepartmentFilter = departmentOptions.length > 1;
  const selectedDeptObj = department
    ? departmentOptions.find((d) => d.id === department || d.code === department)
    : null;
  const tableScopeHeading = selectedDeptObj?.name
    || (data.scope === 'COLLEGE' ? 'All Departments' : data.scopeLabel);

  const clearFilters = () => {
    setSearchInput('');
    setQuery('');
    setDepartment('');
    setCurrentPage(1);
  };

  const scrollToTable = () => {
    const node = document.getElementById('lb-full-ranking');
    if (!node) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  const scrollToSelf = () => {
    if (meIndex < 0) return;
    const targetPage = Math.floor(meIndex / PAGE_SIZE) + 1;
    pendingScrollSelfRef.current = true;
    if (targetPage !== safePage) {
      setCurrentPage(targetPage);
    } else {
      const node = document.getElementById('lb-self-row');
      if (node) {
        pendingScrollSelfRef.current = false;
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
        node.focus({ preventScroll: true });
      }
    }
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

  const showSelfJump = meIndex >= 0 && (data.me?.rank == null || data.me.rank > 3 || safePage > 1);
  const leaderProgressPct = leaderPoints > 0 && data.me
    ? Math.min(100, Math.max(data.me.totalPoints > 0 ? 4 : 0, (data.me.totalPoints / leaderPoints) * 100))
    : 0;
  const staffScorerPct = data.totalStudents > 0
    ? Math.min(100, Math.max(scorersCount > 0 ? 4 : 0, (scorersCount / data.totalStudents) * 100))
    : 0;

  return (
    <div className="lb-root">
      {/* ---------------------------------------------------- 1. Navy & Gold Banner */}
      <header className="lb-banner" aria-labelledby="lb-main-heading">
        {/* Decorative right-hand champagne gold ribbon wave */}
        <svg
          className="lb-banner-wave"
          viewBox="0 0 420 120"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M0,120 C120,108 250,74 420,8 L420,120 Z"
            fill="rgba(212, 175, 55, 0.14)"
          />
          <path
            d="M60,120 C190,102 300,66 420,24 L420,44 C310,82 205,112 95,120 Z"
            fill="rgba(245, 200, 75, 0.65)"
          />
        </svg>

        <div className="lb-banner-content">
          <div className="lb-banner-emblem" aria-hidden="true">
            <Trophy size={26} />
          </div>
          <div className="lb-banner-text">
            <h1 id="lb-main-heading" className="lb-banner-title">
              Achievement Leaderboard
            </h1>
            <p className="lb-banner-sub">
              Recognizing student achievements, verified contributions and campus engagement.
            </p>
          </div>
        </div>

        <div className="lb-banner-meta">
          <span className="lb-banner-scope">
            {SCOPE_ICON[data.scope]}
            <span>{data.scopeLabel}</span>
          </span>
        </div>
      </header>

      {/* -------------------------------------- 2. Progress vs Leader + Dept Pill */}
      <div className="lb-top-strip">
        {data.me ? (
          <section className="card lb-leader-bar-card" aria-label="Your leaderboard position">
            <div className="lb-leader-bar-head">
              <span className="lb-leader-bar-title">
                <BarChart3 size={16} aria-hidden="true" />
                <span>Your points vs. the leader</span>
                {data.me.rank != null && (
                  <span className="lb-my-rank-pill">
                    Rank #{data.me.rank} of {data.totalStudents}
                  </span>
                )}
              </span>
              <span className="lb-leader-bar-ratio">
                <strong>{data.me.totalPoints}</strong> / {leaderPoints}
              </span>
            </div>
            <div
              className="lb-leader-track"
              role="img"
              aria-label={`Your ${data.me.totalPoints} verified points compared with the leader's ${leaderPoints}`}
            >
              <div
                className="lb-leader-fill"
                style={{ width: `${leaderProgressPct}%` }}
              />
            </div>
          </section>
        ) : (
          <section className="card lb-leader-bar-card" aria-label="Scope achievement summary">
            <div className="lb-leader-bar-head">
              <span className="lb-leader-bar-title">
                <BarChart3 size={16} aria-hidden="true" />
                <span>
                  {data.totalStudents} {data.totalStudents === 1 ? 'Student' : 'Students'} ·{' '}
                  {data.verifiedAchievements} Verified · {totalPointsAwarded} Total Pts
                </span>
              </span>
              <span className="lb-leader-bar-ratio">
                <strong>{scorersCount}</strong> / {data.totalStudents} active
              </span>
            </div>
            <div
              className="lb-leader-track"
              role="img"
              aria-label={`${scorersCount} of ${data.totalStudents} students with verified points`}
            >
              <div
                className="lb-leader-fill"
                style={{ width: `${staffScorerPct}%` }}
              />
            </div>
          </section>
        )}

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
              <option value="">All Departments ({departmentOptions.length})</option>
              {departmentOptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name || d.code || 'Department'}
                </option>
              ))}
            </select>
            <ChevronDown size={15} className="lb-dept-chevron" aria-hidden="true" />
          </div>
        ) : departmentOptions.length === 1 ? (
          <div className="lb-dept-badge-pill">
            <Building2 size={16} className="lb-dept-icon" aria-hidden="true" />
            <span>{departmentOptions[0]?.name || data.scopeLabel || 'Department'}</span>
          </div>
        ) : null}
      </div>

      {/* -------------------------------------------------- 3. Top Performers Podium */}
      {podium.length > 0 && (
        <section className="card lb-royal" aria-labelledby="lb-podium-title">
          <div className="lb-royal-head">
            <div className="lb-royal-title-group">
              <h2 id="lb-podium-title" className="lb-section-title">
                <Trophy size={20} className="lb-title-trophy" aria-hidden="true" />
                <span>{PODIUM_TITLE[data.scope]}</span>
              </h2>
              <p className="lb-section-sub">
                Ranked by verified achievement points, exactly as the server awarded them.
              </p>
            </div>
            <div className="lb-royal-actions">
              {showSelfJump && meEntry && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm lb-jump-btn"
                  onClick={scrollToSelf}
                >
                  Jump to Your Row
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline btn-sm lb-view-full-btn"
                onClick={scrollToTable}
              >
                <span>View Full Leaderboard</span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="lb-royal-stage">
            {/* Subtle celebratory laurel + sparkle side accents */}
            <svg className="lb-stage-ornament lb-stage-ornament--left" viewBox="0 0 120 180" fill="none" aria-hidden="true">
              <path d="M22,155 C12,130 14,98 30,72" stroke="rgba(212,175,55,0.34)" strokeWidth="2" strokeLinecap="round" />
              <ellipse cx="18" cy="136" rx="10" ry="5" transform="rotate(-24 18 136)" fill="rgba(212,175,55,0.22)" />
              <ellipse cx="16" cy="116" rx="11" ry="5.5" transform="rotate(-14 16 116)" fill="rgba(212,175,55,0.22)" />
              <ellipse cx="22" cy="96" rx="10" ry="5" transform="rotate(-6 22 96)" fill="rgba(212,175,55,0.2)" />
              <polygon points="44,32 47,40 55,43 47,46 44,54 41,46 33,43 41,40" fill="rgba(212,175,55,0.38)" />
              <circle cx="72" cy="70" r="3" fill="rgba(212,175,55,0.35)" />
            </svg>
            <svg className="lb-stage-ornament lb-stage-ornament--right" viewBox="0 0 120 180" fill="none" aria-hidden="true">
              <path d="M98,155 C108,130 106,98 90,72" stroke="rgba(212,175,55,0.34)" strokeWidth="2" strokeLinecap="round" />
              <ellipse cx="102" cy="136" rx="10" ry="5" transform="rotate(24 102 136)" fill="rgba(212,175,55,0.22)" />
              <ellipse cx="104" cy="116" rx="11" ry="5.5" transform="rotate(14 104 116)" fill="rgba(212,175,55,0.22)" />
              <ellipse cx="98" cy="96" rx="10" ry="5" transform="rotate(6 98 96)" fill="rgba(212,175,55,0.2)" />
              <polygon points="74,36 77,44 85,47 77,50 74,58 71,50 63,47 71,44" fill="rgba(212,175,55,0.38)" />
              <circle cx="48" cy="68" r="3" fill="rgba(212,175,55,0.35)" />
            </svg>

            <ol
              className={`lb-podium lb-podium--${
                podium.length === 3 ? 'three' : podium.length === 2 ? 'two' : 'one'
              }`}
            >
              {podium.map((entry, index) => {
                const tier: PodiumTier = index === 0 ? 'first' : index === 1 ? 'second' : 'third';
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
                    <div className="lb-podium-headpiece">
                      <PodiumTopBadge tier={tier} rank={entry.rank} />
                      <div className={`lb-avatar lb-avatar--${tier}`} aria-hidden="true">
                        {initialsOf(entry.fullName, entry.registerNumber)}
                      </div>
                    </div>

                    <div
                      className={[
                        'lb-podium-card',
                        `lb-podium-card--${tier}`,
                        isHighlighted ? 'lb-podium-card--self' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      <div className="lb-podium-name">
                        {nameNode(entry, 'lb-podium-name-text')}
                        {isSelf && <span className="lb-you-pill">You</span>}
                      </div>
                      <div className="lb-podium-reg">{entry.registerNumber}</div>
                      <div className="lb-podium-meta">
                        <span>{entry.departmentName || 'Department n/a'}</span>
                        {entry.batchName && (
                          <span className="lb-podium-batch"> · Batch {entry.batchName}</span>
                        )}
                      </div>

                      <div className="lb-podium-stats">
                        <span className={`lb-podium-stat-pts lb-podium-stat-pts--${tier}`}>
                          <Trophy size={14} aria-hidden="true" />
                          <strong>{entry.totalPoints}</strong>
                          <span>PTS</span>
                        </span>
                        <span className="lb-podium-stat-ach">
                          <CheckCircle2 size={14} aria-hidden="true" />
                          <span>{entry.achievementCount} Verified</span>
                        </span>
                      </div>
                    </div>

                    <div className={`lb-podium-step lb-podium-step--${tier}`} aria-hidden="true">
                      <span className={`lb-step-plaque lb-step-plaque--${tier}`}>
                        {tier === 'first' && <LaurelWing side="left" className="lb-step-leaf" />}
                        <span className="lb-step-num">{entry.rank}</span>
                        {tier === 'first' && <LaurelWing side="right" className="lb-step-leaf" />}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      )}

      {/* -------------------------------------- Empty state when 0 verified */}
      {hasStudents && !hasVerifiedPoints && (
        <EmptyState
          icon={<Award size={28} />}
          title="No verified achievements yet"
          description="Achievements appear on this board once a mentor, HOD or administrator verifies them. Until then every student in scope stays at 0 points."
        />
      )}

      {/* ---------------------------------- 4. Verified Points by Category */}
      {hasVerifiedPoints && categoryTotals.length > 0 && (
        <section className="card lb-breakdown" aria-labelledby="lb-breakdown-title">
          <div className="lb-section-head">
            <h2 id="lb-breakdown-title" className="lb-section-title">
              <Layers size={19} className="lb-title-trophy" aria-hidden="true" />
              <span>Verified Points by Category</span>
            </h2>
            <p className="lb-section-sub">
              How the {totalPointsAwarded} verified points in {data.scopeLabel.toLowerCase()} scope are
              distributed across achievement categories.
            </p>
          </div>

          <div className="lb-cat-grid">
            {categoryTotals.map((c, idx) => {
              const pct = totalPointsAwarded > 0 ? Math.round((c.points / totalPointsAwarded) * 100) : 0;
              const vis = categoryVisual(c.category);
              const isActive = c.points > 0;
              const isTop = idx === 0 && isActive;
              return (
                <article
                  key={c.category}
                  className={`lb-cat-card${isTop ? ' lb-cat-card--top' : ''}`}
                >
                  <div className="lb-cat-card-top">
                    <span className={`lb-cat-icon lb-cat-icon--${vis.tone}`} aria-hidden="true">
                      {vis.icon}
                    </span>
                    <div className="lb-cat-info">
                      <h3 className="lb-cat-name" title={c.category}>
                        {vis.shortLabel}
                      </h3>
                      <span className="lb-cat-count">
                        {c.count} {c.count === 1 ? 'Achievement' : 'Achievements'}
                      </span>
                    </div>
                  </div>

                  <div className="lb-cat-card-metrics">
                    <span className="lb-cat-points">{c.points} pts</span>
                    <span className="lb-cat-pct">{pct}%</span>
                  </div>

                  <div
                    className="lb-cat-track"
                    role="img"
                    aria-label={`${c.category}: ${c.points} points, ${pct}% of total`}
                  >
                    <div
                      className={`lb-cat-fill${isActive ? ' lb-cat-fill--active' : ''}`}
                      style={{ width: `${pct > 0 ? Math.max(6, pct) : 0}%` }}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* ----------------------------------------- 5. Full Ranking Table */}
      <section id="lb-full-ranking" className="card lb-table-card" aria-labelledby="lb-ranking-title">
        <div className="lb-table-headbar">
          <div className="lb-table-title-wrap">
            <h2 id="lb-ranking-title" className="lb-section-title">
              <Users size={19} className="lb-title-trophy" aria-hidden="true" />
              <span>Leaderboard – {tableScopeHeading}</span>
            </h2>
            <p className="lb-section-sub" role="status">
              {filtering
                ? `Showing ${totalMatched} of ${data.totalStudents} students in scope — ranks stay scope-wide.`
                : hasVerifiedPoints
                  ? `Showing ${totalMatched} ${totalMatched === 1 ? 'student' : 'students'} ranked by server-verified points.`
                  : 'No verified points yet — every student in scope is listed at 0 points.'}
            </p>
          </div>

          <div className="lb-table-controls">
            <div className="lb-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                className="lb-search-input"
                placeholder="Search student by name or register no..."
                aria-label="Search the leaderboard by student name or register number"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
            {filtering && (
              <button
                type="button"
                className="btn btn-outline btn-sm lb-toolbar-clear"
                onClick={clearFilters}
              >
                <X size={14} aria-hidden="true" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {!hasStudents ? (
          filtering ? (
            <EmptyState
              icon={<Search size={36} aria-hidden="true" />}
              title="No students match"
              description={`No student in your ${data.scopeLabel.toLowerCase()} scope matches the current search or department filter. Scope totals remain unchanged.`}
              action={
                <button type="button" className="btn btn-secondary" onClick={clearFilters}>
                  Clear search and filters
                </button>
              }
            />
          ) : (
            <EmptyState
              icon={<Trophy size={28} />}
              title="No students in scope"
              description="Once students are active in your scope, the leaderboard builds itself from verified achievement points only."
            />
          )
        ) : (
          <>
            <div className="table-responsive lb-table-wrap">
              <table className="table lb-ranking-table">
                <thead>
                  <tr>
                    <th scope="col" className="lb-c-rank">#</th>
                    <th scope="col" className="lb-c-student">Student</th>
                    <th scope="col" className="lb-c-dept">Department</th>
                    <th scope="col" className="lb-c-batch">Batch</th>
                    <th scope="col" className="lb-c-points">Verified Points</th>
                    <th scope="col" className="lb-c-ach">Achievements</th>
                  </tr>
                </thead>
                <tbody>
                  {pageEntries.map((entry) => {
                    const isSelf = data.me?.studentId === entry.studentId;
                    const isHighlighted = highlightStudentId
                      ? entry.studentId === highlightStudentId
                      : isSelf;
                    const podiumRow = entry.achievementCount > 0 && entry.rank <= 3;
                    const tier: PodiumTier | 'n' =
                      podiumRow && entry.rank === 1
                        ? 'first'
                        : podiumRow && entry.rank === 2
                          ? 'second'
                          : podiumRow && entry.rank === 3
                            ? 'third'
                            : 'n';
                    const rowClass = [
                      'lb-row',
                      podiumRow ? `lb-row--${entry.rank}` : '',
                      isHighlighted ? 'lb-row--self' : '',
                    ]
                      .filter(Boolean)
                      .join(' ');
                    const batchLabel = entry.batchName || (entry.year ? `Year ${entry.year}` : '-');

                    return (
                      <tr
                        key={entry.studentId}
                        id={isSelf ? 'lb-self-row' : undefined}
                        className={rowClass}
                        tabIndex={isSelf ? -1 : undefined}
                        aria-current={isHighlighted ? 'true' : undefined}
                      >
                        <td className="lb-c-rank" data-label="Rank">
                          {podiumRow ? (
                            <span className={`lb-rank-medal lb-rank-medal--${tier}`}>
                              <LaurelWing side="left" className="lb-rank-medal-leaf" />
                              <span className="lb-rank-medal-num">{entry.rank}</span>
                              <LaurelWing side="right" className="lb-rank-medal-leaf" />
                            </span>
                          ) : (
                            <span className="lb-rank-plain">{entry.rank}</span>
                          )}
                        </td>

                        <td className="lb-c-student" data-label="Student">
                          <div className="lb-cell-student">
                            <span className={`lb-row-avatar lb-row-avatar--${tier}`} aria-hidden="true">
                              {initialsOf(entry.fullName, entry.registerNumber)}
                            </span>
                            <div className="lb-cell-student-meta">
                              <span className="lb-cell-name-row">
                                {nameNode(entry, 'lb-cell-name-inner')}
                                {isSelf && <span className="lb-you-pill">You</span>}
                              </span>
                              <span className="lb-cell-reg">{entry.registerNumber}</span>
                            </div>
                          </div>
                        </td>

                        <td className="lb-c-dept" data-label="Department">
                          {entry.departmentName || '-'}
                        </td>

                        <td className="lb-c-batch" data-label="Batch">
                          {batchLabel}
                        </td>

                        <td className="lb-c-points" data-label="Verified Points">
                          <span className={`lb-pts-pill${entry.totalPoints > 0 ? ' lb-pts-pill--active' : ''}`}>
                            <Trophy size={13} aria-hidden="true" />
                            <span>{entry.totalPoints} pts</span>
                          </span>
                        </td>

                        <td className="lb-c-ach" data-label="Achievements">
                          <span className={`lb-ach-pill${entry.achievementCount > 0 ? ' lb-ach-pill--active' : ''}`}>
                            <CheckCircle2 size={13} aria-hidden="true" />
                            <span>{entry.achievementCount} Verified</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <nav className="lb-pagination" aria-label="Leaderboard pages">
                <span className="lb-pagination-summary">
                  Showing {pageStart + 1}–{Math.min(pageStart + pageEntries.length, totalMatched)} of{' '}
                  {totalMatched} students
                </span>
                <div className="lb-pagination-buttons">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm lb-page-btn"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage <= 1}
                    aria-label="Previous page"
                  >
                    <ChevronLeft size={14} aria-hidden="true" />
                    <span>Prev</span>
                  </button>
                  <span className="lb-page-indicator">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm lb-page-btn"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    aria-label="Next page"
                  >
                    <span>Next</span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </nav>
            )}

            <p className="lb-footnote">
              <Sparkles size={13} aria-hidden="true" />
              <span>
                Ranking: total verified points DESC, then verified count DESC, then register number ASC.
                Points are server-awarded on verification only.
              </span>
            </p>
          </>
        )}
      </section>

      {/* ------------------------- 6. Preserved Certificates & Verification Breakdown */}
      {certificateCategories.length > 0 && (
        <section className="card lb-cert" aria-labelledby="lb-cert-title">
          <div className="lb-section-head">
            <h2 id="lb-cert-title" className="lb-section-title">
              <ShieldCheck size={18} className="lb-title-trophy" aria-hidden="true" />
              <span>Certificates &amp; Verification</span>
            </h2>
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
                <span>verified achievements - {verificationSummary.achievements.approvedPoints} pts</span>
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
                  certificates verified ({verificationSummary.certificates.pending} pending,{' '}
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
    </div>
  );
};
