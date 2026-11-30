import React, { useState, useEffect } from 'react';
import { api, ApiError, type SentFacultyNotification, type MentorDashboardResponse, type MentorMenteeRow } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useFeatureFlags } from '../../context/FeatureFlagsContext';
import { MentorStudentProfileView } from '../mentor/MentorStudentProfileView';
import { StudentDetailsTab } from '../common/StudentDetailsView';
import { EmptyState } from '../../components/common/EmptyState';
import { PageHeader } from '../../components/common/PageHeader';
import { LeaderboardView } from '../../components/leaderboard/LeaderboardView';
import { Skeleton } from '../../components/common/Skeleton';
import { DashboardSkeleton, StudentsSkeleton } from '../../components/common/SkeletonLoader';
import { EarlyWarningDashboard } from '../../components/earlyWarning/EarlyWarningDashboard';
import { EarlyWarningSummary } from '../../components/earlyWarning/EarlyWarningSummary';
import { FollowUpCenter } from '../../components/followUps/FollowUpCenter';
import { GrowthPlanCenter } from '../../components/growthPlan/GrowthPlanCenter';
import { PlacementReadinessView } from '../../components/placement/PlacementReadinessView';
import { CertificateCenter } from '../../components/certificates/CertificateCenter';
import { NotificationCentre } from '../../components/notifications/NotificationCentre';
import { ExportCentre } from '../../components/reports/ExportCentre';
import { ExportDropdown } from '../../components/common/ExportDropdown';
import { MentorCopilot } from '../../components/ai/MentorCopilot';
import {
  MentorSmartOverview,
  MenteeInsightIndicators,
  MenteeWarningBadge,
} from '../../components/mentor/MentorSmartOverview';
import { getProfileCompletion } from '../../utils/profileCompletion';
import {
  ScopeFilterBar,
  type DepartmentOption,
  type ScopeSelection,
} from '../../components/common/ScopeFilterBar';
import { NetworkErrorState } from '../error/NetworkErrorState';
import { ServiceUnavailableState } from '../error/ServiceUnavailableState';
import { ServerErrorState } from '../error/ServerErrorState';
import { MentorAiBotModal } from '../../components/mentor/MentorAiBotModal';
import { Modal } from '../../components/common/Modal';
import { SaturdayEvidenceModal } from '../../components/mentor/SaturdayEvidenceModal';
import {
  Users,
  CalendarCheck2,
  AlertTriangle,
  FileText,
  Search,
  BookOpen,
  Award,
  ArrowRight,
  Clock,
  CheckCircle2,
  Sparkles,
  Download,
  Filter,
  FileCheck,
  AlertCircle,
  GraduationCap,
  Plus,
  Folder,
  FileSpreadsheet,
  Bell,
  UserCheck,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';

interface FacultyDashboardProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
}

export const FacultyDashboard: React.FC<FacultyDashboardProps> = ({ currentTab, onSelectTab }) => {
  const { user } = useAuth();
  const { fiveDomainMentoringEnabled } = useFeatureFlags();
  const [mentees, setMentees] = useState<any[]>([]);
  const [meetings, setMeetings] = useState<any[]>([]);
  const [schedule, setSchedule] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | null>(null);

  // Smart Mentor Dashboard (Step 3) — one mentor-scoped aggregate from
  // `GET /api/mentorship/dashboard`. Loaded separately from the roster so a
  // failure here degrades only the new panel, never the whole dashboard.
  const [mentorDashboard, setMentorDashboard] = useState<MentorDashboardResponse | null>(null);
  const [mentorDashboardLoading, setMentorDashboardLoading] = useState(true);
  const [mentorDashboardError, setMentorDashboardError] = useState<string | null>(null);

  // Search & Filter states (Section 8)
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDeptFilter, setSelectedDeptFilter] = useState('');
  // Department / academic-year scope sent to the students, meetings and export
  // APIs. The server still restricts rows to this mentor's own mentees.
  const [facultyScope, setFacultyScope] = useState<ScopeSelection>({
    departmentId: '',
    departmentCode: '',
    academicYear: '',
  });
  const [selectedYearFilter, setSelectedYearFilter] = useState('');
  const [selectedSectionFilter, setSelectedSectionFilter] = useState('');
  const [selectedArrearFilter, setSelectedArrearFilter] = useState<'ALL' | 'ARREARS' | 'CLEAR'>('ALL');
  const [selectedCompletionFilter, setSelectedCompletionFilter] = useState<'ALL' | 'COMPLETED' | 'INCOMPLETE'>('ALL');

  // Quick Action Modal states
  const [isAiBotOpen, setIsAiBotOpen] = useState(false);
  const [showQuickPdfModal, setShowQuickPdfModal] = useState(false);
  const [quickPdfStudentId, setQuickPdfStudentId] = useState('');
  const [showQuickCounsellingModal, setShowQuickCounsellingModal] = useState(false);
  const [quickCounsellingStudentId, setQuickCounsellingStudentId] = useState('');

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [studentInitialTab, setStudentInitialTab] = useState<StudentDetailsTab>('overview');

  // Saturday Common Meeting states (Requirement 1 & 2)
  const [showSaturdayModal, setShowSaturdayModal] = useState(false);
  const [saturdayHistory, setSaturdayHistory] = useState<any[]>([]);
  const [saturdayPendingStudents, setSaturdayPendingStudents] = useState<any[]>([]);
  const [growthPlanEnabled, setGrowthPlanEnabled] = useState(false);
  const [selectedSaturdayMeeting, setSelectedSaturdayMeeting] = useState<any | null>(null);
  const [showSaturdayDetailsModal, setShowSaturdayDetailsModal] = useState(false);

  // Department notification composer + the notices this faculty member sent.
  const [sentNotes, setSentNotes] = useState<SentFacultyNotification[]>([]);
  const [sentTotal, setSentTotal] = useState(0);
  const [sentNotesLoading, setSentNotesLoading] = useState(false);
  const [noteDetail, setNoteDetail] = useState<SentFacultyNotification | null>(null);
  const [composeTitle, setComposeTitle] = useState('');
  const [composeMessage, setComposeMessage] = useState('');
  const [sending, setSending] = useState(false);

  const toast = useToast();
  // Download Overall Mentee Data (Excel) state (Requirements 10 & 14)
  const [downloadExcelState, setDownloadExcelState] = useState<'idle' | 'generating' | 'downloading' | 'complete' | 'error'>('idle');
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportAcademicYear, setExportAcademicYear] = useState('');

  const handleDownloadOverallExcel = async (customYear?: string, format: 'xlsx' | 'csv' | 'pdf' = 'xlsx') => {
    if (downloadExcelState === 'generating' || downloadExcelState === 'downloading') return;

    if (!mentees || mentees.length === 0) {
      toast.error('No mentees are currently assigned to you.', 'Export Not Available');
      return;
    }

    try {
      setDownloadExcelState('generating');
      const timer = setTimeout(() => {
        setDownloadExcelState((prev) => (prev === 'generating' ? 'downloading' : prev));
      }, 600);

      const filename = await api.mentorship.downloadOverallMenteesUniversal({
        mentorId: user?.facultyId || '',
        ...(facultyScope.departmentId ? { departmentId: facultyScope.departmentId } : {}),
        ...(facultyScope.departmentCode ? { departmentCode: facultyScope.departmentCode } : {}),
        academicYear: customYear || exportAcademicYear || facultyScope.academicYear || undefined,
        format,
      });

      clearTimeout(timer);
      setDownloadExcelState('complete');
      toast.success(
        `Overall mentee dataset successfully generated & downloaded (${filename}).`,
        'Download Complete'
      );
      setShowExportModal(false);

      setTimeout(() => {
        setDownloadExcelState('idle');
      }, 2500);
    } catch (err: any) {
      setDownloadExcelState('error');
      console.error('Error downloading overall mentee data:', err);
      const safeMsg = err?.message || 'Unable to generate the report. Please try again.';
      toast.error(safeMsg, 'Export Error');
      setTimeout(() => {
        setDownloadExcelState('idle');
      }, 3000);
    }
  };

  const getDownloadButtonLabel = () => {
    switch (downloadExcelState) {
      case 'generating':
        return 'Generating Excel...';
      case 'downloading':
        return 'Downloading...';
      case 'complete':
        return 'Download Complete';
      default:
        return 'Download Overall Data';
    }
  };

  const loadData = async () => {
    setLoading(true);
    setLoadError(null);
    const scopeParams = {
      ...(facultyScope.departmentId ? { departmentId: facultyScope.departmentId } : {}),
      ...(facultyScope.departmentCode ? { departmentCode: facultyScope.departmentCode } : {}),
      ...(facultyScope.academicYear ? { academicYear: facultyScope.academicYear } : {}),
    };
    try {
      const [menteesRes, meetingsRes, scheduleRes, satHistRes, satPendRes, gpStatusRes] = await Promise.all([
        api.students.list({ mentorId: user?.facultyId || '', ...scopeParams }),
        api.meetings.list({ mentorId: user?.facultyId || '', ...scopeParams }),
        api.meetings.getSchedule(),
        api.meetings.getSaturdayHistory({ mentorId: user?.facultyId || '' }).catch(() => ({ success: false, data: [] })),
        api.meetings.getSaturdayPending({ mentorId: user?.facultyId || '' }).catch(() => ({ success: false, data: [] })),
        api.growthPlans.getStatus().catch(() => ({ success: false, data: { enabled: false } })),
      ]);

      if (menteesRes.success) setMentees(menteesRes.data?.students || []);
      if (meetingsRes.success) setMeetings(meetingsRes.data);
      if (scheduleRes.success) setSchedule(scheduleRes.data);
      if (satHistRes.success && Array.isArray(satHistRes.data)) setSaturdayHistory(satHistRes.data);
      if (satPendRes.success) {
        const pendingData: unknown = satPendRes.data;
        // /meetings/saturday/pending returns { pendingStudents, count, totalAssigned };
        // the bare-array fallback keeps older cached responses working.
        setSaturdayPendingStudents(
          Array.isArray(pendingData)
            ? pendingData
            : pendingData && typeof pendingData === 'object' && 'pendingStudents' in pendingData &&
                Array.isArray(pendingData.pendingStudents)
              ? pendingData.pendingStudents
              : []
        );
      }
      if (gpStatusRes.success && gpStatusRes.data) setGrowthPlanEnabled(!!gpStatusRes.data.enabled);
    } catch (err: any) {
      console.error('Failed to load faculty data:', err);
      setLoadError(err instanceof ApiError ? err : new ApiError(500, err?.message));
    } finally {
      setLoading(false);
    }
  };

  // Loads the Step-3 mentor aggregate independently. A failure is surfaced in
  // the panel itself and never blocks the roster/counselling surfaces.
  const loadMentorDashboard = async () => {
    setMentorDashboardLoading(true);
    setMentorDashboardError(null);
    try {
      const res = await api.mentorship.getDashboard();
      setMentorDashboard(res.data);
    } catch (err: any) {
      setMentorDashboardError(
        err instanceof ApiError ? err.message : err?.message || 'Could not load the academic overview.'
      );
    } finally {
      setMentorDashboardLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    loadMentorDashboard();
    // Only identity changes should reload the portal. Rebuilding preferences or
    // other user fields must not trigger six fresh API calls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.facultyId, facultyScope.departmentId, facultyScope.departmentCode, facultyScope.academicYear]);

  const loadSentNotes = async () => {
    setSentNotesLoading(true);
    try {
      const res = await api.notifications.sent();
      setSentNotes(res.data?.notifications || []);
      setSentTotal(res.data?.totalCount ?? res.data?.notifications?.length ?? 0);
    } catch (err: any) {
      toast.error(err?.message || 'Could not load your sent notifications.', 'Load Failed');
    } finally {
      setSentNotesLoading(false);
    }
  };

  useEffect(() => {
    if (currentTab === 'notifications') loadSentNotes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTab]);

  const sendDepartmentNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = composeTitle.trim();
    const message = composeMessage.trim();
    if (!title || !message) {
      toast.error('Both a title and a message are required.', 'Cannot Send');
      return;
    }
    setSending(true);
    try {
      // The department is chosen by the server from this account's own faculty
      // record, so the form never asks for one.
      const res = await api.notifications.sendFaculty({ title, message });
      setComposeTitle('');
      setComposeMessage('');
      toast.success(
        `Delivered to the ${res.data.department_name} HOD (${res.data.hod_recipients} recipient, ${res.data.admin_recipients} admin copy).`,
        'Notification Sent'
      );
      await loadSentNotes();
    } catch (err: any) {
      toast.error(err?.message || 'Could not send the notification.', 'Send Failed');
    } finally {
      setSending(false);
    }
  };

  // Sync sidebar tab navigation with student view tabs or return to list
  useEffect(() => {
    if (selectedStudentId) {
      if (currentTab === 'counselling' && fiveDomainMentoringEnabled) {
        setStudentInitialTab('counselling');
      } else if (currentTab === 'meetings') {
        setStudentInitialTab('meeting');
      } else if (currentTab === 'progress') {
        setStudentInitialTab('progress');
      } else if (currentTab === 'mentees' || currentTab === 'overview') {
        setSelectedStudentId(null);
        setStudentInitialTab('overview');
      }
    }
  }, [currentTab, fiveDomainMentoringEnabled]);

  // A direct frontend navigation to the hidden tab is normalised here too, in
  // case the app shell has not applied its own redirect yet.
  useEffect(() => {
    if (!fiveDomainMentoringEnabled && currentTab === 'counselling') {
      onSelectTab('overview');
    }
  }, [fiveDomainMentoringEnabled, currentTab, onSelectTab]);

  if (selectedStudentId) {
    return (
      <MentorStudentProfileView
        studentId={selectedStudentId}
        initialTab={studentInitialTab}
        onBack={() => {
          setSelectedStudentId(null);
          setStudentInitialTab('overview');
        }}
      />
    );
  }

  // Early Warning System — self-loading, so it renders before the shared
  // mentor loading/error gates below. The API restricts a mentor to their own
  // assigned mentees.
  if (currentTab === 'early-warning') {
    return <EarlyWarningDashboard />;
  }

  // Smart Follow-up & Reminder (Step 9) — self-loading, rendered before the
  // shared mentor loading/error gates below. The API restricts a mentor to
  // follow-ups for their own assigned mentees.
  if (currentTab === 'follow-ups') {
    return <FollowUpCenter />;
  }

  // Student Growth Plan (Step 10) — self-loading, rendered before the shared
  // mentor loading/error gates below. The API restricts a mentor to growth-plan
  // goals for their own assigned mentees.
  if (currentTab === 'growth-plans') {
    if (!growthPlanEnabled) {
      return (
        <div style={{ padding: '2rem', textAlign: 'center' }}>
          <div className="card" style={{ maxWidth: '600px', margin: '0 auto', padding: '2rem' }}>
            <h3 style={{ color: 'var(--color-slate-700)', marginBottom: '0.5rem' }}>My Growth Plan is Disabled</h3>
            <p style={{ color: 'var(--color-slate-500)', fontSize: '0.9rem' }}>
              The administrator has currently disabled the My Growth Plan feature across the institution.
            </p>
          </div>
        </div>
      );
    }
    return <GrowthPlanCenter />;
  }

  if (currentTab === 'placement-readiness') {
    return <PlacementReadinessView />;
  }

  if (currentTab === 'certificates') {
    return <CertificateCenter />;
  }

  // AI Mentor Copilot (Step 11) — the server re-checks that every requested
  // student is one of this mentor's assigned mentees.
  if (currentTab === 'ai-copilot') {
    return <MentorCopilot />;
  }

  if (loading) {
    if (currentTab === 'mentees') return <StudentsSkeleton />;
    return <DashboardSkeleton />;
  }

  if (loadError) {
    if (loadError.type === 'NETWORK_ERROR' || loadError.statusCode === 0) {
      return <NetworkErrorState onRetry={loadData} fullPage={false} />;
    }
    if (loadError.type === 'SERVICE_UNAVAILABLE' || loadError.statusCode === 503) {
      return <ServiceUnavailableState onRetry={loadData} fullPage={false} />;
    }
    return <ServerErrorState onRetry={loadData} fullPage={false} />;
  }

  // Computed filter options
  const uniqueYears = Array.from(new Set(mentees.map((m) => m.year || 2))).sort();
  const uniqueSections = Array.from(new Set(mentees.map((m) => m.section || 'A'))).sort();
  // Department options for the API-backed scope bar, derived from the rows this
  // mentor may already see (no new authorization surface is introduced).
  const scopeDepartments: DepartmentOption[] = Array.from(
    new Map(
      mentees
        .filter((m) => m.department_id || m.department_code || m.department_name)
        .map((m) => {
          const key = String(m.department_id || m.department_code || m.department_name);
          return [key, {
            id: key,
            name: m.department_name || m.department_code || m.department_id || key,
            code: m.department_code || '',
          }] as const;
        })
    ).values()
  );

  // Filtered mentees (Section 8)
  const filteredMentees = mentees.filter((m) => {
    const q = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !q ||
      m.full_name?.toLowerCase().includes(q) ||
      m.register_number?.toLowerCase().includes(q) ||
      m.email?.toLowerCase().includes(q);

    const matchesDept =
      !selectedDeptFilter ||
      m.department_name === selectedDeptFilter ||
      m.department_code === selectedDeptFilter ||
      m.department_id === selectedDeptFilter;

    const matchesYear =
      !selectedYearFilter ||
      String(m.year) === selectedYearFilter ||
      m.batch_name?.includes(selectedYearFilter);

    const matchesSection =
      !selectedSectionFilter ||
      (m.section && m.section.toUpperCase() === selectedSectionFilter.toUpperCase());

    const matchesArrear =
      selectedArrearFilter === 'ALL' ||
      (selectedArrearFilter === 'ARREARS' && (m.total_arrears || 0) > 0) ||
      (selectedArrearFilter === 'CLEAR' && (!m.total_arrears || m.total_arrears === 0));

    const comp = getProfileCompletion(m).percent;
    const matchesCompletion =
      selectedCompletionFilter === 'ALL' ||
      (selectedCompletionFilter === 'COMPLETED' && comp >= 100) ||
      (selectedCompletionFilter === 'INCOMPLETE' && comp < 100);

    return matchesSearch && matchesDept && matchesYear && matchesSection && matchesArrear && matchesCompletion;
  });

  // Section 7 Dashboard Metrics
  const studentsWithArrears = mentees.filter((m) => (m.total_arrears || 0) > 0);
  const totalActiveArrears = mentees.reduce((acc, m) => acc + (m.total_arrears || 0), 0);
  const totalCounsellingSessions = mentees.reduce((acc, m) => acc + (m.counselling_count || 0), 0);
  const pendingCounsellingCount = mentees.filter(
    (m) => (m.total_arrears > 0 && (m.counselling_count || 0) === 0) || (m.counselling_count || 0) === 0
  ).length;
  const totalUploadedDocuments = mentees.reduce((acc, m) => acc + (m.document_count || 0), 0);
  const monthlyImprovementCount = mentees.filter((m) => (m.completed_meetings_count || 0) > 0).length;
  const mentoringPendingList = mentees.filter((m) => {
    const sessions = m.counselling_count || 0;
    const arrears = m.total_arrears || 0;
    return sessions === 0 || (arrears > 0 && sessions === 0);
  });

  // Per-mentee Step-3 insight rows, keyed by student id, for the directory
  // indicators. Server-computed; the client only looks them up.
  const mentorInsightById = new Map<string, MentorMenteeRow>(
    (mentorDashboard?.mentees || []).map((row) => [row.studentId, row])
  );

  // Opens a mentee's existing Record Book, optionally on a specific tab.
  const openMenteeProfile = (studentId: string, tab: StudentDetailsTab = 'overview') => {
    setStudentInitialTab(!fiveDomainMentoringEnabled && tab === 'counselling' ? 'overview' : tab);
    setSelectedStudentId(studentId);
  };

  return (
    <div>
      {/* Overview Tab */}
      {currentTab === 'overview' && (
        <div>
          <PageHeader
            eyebrow="Mentor"
            title="Mentor Dashboard"
            subtitle="Your assigned mentee roster, weekly Saturday meeting rhythm, and key mentoring metrics at a glance."
          />

          {/* Early Warning System — a compact at-risk digest for this mentor's
              own mentees, with a shortcut to the full dashboard. The API scopes
              this to assigned mentees only. */}
          <EarlyWarningSummary
            title="My Slow Learners"
            description="Verified IA1→IA2 marks declines and active arrears among your assigned mentees."
            onOpenAll={() => onSelectTab('early-warning')}
          />

          {/* Smart Mentor Dashboard (Step 3): academic overview, pending
              follow-ups and recent counselling — all mentor-scoped. */}
          <MentorSmartOverview
            dashboard={mentorDashboard}
            loading={mentorDashboardLoading}
            error={mentorDashboardError}
            onRetry={() => void loadMentorDashboard()}
            onOpenMentee={(id) => openMenteeProfile(id, 'overview')}
            onOpenEarlyWarning={() => onSelectTab('early-warning')}
            onOpenCounselling={
              fiveDomainMentoringEnabled ? (id) => openMenteeProfile(id, 'counselling') : undefined
            }
          />

          {/* Quick Actions Bar (Section 7) */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.65rem',
              marginBottom: '1.5rem',
              background: 'var(--surface)',
              padding: '0.85rem 1.25rem',
              borderRadius: '12px',
              border: '1px solid var(--color-slate-200)',
              boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
              alignItems: 'center',
            }}
          >
            <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--heading)', textTransform: 'uppercase', letterSpacing: '0.5px', marginRight: '0.35rem' }}>
              Quick Actions:
            </span>
            <button
              className="btn btn-outline btn-sm"
              onClick={() => onSelectTab('mentees')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <Users size={14} /> View Mentees
            </button>
            {fiveDomainMentoringEnabled && (
              <button
                className="btn btn-outline btn-sm"
                onClick={() => setShowQuickCounsellingModal(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <BookOpen size={14} /> Add Mentoring
              </button>
            )}
            <button
              className="btn btn-outline btn-sm"
              onClick={() => onSelectTab('meetings')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <CalendarCheck2 size={14} /> Saturday Meeting
            </button>
            <button
              className="btn btn-gold btn-sm"
              onClick={() => setIsAiBotOpen(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <Sparkles size={14} /> AI Assistant
            </button>
            <button
              className="btn btn-outline btn-sm"
              onClick={() => onSelectTab('documents')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <FileCheck size={14} /> Documents
            </button>
            <button
              className="btn btn-pdf btn-sm"
              onClick={() => setShowQuickPdfModal(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <Download size={14} /> Download Student PDF
            </button>
            {/* Download Overall Mentee Data (Excel .xlsx) Button */}
            <div style={{ display: 'inline-flex', alignItems: 'center' }}>
              <button
                className="btn btn-sm"
                onClick={() => handleDownloadOverallExcel()}
                disabled={downloadExcelState === 'generating' || downloadExcelState === 'downloading'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  fontWeight: 600,
                  backgroundColor: downloadExcelState === 'complete' ? 'var(--color-success-600)' : 'var(--color-navy-800)',
                  borderColor: downloadExcelState === 'complete' ? 'var(--color-success-600)' : 'var(--color-navy-800)',
                  color: '#ffffff',
                  borderTopRightRadius: 0,
                  borderBottomRightRadius: 0,
                }}
                title="Download Overall Data (Excel .xlsx) for all assigned mentees"
              >
                {downloadExcelState === 'generating' || downloadExcelState === 'downloading' ? (
                  <span className="spinner-border spinner-border-sm" style={{ width: 13, height: 13 }} />
                ) : downloadExcelState === 'complete' ? (
                  <CheckCircle2 size={14} />
                ) : (
                  <FileSpreadsheet size={14} />
                )}
                <span>{getDownloadButtonLabel()}</span>
                <span
                  style={{
                    fontSize: '0.65rem',
                    padding: '1px 5px',
                    borderRadius: '3px',
                    backgroundColor: 'rgba(255,255,255,0.2)',
                  }}
                >
                  .xlsx
                </span>
              </button>
              <button
                className="btn btn-sm"
                onClick={() => setShowExportModal(true)}
                disabled={downloadExcelState === 'generating' || downloadExcelState === 'downloading'}
                style={{
                  backgroundColor: '#071A30',
                  borderColor: 'var(--color-navy-800)',
                  color: '#ffffff',
                  borderTopLeftRadius: 0,
                  borderBottomLeftRadius: 0,
                  paddingLeft: '6px',
                  paddingRight: '6px',
                  borderLeft: '1px solid rgba(255,255,255,0.15)',
                }}
                title="Export Options & Academic Year"
              >
                ▾
              </button>
            </div>
          </div>

          {/* Stat Cards - 7 Key Mentor Metrics (Section 7) */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '1.25rem', marginBottom: '1.5rem' }}>
            <div className="stat-card">
              <div className="stat-icon" style={{ backgroundColor: 'var(--color-navy-50)', color: 'var(--heading)' }}>
                <Users size={22} />
              </div>
              <div className="stat-info">
                <h3>My Mentees</h3>
                <div className="stat-value">{mentees.length}</div>
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-icon" style={{ backgroundColor: 'var(--surface-tint)', color: 'var(--color-navy-500)' }}>
                <CalendarCheck2 size={22} />
              </div>
              <div className="stat-info">
                <h3>Upcoming Saturday Meeting</h3>
                <div className="stat-value" style={{ fontSize: '1.05rem', marginTop: '4px' }}>
                  {schedule?.nextSaturdayDate || 'Saturday'}
                </div>
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-icon" style={{ backgroundColor: 'var(--color-gold-50)', color: 'var(--color-warning-600)' }}>
                <AlertTriangle size={22} />
              </div>
              <div className="stat-info">
                <h3>Pending Mentoring</h3>
                <div className="stat-value">{pendingCounsellingCount}</div>
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-icon" style={{ backgroundColor: 'var(--tone-warning-bg)', color: 'var(--tone-warning-fg)' }}>
                <UserCheck size={22} />
              </div>
              <div className="stat-info">
                <h3>Pending Students</h3>
                <div className="stat-value">{saturdayPendingStudents.length}</div>
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-icon" style={{ backgroundColor: 'var(--tone-danger-bg)', color: 'var(--color-danger-600)' }}>
                <AlertCircle size={22} />
              </div>
              <div className="stat-info">
                <h3>Student Arrears</h3>
                <div className="stat-value">{totalActiveArrears}</div>
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-icon" style={{ backgroundColor: 'var(--tone-warning-bg)', color: 'var(--tone-warning-fg)' }}>
                <FileText size={22} />
              </div>
              <div className="stat-info">
                <h3>Student Documents</h3>
                <div className="stat-value">{totalUploadedDocuments}</div>
              </div>
            </div>

            <div className="stat-card">
              <div className="stat-icon" style={{ backgroundColor: 'var(--tone-success-bg)', color: 'var(--color-success-600)' }}>
                <Award size={22} />
              </div>
              <div className="stat-info">
                <h3>Monthly Improvement</h3>
                <div className="stat-value">{monthlyImprovementCount}</div>
              </div>
            </div>
          </div>

          {/* Saturday Meeting Banner Card */}
          <div
            className="card faculty-saturday-banner"
            style={{
              marginBottom: '1.5rem',
              background: 'linear-gradient(135deg, var(--color-navy-800) 0%, var(--color-navy-600) 100%)',
              color: '#ffffff',
              border: 'none',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <span className="badge badge-warning" style={{ marginBottom: '6px' }}>
                  Mandatory Weekly Rhythm
                </span>
                <h3 style={{ fontSize: '1.25rem', fontWeight: 800, margin: '4px 0' }}>
                  Weekly Saturday Mentor–Mentee Meeting
                </h3>
                <p style={{ fontSize: '0.85rem', color: '#E0E7FF' }}>
                  Fixed Schedule: Every <strong>Saturday at {schedule?.time || '10:30 AM'}</strong> in{' '}
                  <strong>{user?.faculty?.cabin_location || schedule?.location || 'Faculty Cabin'}</strong>.
                </p>
              </div>

              <button
                className="btn btn-gold"
                onClick={() => onSelectTab('meetings')}
              >
                <CalendarCheck2 size={16} /> Log Saturday Meeting Status
              </button>
            </div>
          </div>

          {/* Mentoring Pending Students Section (Requirement 4) — part of the
              5-domain switch; Saturday Meetings are unaffected. */}
          {fiveDomainMentoringEnabled && (
          <div className="card" style={{ marginBottom: '1.5rem', borderLeft: '4px solid var(--color-warning-500)' }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--heading)' }}>
                  <AlertTriangle size={18} style={{ color: 'var(--color-warning-500)' }} />
                  Mentoring Pending Students ({mentoringPendingList.length})
                </h3>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-slate-500)' }}>
                  Assigned mentees who have never attended a mentoring session or have active standing arrears without recent mentoring.
                </p>
              </div>
            </div>

            {mentoringPendingList.length === 0 ? (
              <div style={{ padding: '1.75rem', textAlign: 'center', color: 'var(--color-slate-500)', fontSize: '0.875rem' }}>
                Great job! All assigned mentees are up-to-date with their mentoring requirements.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table" style={{ margin: 0 }}>
                  <thead>
                    <tr>
                      <th>Register No</th>
                      <th>Mentee Name</th>
                      <th>Class / Year</th>
                      <th>Standing Arrears</th>
                      <th>Mentoring Sessions</th>
                      <th>Status / Priority</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mentoringPendingList.map((m) => (
                      <tr key={m.id}>
                        <td style={{ fontWeight: 700 }}>{m.register_number}</td>
                        <td style={{ fontWeight: 600 }}>{m.full_name}</td>
                        <td>Year {m.year} • Sec {m.section || 'A'}</td>
                        <td>
                          {m.total_arrears > 0 ? (
                            <span className="badge badge-danger">{m.total_arrears} Arrears</span>
                          ) : (
                            <span className="badge badge-success">All Clear</span>
                          )}
                        </td>
                        <td>
                          <span className="badge badge-neutral">{m.counselling_count || 0} Sessions</span>
                        </td>
                        <td>
                          {m.total_arrears > 0 ? (
                            <span className="badge badge-danger" style={{ fontWeight: 700 }}>High Priority</span>
                          ) : (
                            <span className="badge badge-warning">Needs Mentoring</span>
                          )}
                        </td>
                        <td>
                          {fiveDomainMentoringEnabled ? (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                              onClick={() => {
                                openMenteeProfile(m.id, 'counselling');
                              }}
                            >
                              <BookOpen size={13} /> Initiate Mentoring
                            </button>
                          ) : (
                            <span style={{ color: 'var(--color-slate-400)' }}>—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          )}

          {/* Mentee List Quick View */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title"><Users size={18} /> My Assigned Mentees ({mentees.length})</h3>
              <div style={{ position: 'relative', width: '260px' }}>
                <Search size={14} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--color-slate-400)' }} />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2rem', padding: '0.4rem 2rem 0.4rem 2rem', fontSize: '0.825rem' }}
                  placeholder="Quick search mentee..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>

            {/* Desktop Table View */}
            <div className="table-responsive desktop-only">
              <table className="table">
                <thead>
                  <tr>
                    <th>Register Number</th>
                    <th>Mentee Name</th>
                    <th>Batch</th>
                    <th>Residential</th>
                    <th>Arrears</th>
                    <th>Internals</th>
                    <th>Warnings</th>
                    <th>Meetings</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMentees.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--color-slate-500)' }}>
                        No students have been assigned yet.
                      </td>
                    </tr>
                  ) : (
                    filteredMentees.map((m) => {
                      const insight = mentorInsightById.get(m.id || m._id);
                      return (
                      <tr key={m.id}>
                        <td style={{ fontWeight: 700, color: 'var(--heading)' }}>{m.register_number}</td>
                        <td>
                          <strong>{m.full_name}</strong>
                          <div style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>{m.mobile_number || 'No phone'}</div>
                        </td>
                        <td>{m.batch_name}</td>
                        <td>
                          <span className="badge badge-primary">
                            {m.residential_type?.replace('_', ' ') || 'DAY SCHOLAR'}
                          </span>
                        </td>
                        <td>
                          <span className={`badge ${m.total_arrears > 0 ? 'badge-danger' : 'badge-success'}`}>
                            {m.total_arrears || 0}
                          </span>
                        </td>
                        <td>
                          {insight && insight.academic.hasMarks
                            ? `${insight.academic.internalAveragePercentage ?? '—'}%`
                            : <span style={{ color: 'var(--color-slate-500)' }}>No marks</span>}
                        </td>
                        <td><MenteeWarningBadge row={insight} /></td>
                        <td>{m.completed_meetings_count || 0}</td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.4rem' }}>
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => {
                                openMenteeProfile(m.id, 'overview');
                              }}
                            >
                              Open Record Book <ArrowRight size={13} />
                            </button>
                            <button
                              className="btn btn-pdf btn-sm"
                              title="Download PDF Dossier"
                              onClick={() => api.pdf.downloadStudentPdf(m.id, `KSRCE_Mentee_${m.register_number}_Dossier.pdf`).catch((err) => toast.error(`Could not download the dossier: ${err?.message || 'Unknown error.'}`))}
                            >
                              <FileText size={14} /> PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View */}
            <div className="mobile-only" style={{ flexDirection: 'column', gap: '0.85rem', padding: '0.85rem' }}>
              {filteredMentees.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--color-slate-500)' }}>
                  No students have been assigned yet.
                </div>
              ) : (
                filteredMentees.map((m) => (
                  <div
                    key={m.id}
                    className="card"
                    style={{
                      padding: '1rem',
                      borderRadius: '12px',
                      border: '1px solid var(--color-slate-200)',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
                      background: 'var(--surface)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                      <div>
                        <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--heading)', letterSpacing: '0.5px' }}>
                          {m.register_number}
                        </div>
                        <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-slate-800)', marginTop: '1px' }}>
                          {m.full_name}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--color-slate-500)' }}>
                          {m.batch_name} • {m.residential_type?.replace('_', ' ') || 'DAY SCHOLAR'}
                        </div>
                      </div>
                      <span className={`badge ${m.total_arrears > 0 ? 'badge-danger' : 'badge-success'}`}>
                        {m.total_arrears || 0} Arrears
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.75rem' }}>
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setStudentInitialTab('overview');
                          setSelectedStudentId(m.id);
                        }}
                        style={{ minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', fontWeight: 600 }}
                      >
                        Open Record Book <ArrowRight size={14} />
                      </button>
                      <button
                        className="btn btn-pdf btn-sm"
                        onClick={() => api.pdf.downloadStudentPdf(m.id, `KSRCE_Mentee_${m.register_number}_Dossier.pdf`).catch((err) => toast.error(`Could not download the dossier: ${err?.message || 'Unknown error.'}`))}
                        style={{ minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', fontWeight: 600 }}
                      >
                        <FileText size={14} /> PDF
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mentees Full Directory Tab (Section 8) */}
      {currentTab === 'mentees' && (
        <div>
          <PageHeader
            eyebrow="Mentor"
            title="My Mentees"
            subtitle={`Showing ${filteredMentees.length} of ${mentees.length} assigned students`}
            actions={
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {fiveDomainMentoringEnabled && (
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() => setShowQuickCounsellingModal(true)}
                >
                  <BookOpen size={14} /> Add Mentoring
                </button>
              )}
              <button
                className="btn btn-pdf btn-sm"
                onClick={() => setShowQuickPdfModal(true)}
              >
                <Download size={14} /> Download Dossier PDF
              </button>

              {/* Download Overall Mentee Data (Excel .xlsx) Button */}
              <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                <button
                  className="btn btn-sm"
                  onClick={() => handleDownloadOverallExcel()}
                  disabled={downloadExcelState === 'generating' || downloadExcelState === 'downloading'}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    fontWeight: 600,
                    backgroundColor: downloadExcelState === 'complete' ? 'var(--color-success-600)' : 'var(--color-navy-800)',
                    borderColor: downloadExcelState === 'complete' ? 'var(--color-success-600)' : 'var(--color-navy-800)',
                    color: '#ffffff',
                    borderTopRightRadius: 0,
                    borderBottomRightRadius: 0,
                  }}
                  title="Download Overall Mentee Data as Excel (.xlsx)"
                >
                  {downloadExcelState === 'generating' || downloadExcelState === 'downloading' ? (
                    <span className="spinner-border spinner-border-sm" style={{ width: 13, height: 13 }} />
                  ) : downloadExcelState === 'complete' ? (
                    <CheckCircle2 size={14} />
                  ) : (
                    <FileSpreadsheet size={14} />
                  )}
                  <span>{getDownloadButtonLabel()}</span>
                  <span
                    style={{
                      fontSize: '0.65rem',
                      padding: '1px 5px',
                      borderRadius: '3px',
                      backgroundColor: 'rgba(255,255,255,0.2)',
                    }}
                  >
                    .xlsx
                  </span>
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => setShowExportModal(true)}
                  disabled={downloadExcelState === 'generating' || downloadExcelState === 'downloading'}
                  style={{
                    backgroundColor: '#071A30',
                    borderColor: 'var(--color-navy-800)',
                    color: '#ffffff',
                    borderTopLeftRadius: 0,
                    borderBottomLeftRadius: 0,
                    paddingLeft: '6px',
                    paddingRight: '6px',
                    borderLeft: '1px solid rgba(255,255,255,0.15)',
                  }}
                  title="Download Options & Academic Year"
                >
                  ▾
                </button>
              </div>
            </div>
            }
          />

          {/* Section 8 Search & Multi-criteria Filter Bar */}
          <div
            className="card"
            style={{
              padding: '1rem',
              marginBottom: '1.25rem',
              background: 'var(--surface)',
              borderRadius: '12px',
              border: '1px solid var(--color-slate-200)',
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '0.75rem', alignItems: 'center' }}>
              {/* Search */}
              <div style={{ position: 'relative' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--color-slate-400)' }} />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2.1rem', fontSize: '0.85rem' }}
                  placeholder="Search name, reg no..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {/* Department + academic-year scope (resolved by the APIs). */}
              <div style={{ gridColumn: '1 / -1' }}>
                <ScopeFilterBar
                  value={facultyScope}
                  departments={scopeDepartments}
                  onChange={(next) => {
                    setFacultyScope(next);
                    setSelectedDeptFilter(next.departmentId || next.departmentCode);
                  }}
                />
              </div>

              {/* Year Filter */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '0.85rem' }}
                  value={selectedYearFilter}
                  onChange={(e) => setSelectedYearFilter(e.target.value)}
                >
                  <option value="">All Years</option>
                  <option value="1">I Year</option>
                  <option value="2">II Year</option>
                  <option value="3">III Year</option>
                  <option value="4">IV Year</option>
                </select>
              </div>

              {/* Section Filter */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '0.85rem' }}
                  value={selectedSectionFilter}
                  onChange={(e) => setSelectedSectionFilter(e.target.value)}
                >
                  <option value="">All Sections</option>
                  <option value="A">Section A</option>
                  <option value="B">Section B</option>
                  <option value="C">Section C</option>
                </select>
              </div>

              {/* Arrear Filter */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '0.85rem' }}
                  value={selectedArrearFilter}
                  onChange={(e: any) => setSelectedArrearFilter(e.target.value)}
                >
                  <option value="ALL">All Arrear Statuses</option>
                  <option value="ARREARS">Active Arrears Only</option>
                  <option value="CLEAR">Clear / 0 Arrears</option>
                </select>
              </div>

              {/* Profile Completion Filter */}
              <div>
                <select
                  className="form-control"
                  style={{ fontSize: '0.85rem' }}
                  value={selectedCompletionFilter}
                  onChange={(e: any) => setSelectedCompletionFilter(e.target.value)}
                >
                  <option value="ALL">All Profiles</option>
                  <option value="COMPLETED">100% Completed</option>
                  <option value="INCOMPLETE">Incomplete Profile</option>
                </select>
              </div>
            </div>

            {/* Active Filters Reset Row */}
            {(searchQuery || selectedDeptFilter || selectedYearFilter || selectedSectionFilter || selectedArrearFilter !== 'ALL' || selectedCompletionFilter !== 'ALL') && (
              <div style={{ marginTop: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--color-slate-500)' }}>
                  Showing <strong>{filteredMentees.length}</strong> matching students
                </span>
                <button
                  className="btn btn-outline btn-sm"
                  style={{ fontSize: '0.75rem', padding: '0.2rem 0.6rem' }}
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedDeptFilter('');
                    setFacultyScope({ departmentId: '', departmentCode: '', academicYear: '' });
                    setSelectedYearFilter('');
                    setSelectedSectionFilter('');
                    setSelectedArrearFilter('ALL');
                    setSelectedCompletionFilter('ALL');
                  }}
                >
                  Reset All Filters
                </button>
              </div>
            )}
          </div>

          {filteredMentees.length === 0 ? (
            <EmptyState
              icon={<Users size={32} />}
              title={searchQuery || selectedDeptFilter || selectedYearFilter || selectedSectionFilter ? "No Mentees Match Filter" : "No Mentees Assigned Yet"}
              description={searchQuery || selectedDeptFilter || selectedYearFilter || selectedSectionFilter ? "Try adjusting your search query or filters above to find students." : "When the administrator or HOD allocates mentees to your profile, their student cards and academic dossiers will appear here."}
            />
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: '1.25rem' }}>
              {filteredMentees.map((m) => {
              const studentInitials = m.full_name
                ? m.full_name.split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase()
                : 'ST';
              const completion = getProfileCompletion(m).percent;
              const arrears = m.total_arrears ?? 0;
              const cgpaVal = m.cgpa ? Number(m.cgpa).toFixed(2) : (m.latest_cgpa ? Number(m.latest_cgpa).toFixed(2) : 'N/A');
              const studentYear = m.year ? `${m.year === 1 ? 'I' : m.year === 2 ? 'II' : m.year === 3 ? 'III' : 'IV'} Year` : 'II Year';
              const studentSec = m.section || 'A';

              return (
                <div
                  key={m.id || m._id}
                  className="card"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    padding: '1.25rem',
                    borderRadius: '12px',
                    border: '1px solid var(--color-slate-200)',
                    boxShadow: '0 2px 8px rgba(11, 37, 69, 0.04)',
                    position: 'relative',
                  }}
                >
                  {/* Top Header: Photo/Avatar + Identity */}
                  <div>
                    <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'flex-start', marginBottom: '0.85rem' }}>
                      <div
                        style={{
                          width: '50px',
                          height: '50px',
                          minWidth: '50px',
                          borderRadius: '50%',
                          background: 'linear-gradient(135deg, var(--color-navy-800) 0%, var(--color-navy-600) 100%)',
                          color: 'var(--color-gold-500)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 800,
                          fontSize: '1.15rem',
                          border: '2px solid var(--color-gold-500)',
                          boxShadow: '0 2px 6px rgba(0,0,0,0.08)',
                          overflow: 'hidden',
                        }}
                      >
                        {m.avatar_url ? (
                          <img
                            src={m.avatar_url}
                            alt={m.full_name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          studentInitials
                        )}
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <h4
                          style={{
                            fontSize: '1.05rem',
                            fontWeight: 800,
                            color: 'var(--heading)',
                            margin: 0,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                          title={m.full_name}
                        >
                          {m.full_name}
                        </h4>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '2px' }}>
                          <span
                            style={{
                              fontSize: '0.78rem',
                              fontWeight: 700,
                              color: 'var(--tone-warning-fg)',
                              backgroundColor: 'var(--tone-warning-bg)',
                              padding: '1px 6px',
                              borderRadius: '4px',
                            }}
                          >
                            {m.register_number}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.35rem', marginTop: '5px', flexWrap: 'wrap' }}>
                          <span className="badge badge-primary" style={{ fontSize: '0.7rem', padding: '2px 6px' }}>
                            {m.department_code || m.department_name || 'IT'}
                          </span>
                          <span className="badge badge-secondary" style={{ fontSize: '0.7rem', padding: '2px 6px' }}>
                            {studentYear}
                          </span>
                          <span className="badge badge-info" style={{ fontSize: '0.7rem', padding: '2px 6px' }}>
                            Sec {studentSec}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Section 8 Required Indicators Grid (CGPA, Active Arrears, Counselling Sessions, Document Count) */}
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: '0.5rem',
                        padding: '0.65rem',
                        backgroundColor: 'var(--color-slate-50)',
                        borderRadius: '8px',
                        marginBottom: '0.85rem',
                        border: '1px solid #EDF2F7',
                      }}
                    >
                      <div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--color-slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                          Current CGPA
                        </div>
                        <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--heading)', marginTop: '2px' }}>
                          {cgpaVal}
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--color-slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                          Active Arrears
                        </div>
                        <div style={{ marginTop: '2px' }}>
                          <span
                            className={`badge ${arrears > 0 ? 'badge-danger' : 'badge-success'}`}
                            style={{ fontWeight: 700, fontSize: '0.75rem', padding: '2px 6px' }}
                          >
                            {arrears > 0 ? `${arrears} Active` : '0 (Clear)'}
                          </span>
                        </div>
                      </div>

                      {fiveDomainMentoringEnabled && (
                        <div>
                          <div style={{ fontSize: '0.68rem', color: 'var(--color-slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                            Mentoring
                          </div>
                          <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-slate-800)', marginTop: '2px' }}>
                            {m.counselling_count || 0} Sessions
                          </div>
                        </div>
                      )}

                      <div>
                        <div style={{ fontSize: '0.68rem', color: 'var(--color-slate-500)', fontWeight: 600, textTransform: 'uppercase' }}>
                          Documents
                        </div>
                        <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-slate-800)', marginTop: '2px' }}>
                          {m.document_count || 0} Uploaded
                        </div>
                      </div>
                    </div>

                    {/* Step-3 server-computed academic + warning indicators. */}
                    <MenteeInsightIndicators row={mentorInsightById.get(m.id || m._id)} />

                    {/* Profile Completion Progress */}
                    <div style={{ marginBottom: '0.85rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontWeight: 600, color: 'var(--color-slate-600)', marginBottom: '3px' }}>
                        <span>Profile Completion</span>
                        <span style={{ color: completion >= 100 ? 'var(--color-success-600)' : 'var(--color-warning-600)' }}>{completion}%</span>
                      </div>
                      <div style={{ width: '100%', height: '5px', backgroundColor: 'var(--color-slate-200)', borderRadius: '4px', overflow: 'hidden' }}>
                        <div
                          style={{
                            width: `${Math.min(100, completion)}%`,
                            height: '100%',
                            backgroundColor: completion >= 100 ? 'var(--color-success-600)' : 'var(--color-gold-500)',
                            borderRadius: '4px',
                            transition: 'width 0.3s ease',
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Section 8 Actions Footer (4 Required Buttons) */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.45rem', marginTop: '0.5rem', paddingTop: '0.65rem', borderTop: '1px solid var(--color-slate-100)' }}>
                    <button
                      className="btn btn-primary btn-sm"
                      style={{ fontSize: '0.78rem', padding: '0.45rem 0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem' }}
                      onClick={() => {
                        setStudentInitialTab('overview');
                        setSelectedStudentId(m.id || m._id);
                      }}
                    >
                      View Details
                    </button>
                    {fiveDomainMentoringEnabled && (
                      <button
                        className="btn btn-outline btn-sm"
                        style={{ fontSize: '0.78rem', padding: '0.45rem 0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem' }}
                        onClick={() => {
                          setStudentInitialTab('counselling');
                          setSelectedStudentId(m.id || m._id);
                        }}
                      >
                        <BookOpen size={13} /> Mentoring
                      </button>
                    )}
                    <button
                      className="btn btn-outline btn-sm"
                      style={{ fontSize: '0.78rem', padding: '0.45rem 0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem' }}
                      onClick={() => {
                        setStudentInitialTab('documents');
                        setSelectedStudentId(m.id || m._id);
                      }}
                    >
                      <FileCheck size={13} /> Documents
                    </button>
                    <button
                      className="btn btn-pdf btn-sm"
                      style={{ fontSize: '0.78rem', padding: '0.45rem 0.5rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.3rem' }}
                      title="Download Student Dossier PDF"
                      onClick={() => api.pdf.downloadStudentPdf(m.id || m._id, `KSRCE_Mentee_${m.register_number}_Dossier.pdf`).catch((err) => toast.error(`Could not download the dossier: ${err?.message || 'Unknown error.'}`))}
                    >
                      <Download size={13} /> Download PDF
                    </button>
                  </div>
                </div>
              );
            })}
            </div>
          )}
        </div>
      )}

      {/* Saturday Meetings Tab */}
      {currentTab === 'meetings' && (
        <div>
          <PageHeader
            eyebrow="Mentor"
            title="Saturday Meetings"
            subtitle={`Next Meeting: ${schedule?.nextSaturdayDate} • ${schedule?.time}`}
            actions={
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowSaturdayModal(true)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600 }}
              >
                <CalendarCheck2 size={16} /> Log Saturday Meeting
              </button>
            }
          />

          {/* Department / academic-year scope is shared with the mentee list. */}
          <div className="card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <ScopeFilterBar
              value={facultyScope}
              departments={scopeDepartments}
              onChange={(next) => {
                setFacultyScope(next);
                setSelectedDeptFilter(next.departmentId || next.departmentCode);
              }}
            />
          </div>

          {/* Dedicated Saturday Common Meeting Log History (Requirement 1 & 2) */}
          <div className="card" style={{ marginBottom: '1.5rem' }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <CalendarCheck2 size={18} style={{ color: 'var(--color-navy-600)' }} />
                  Saturday Common Meeting Log History ({saturdayHistory.length})
                </h3>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-slate-500)' }}>
                  Common session records with mutually-exclusive attendance roster, photo evidence, and +2 achievement point awards.
                </p>
              </div>
            </div>

            {saturdayHistory.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--color-slate-500)', fontSize: '0.875rem' }}>
                No Saturday common meeting logs recorded yet. Click "Log Saturday Meeting" above to record your session.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table" style={{ margin: 0 }}>
                  <thead>
                    <tr>
                      <th>Meeting ID</th>
                      <th>Meeting Date</th>
                      <th>Upload Time</th>
                      <th>Assigned Mentees</th>
                      <th>Present (+2 pts)</th>
                      <th>Absent (0 pts)</th>
                      <th>Total Points</th>
                      <th>Evidence Photo</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {saturdayHistory.map((sh) => (
                      <tr key={sh.id}>
                        <td style={{ fontFamily: 'monospace', fontSize: '0.78rem', color: 'var(--color-slate-500)' }}>
                          {sh.id ? sh.id.substring(0, 10) : '—'}
                        </td>
                        <td style={{ fontWeight: 700 }}>
                          {sh.meetingDate ? new Date(sh.meetingDate).toLocaleDateString() : 'Saturday'}
                        </td>
                        <td style={{ fontSize: '0.82rem', color: 'var(--color-slate-600)' }}>
                          {sh.photo_upload_time || '—'}
                        </td>
                        <td>
                          <span className="badge badge-info">{sh.totalMentees || (sh.attendanceList || []).length} Mentees</span>
                        </td>
                        <td>
                          <span className="badge badge-success" style={{ fontWeight: 700 }}>
                            {sh.presentCount || (sh.presentStudentIds || []).length} Present
                          </span>
                        </td>
                        <td>
                          <span className={`badge ${(sh.absentCount || (sh.absentStudentIds || []).length) > 0 ? 'badge-danger' : 'badge-neutral'}`}>
                            {sh.absentCount || (sh.absentStudentIds || []).length} Absent
                          </span>
                        </td>
                        <td>
                          <span className="badge badge-warning" style={{ fontWeight: 700 }}>
                            +{sh.totalPointsAwarded || 0} pts
                          </span>
                        </td>
                        <td>
                          {sh.evidence && sh.evidence.length > 0 ? (
                            <img
                              src={sh.evidence[0].file_path}
                              alt="Meeting evidence"
                              style={{ width: '42px', height: '42px', objectFit: 'cover', borderRadius: '6px', border: '1px solid var(--color-slate-200)' }}
                            />
                          ) : (
                            <span style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>No photo</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setSelectedSaturdayMeeting(sh);
                              setShowSaturdayDetailsModal(true);
                            }}
                          >
                            View Details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Individual Student Meeting Records */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Individual Mentee Meeting Records ({meetings.length})</h3>
            </div>
            {meetings.length === 0 ? (
              <div
                style={{
                  textAlign: 'center',
                  padding: '3rem 1.5rem',
                  backgroundColor: 'var(--color-slate-50)',
                  border: '2px dashed var(--color-slate-300)',
                  margin: '1rem',
                  borderRadius: '8px',
                }}
              >
                <CalendarCheck2 size={40} style={{ color: 'var(--color-slate-400)', margin: '0 auto 0.75rem' }} />
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--color-slate-800)', marginBottom: '0.25rem' }}>
                  No meeting records available.
                </h3>
                <p style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)', maxWidth: '420px', margin: '0 auto' }}>
                  Saturday mentor-mentee interaction logs will appear here once logged.
                </p>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table" style={{ margin: 0 }}>
                  <thead>
                    <tr>
                      <th>Meeting Date</th>
                      <th>Upload Time</th>
                      <th>Mentee Name & Reg No</th>
                      <th>Venue & Time</th>
                      <th>Attendance</th>
                      <th>Challenges Discussed</th>
                      <th>Corrective Action Taken</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {meetings.map((meet) => (
                      <tr key={meet.id}>
                        <td style={{ fontWeight: 700 }}>{meet.meeting_date}</td>
                        <td style={{ fontSize: '0.82rem', color: 'var(--color-slate-600)' }}>{meet.photo_upload_time || meet.meeting_time || '—'}</td>
                        <td>
                          <strong>{meet.student_name}</strong>
                          <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>{meet.register_number}</div>
                        </td>
                        <td>
                          {meet.meeting_time}
                          <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>{meet.location}</div>
                        </td>
                        <td>
                          <span className={`badge ${meet.attendance_status === 'PRESENT' ? 'badge-success' : 'badge-danger'}`}>
                            {meet.attendance_status}
                          </span>
                        </td>
                        <td>{meet.challenges_discussed || '-'}</td>
                        <td>{meet.corrective_action || '-'}</td>
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setStudentInitialTab('meeting');
                              setSelectedStudentId(meet.student_id);
                            }}
                          >
                            View Student
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5-Domain Counselling Tab */}
      {currentTab === 'counselling' && fiveDomainMentoringEnabled && (
        <div>
          <PageHeader
            eyebrow="Mentor"
            title="5-Domain Mentoring"
            subtitle="Select any mentee from your roster to record interventions across Academic, Training & Placement, Extra-Curricular, Innovation, and Skill Development."
          />

          {mentees.length === 0 ? (
            <div
              className="card"
              style={{
                textAlign: 'center',
                padding: '3.5rem 1.5rem',
                backgroundColor: 'var(--color-slate-50)',
                border: '2px dashed var(--color-slate-300)',
              }}
            >
              <BookOpen size={48} style={{ color: 'var(--color-slate-400)', margin: '0 auto 1rem' }} />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-slate-800)', marginBottom: '0.25rem' }}>
                No mentoring records available.
              </h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)', maxWidth: '420px', margin: '0 auto' }}>
                Mentoring records will be listed once students are assigned and sessions are conducted.
              </p>
            </div>
          ) : (
            <div className="card">
              <div className="table-responsive">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Register Number</th>
                      <th>Mentee Name</th>
                      <th>Batch</th>
                      <th>Total Mentoring Sessions</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mentees.map((m) => (
                      <tr key={m.id}>
                        <td style={{ fontWeight: 700 }}>{m.register_number}</td>
                        <td><strong>{m.full_name}</strong></td>
                        <td>{m.batch_name}</td>
                        <td>
                          <span className="badge badge-info">{m.counselling_count || 0} Sessions</span>
                        </td>
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setStudentInitialTab('counselling');
                              setSelectedStudentId(m.id);
                            }}
                          >
                            Open Mentoring Desk
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Monthly Progress Tab */}
      {currentTab === 'progress' && (
        <div>
          <PageHeader
            eyebrow="Mentor"
            title="Monthly Improvement"
            subtitle="Continuous evaluation across End of Month 1, Month 2, Month 3, and End of Semester milestones."
          />

          {mentees.length === 0 ? (
            <div
              className="card"
              style={{
                textAlign: 'center',
                padding: '3.5rem 1.5rem',
                backgroundColor: 'var(--color-slate-50)',
                border: '2px dashed var(--color-slate-300)',
              }}
            >
              <Award size={48} style={{ color: 'var(--color-slate-400)', margin: '0 auto 1rem' }} />
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-slate-800)', marginBottom: '0.25rem' }}>
                No progress records available.
              </h3>
              <p style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)', maxWidth: '420px', margin: '0 auto' }}>
                Monthly progress ratings and evaluations will appear here once recorded.
              </p>
            </div>
          ) : (
            <div className="card">
              <div className="table-responsive">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Register Number</th>
                      <th>Mentee Name</th>
                      <th>Batch</th>
                      <th>Academic Standing</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mentees.map((m) => (
                      <tr key={m.id}>
                        <td style={{ fontWeight: 700 }}>{m.register_number}</td>
                        <td><strong>{m.full_name}</strong></td>
                        <td>{m.batch_name}</td>
                        <td>
                          <span className={`badge ${m.total_arrears > 0 ? 'badge-danger' : 'badge-success'}`}>
                            {m.total_arrears || 0} Arrears
                          </span>
                        </td>
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setStudentInitialTab('progress');
                              setSelectedStudentId(m.id);
                            }}
                          >
                            Record / View Monthly Progress
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Student Documents Tab (Section 14 & Quick Action) */}
      {currentTab === 'documents' && (
        <div>
          <PageHeader
            eyebrow="Mentor"
            title="Student Documents"
            subtitle="View uploaded certificates, Student Details Form PDFs, and document archives for all assigned mentees."
            actions={
              <button
                className="btn btn-pdf btn-sm"
                onClick={() => setShowQuickPdfModal(true)}
              >
                <Download size={14} /> Download Student PDF
              </button>
            }
          />

          {mentees.length === 0 ? (
            <EmptyState
              icon={<FileCheck size={40} />}
              title="No Student Documents"
              description="Uploaded certificates and system-generated student form PDFs will appear here once mentees are assigned."
            />
          ) : (
            <div className="card">
              <div className="table-responsive">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Register No</th>
                      <th>Student Name</th>
                      <th>Department & Year</th>
                      <th>Uploaded Files</th>
                      <th>Profile PDF Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mentees.map((m) => (
                      <tr key={m.id || m._id}>
                        <td style={{ fontWeight: 700, color: 'var(--heading)' }}>{m.register_number}</td>
                        <td>
                          <strong>{m.full_name}</strong>
                          <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>{m.email}</div>
                        </td>
                        <td>
                          {m.department_code || m.department_name} • {m.year || 2} Year
                        </td>
                        <td>
                          <span className="badge badge-info" style={{ fontWeight: 700 }}>
                            {m.document_count || 0} Documents
                          </span>
                        </td>
                        <td>
                          <span className="badge badge-success" style={{ fontWeight: 600 }}>
                            Auto-Attached
                          </span>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.4rem' }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setStudentInitialTab('documents');
                                setSelectedStudentId(m.id || m._id);
                              }}
                            >
                              <FileCheck size={13} /> View Documents
                            </button>
                            <button
                              className="btn btn-pdf btn-sm"
                              onClick={() => api.pdf.downloadStudentPdf(m.id || m._id, `KSRCE_Mentee_${m.register_number}_Dossier.pdf`).catch((err) => toast.error(`Could not download the dossier: ${err?.message || 'Unknown error.'}`))}
                            >
                              <Download size={13} /> PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* AI Assistant Tab (Section 13) */}
      {currentTab === 'ai-advisor' && (
        <div>
          <div
            className="card"
            style={{
              padding: '2rem',
              borderRadius: '16px',
              background: 'linear-gradient(135deg, var(--color-navy-800) 0%, var(--color-navy-600) 100%)',
              color: '#ffffff',
              marginBottom: '1.5rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.75rem' }}>
              <div
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(197, 155, 39, 0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--color-gold-500)',
                }}
              >
                <Sparkles size={24} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.4rem', fontWeight: 800, margin: 0, color: '#ffffff' }}>
                  Faculty Mentorship AI Advisory Assistant
                </h2>
                <div style={{ fontSize: '0.85rem', color: 'var(--color-slate-300)' }}>
                  Institutional Guidance • Communication Coaching • Arrear Remediation Strategies
                </div>
              </div>
            </div>

            <p style={{ color: 'var(--color-slate-200)', fontSize: '0.925rem', maxWidth: '720px', lineHeight: 1.6 }}>
              A specialized consultative assistant for mentors. Formulate discussion agendas, design remedial action plans, and prepare personalized intervention strategies for your mentees.
            </p>

            <div style={{ marginTop: '1.25rem' }}>
              <button
                className="btn btn-gold"
                style={{ padding: '0.75rem 1.5rem', fontWeight: 700, fontSize: '0.95rem' }}
                onClick={() => setIsAiBotOpen(true)}
              >
                <Sparkles size={16} /> Open Interactive AI Advisor Chat
              </button>
            </div>
          </div>

          {/* Sample Prompts Grid */}
          <div className="card" style={{ padding: '1.5rem' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--heading)', marginBottom: '1rem' }}>
              Frequently Asked Guidance Prompts
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: '0.75rem' }}>
              {[
                "How can I improve a student's communication skills?",
                "What activities can help improve presentation skills?",
                "How should I guide a student with repeated arrears?",
                "Give me mentoring discussion points for poor attendance.",
                "Suggest questions to ask during a mentor meeting.",
                "How to motivate a student with semester 1 and 2 standing arrears?",
              ].map((prompt, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '0.85rem 1rem',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-slate-50)',
                    border: '1px solid var(--color-slate-200)',
                    fontSize: '0.875rem',
                    color: 'var(--color-slate-700)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    cursor: 'pointer',
                  }}
                  onClick={() => setIsAiBotOpen(true)}
                >
                  <span>"{prompt}"</span>
                  <ArrowRight size={14} style={{ color: 'var(--heading)', flexShrink: 0, marginLeft: '0.5rem' }} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Achievement Leaderboard Tab */}
      {currentTab === 'leaderboard' && (
        <LeaderboardView onViewStudent={(id) => openMenteeProfile(id, 'overview')} />
      )}

      {/* Reports & Exports Tab */}
      {currentTab === 'reports' && (
        <div>
          <PageHeader
            eyebrow="Faculty"
            title="Reports & Exports"
            subtitle="Download your assigned mentees' readiness, certificates and counselling actions."
          />
          <ExportCentre
            eyebrow="Mentee scope"
            title="Export Centre"
            subtitle="Every figure is generated server-side from the same services the dashboards read, and is limited to the mentees assigned to you."
          />
        </div>
      )}

      {/* Department Notifications Tab */}
      {currentTab === 'notifications' && (
        <div>
          <PageHeader
            eyebrow="Faculty"
            title="Notifications"
            subtitle="The notice goes to your own department's Head of Department. You cannot address another department."
          />

          {/* Step 16: the shared in-app inbox (the caller's OWN notifications). */}
          <NotificationCentre eyebrow="Faculty" title="Notification Centre" />

          <div className="card" style={{ marginBottom: '1.5rem' }}>
            <div className="card-header">
              <h3 className="card-title">
                <Bell size={18} /> New Notification
              </h3>
              <span className="badge badge-neutral">To: My Department HOD</span>
            </div>
            <form onSubmit={sendDepartmentNotification}>
              <div className="form-group">
                <label className="form-label">Title *</label>
                <input
                  className="form-control"
                  maxLength={150}
                  value={composeTitle}
                  onChange={(e) => setComposeTitle(e.target.value)}
                  placeholder="e.g. Lab session rescheduled this week"
                  required
                />
                <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)', marginTop: '0.25rem' }}>
                  {composeTitle.length}/150
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Message *</label>
                <textarea
                  className="form-control"
                  rows={5}
                  maxLength={2000}
                  value={composeMessage}
                  onChange={(e) => setComposeMessage(e.target.value)}
                  placeholder="Describe what your HOD needs to know."
                  required
                />
                <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)', marginTop: '0.25rem' }}>
                  {composeMessage.length}/2000
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-gold" disabled={sending}>
                  {sending ? 'Sending…' : 'Send to Department HOD'}
                </button>
              </div>
            </form>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title">
                <FileText size={18} /> Notices You Have Sent
              </h3>
              <span className="badge badge-secondary">{sentTotal} sent</span>
            </div>
            {sentNotesLoading && sentNotes.length === 0 ? (
              <p style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)', padding: '1.5rem' }}>
                Loading your sent notices…
              </p>
            ) : sentNotes.length === 0 ? (
              <EmptyState
                icon={<Bell size={28} />}
                title="Nothing sent yet"
                description="Notices you send to your department HOD are listed here with their read receipt."
              />
            ) : (
              <div className="table-responsive">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Department</th>
                      <th>Sent</th>
                      <th>HOD Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sentNotes.map((n) => (
                      <tr key={n.id}>
                        <td style={{ fontWeight: 700 }}>{n.title}</td>
                        <td>{n.department_name || '—'}</td>
                        <td>{n.created_at ? new Date(n.created_at).toLocaleString() : '—'}</td>
                        <td>
                          <span className={`badge ${n.is_read ? 'badge-success' : 'badge-warning'}`}>
                            {n.is_read ? 'Read by HOD' : 'Unread'}
                          </span>
                        </td>
                        <td>
                          <button className="btn btn-secondary btn-sm" onClick={() => setNoteDetail(n)}>
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: sent notification detail */}
      <Modal
        isOpen={Boolean(noteDetail)}
        onClose={() => setNoteDetail(null)}
        title={noteDetail ? noteDetail.title : 'Notification'}
      >
        {noteDetail ? (
          <>
            <div style={{ display: 'grid', gap: '0.5rem', fontSize: '0.875rem', color: 'var(--color-slate-600)' }}>
              <div><strong>Department:</strong> {noteDetail.department_name || '—'}</div>
              <div><strong>Sent:</strong> {noteDetail.created_at ? new Date(noteDetail.created_at).toLocaleString() : '—'}</div>
              <div>
                <strong>HOD status:</strong>{' '}
                <span className={`badge ${noteDetail.is_read ? 'badge-success' : 'badge-warning'}`}>
                  {noteDetail.is_read ? 'Read by HOD' : 'Unread'}
                </span>
              </div>
            </div>
            <div className="section-heading" style={{ marginTop: '1rem' }}>Message</div>
            <p style={{ fontSize: '0.95rem', lineHeight: 1.7, color: 'var(--color-slate-700)', whiteSpace: 'pre-wrap' }}>
              {noteDetail.message}
            </p>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setNoteDetail(null)}>
                Close
              </button>
            </div>
          </>
        ) : null}
      </Modal>

      {/* Separate AI Advisory Assistant Modal (Section 13) */}
      <MentorAiBotModal isOpen={isAiBotOpen} onClose={() => setIsAiBotOpen(false)} />

      {/* Quick PDF Download Modal */}
      <Modal
        isOpen={showQuickPdfModal}
        onClose={() => setShowQuickPdfModal(false)}
        title="Download Student Dossier PDF"
      >
        <div style={{ padding: '0.5rem 0' }}>
          <p style={{ fontSize: '0.875rem', color: 'var(--color-slate-500)', marginBottom: '1rem' }}>
            Select any assigned mentee to download their complete institutional dossier PDF including profile, academic history, arrears, and mentoring records.
          </p>

          <div className="form-group" style={{ marginBottom: '1.5rem' }}>
            <label className="form-label" style={{ fontWeight: 700 }}>Select Mentee *</label>
            <select
              className="form-control"
              value={quickPdfStudentId}
              onChange={(e) => setQuickPdfStudentId(e.target.value)}
            >
              <option value="">-- Choose an assigned mentee --</option>
              {mentees.map((m) => (
                <option key={m.id || m._id} value={m.id || m._id}>
                  {m.register_number} — {m.full_name} ({m.department_code || 'IT'} {m.batch_name || ''})
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
            <button
              className="btn btn-secondary"
              onClick={() => setShowQuickPdfModal(false)}
            >
              Cancel
            </button>
            <button
              className="btn btn-pdf"
              disabled={!quickPdfStudentId}
              onClick={() => {
                const target = mentees.find((m) => (m.id || m._id) === quickPdfStudentId);
                const regNo = target?.register_number || 'Mentee';
                api.pdf
                  .downloadStudentPdf(quickPdfStudentId, `KSRCE_Mentee_${regNo}_Dossier.pdf`)
                  .catch((err) => toast.error(`Could not download the dossier: ${err?.message || 'Unknown error.'}`));
                setShowQuickPdfModal(false);
              }}
            >
              <Download size={15} /> Download Complete Dossier PDF
            </button>
          </div>
        </div>
      </Modal>

      {/* Quick Add Counselling Modal */}
      {fiveDomainMentoringEnabled && (
      <Modal
        isOpen={showQuickCounsellingModal}
        onClose={() => setShowQuickCounsellingModal(false)}
        title="Add Mentee Mentoring Session"
      >
        <div style={{ padding: '0.5rem 0' }}>
          <p style={{ fontSize: '0.875rem', color: 'var(--color-slate-500)', marginBottom: '1rem' }}>
            Select an assigned mentee to open their mentoring record book and add an intervention record with multi-category classification and grammar assistance.
          </p>

          <div className="form-group" style={{ marginBottom: '1.5rem' }}>
            <label className="form-label" style={{ fontWeight: 700 }}>Select Mentee *</label>
            <select
              className="form-control"
              value={quickCounsellingStudentId}
              onChange={(e) => setQuickCounsellingStudentId(e.target.value)}
            >
              <option value="">-- Choose an assigned mentee --</option>
              {mentees.map((m) => (
                <option key={m.id || m._id} value={m.id || m._id}>
                  {m.register_number} — {m.full_name} ({m.counselling_count || 0} Sessions)
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
            <button
              className="btn btn-secondary"
              onClick={() => setShowQuickCounsellingModal(false)}
            >
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={!quickCounsellingStudentId}
              onClick={() => {
                const id = quickCounsellingStudentId;
                setShowQuickCounsellingModal(false);
                setStudentInitialTab('counselling');
                setSelectedStudentId(id);
              }}
            >
              <BookOpen size={15} /> Open Mentoring Desk
            </button>
          </div>
        </div>
      </Modal>
      )}

      {/* Download Overall Mentee Data (Excel .xlsx) Modal (Requirements 1, 8, 9, 10, 13, 14) */}
      {showExportModal && (
        <Modal
          isOpen={showExportModal}
          onClose={() => setShowExportModal(false)}
          title="Download Overall Mentee Data (Excel .xlsx)"
          maxWidth="560px"
        >
          <div style={{ padding: '0.5rem 0' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '1rem',
                padding: '1rem',
                background: 'var(--tone-success-bg)',
                border: '1px solid var(--tone-success-border)',
                borderRadius: '8px',
                marginBottom: '1.25rem',
              }}
            >
              <div
                style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--color-success-600)',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <FileSpreadsheet size={22} />
              </div>
              <div>
                <h4 style={{ margin: '0 0 4px', fontSize: '0.95rem', fontWeight: 700, color: 'var(--tone-success-fg)' }}>
                  K.S.R. College of Engineering — Domain-Wise Mentee Ledger
                </h4>
                <p style={{ margin: 0, fontSize: '0.825rem', color: 'var(--tone-success-fg)', lineHeight: 1.4 }}>
                  Generates an institutional spreadsheet (.xlsx) for all <strong>{mentees.length}</strong> assigned mentees formatted to exact reference specifications.
                </p>
              </div>
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  color: 'var(--color-slate-800)',
                  marginBottom: '0.4rem',
                }}
              >
                Academic Year (Optional)
              </label>
              <input
                type="text"
                className="form-control"
                placeholder="e.g. 2025-2026 (Leave empty for automatic current year)"
                value={exportAcademicYear}
                onChange={(e) => setExportAcademicYear(e.target.value)}
                style={{ fontSize: '0.85rem' }}
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)', display: 'block', marginTop: '4px' }}>
                Default automatically detects the current autonomous collegiate academic cycle.
              </span>
            </div>

            <div
              style={{
                background: 'var(--color-slate-50)',
                border: '1px solid var(--color-slate-200)',
                borderRadius: '8px',
                padding: '0.85rem 1rem',
                marginBottom: '1.5rem',
                fontSize: '0.8rem',
                color: 'var(--color-slate-600)',
              }}
            >
              <div style={{ fontWeight: 600, color: 'var(--heading)', marginBottom: '6px' }}>
                16 Institutional Columns Included:
              </div>
              <ol style={{ margin: 0, paddingLeft: '1.25rem', lineHeight: 1.5 }}>
                <li>S.NO &bull; MENTOR NAME &bull; S.NO &bull; REG NUMBER &bull; STUDENT NAME &bull; CLASS & SECTION</li>
                <li>NPTEL COMPLETED &bull; GLOBAL CERTIFICATION &bull; ALL CLEAR (Live Arrear Status)</li>
                <li>FINAL YEAR PLACED &bull; HACKATHON &bull; SYMPOSIUM &bull; OTHER STATE PROGRAMS</li>
                <li>EXTENSION ACTIVITIES &bull; EXTRA CURRICULAR &bull; AWARDS</li>
              </ol>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowExportModal(false)}
                disabled={downloadExcelState === 'generating' || downloadExcelState === 'downloading'}
              >
                Cancel
              </button>
              <ExportDropdown
                onExport={(format) => handleDownloadOverallExcel(undefined, format)}
                label={getDownloadButtonLabel()}
                disabled={downloadExcelState === 'generating' || downloadExcelState === 'downloading'}
                size="md"
                variant="navy"
                align="right"
              />
            </div>
          </div>
        </Modal>
      )}

      {/* Saturday Evidence Modal */}
      <SaturdayEvidenceModal
        isOpen={showSaturdayModal}
        onClose={() => setShowSaturdayModal(false)}
        onSaved={loadData}
      />

      {/* Saturday Meeting Details Modal */}
      {showSaturdayDetailsModal && selectedSaturdayMeeting && (
        <Modal
          isOpen={showSaturdayDetailsModal}
          onClose={() => {
            setShowSaturdayDetailsModal(false);
            setSelectedSaturdayMeeting(null);
          }}
          title={`Saturday Common Meeting — ${selectedSaturdayMeeting.meetingDate ? new Date(selectedSaturdayMeeting.meetingDate).toLocaleDateString() : 'Saturday'}`}
          maxWidth="700px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', padding: '0.5rem 0' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '0.75rem' }}>
              <div className="card" style={{ padding: '0.75rem', backgroundColor: 'var(--surface-subtle)' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>Meeting Date</div>
                <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                  {selectedSaturdayMeeting.meetingDate ? new Date(selectedSaturdayMeeting.meetingDate).toLocaleDateString() : 'Saturday'}
                </div>
              </div>
              <div className="card" style={{ padding: '0.75rem', backgroundColor: 'var(--surface-subtle)' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>Upload Date & Time</div>
                <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                  {selectedSaturdayMeeting.photo_upload_date || '—'} · {selectedSaturdayMeeting.photo_upload_time || '—'}
                </div>
              </div>
              <div className="card" style={{ padding: '0.75rem', backgroundColor: 'var(--surface-subtle)' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>Points Awarded</div>
                <div style={{ fontWeight: 700, color: 'var(--accent-text)' }}>
                  +{selectedSaturdayMeeting.totalPointsAwarded || 0} pts (+2 per present mentee)
                </div>
              </div>
            </div>

            {selectedSaturdayMeeting.discussionObservation && (
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
                  Discussion & Observation
                </div>
                <div style={{ padding: '0.65rem 0.85rem', backgroundColor: 'var(--surface-subtle)', borderRadius: '6px', fontSize: '0.875rem', color: 'var(--text-primary)' }}>
                  {selectedSaturdayMeeting.discussionObservation}
                </div>
              </div>
            )}

            {selectedSaturdayMeeting.actionPlan && (
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
                  Action Plan Agreed Upon
                </div>
                <div style={{ padding: '0.65rem 0.85rem', backgroundColor: 'var(--surface-subtle)', borderRadius: '6px', fontSize: '0.875rem', color: 'var(--text-primary)' }}>
                  {selectedSaturdayMeeting.actionPlan}
                </div>
              </div>
            )}

            {/* Evidence photos */}
            {selectedSaturdayMeeting.evidence && selectedSaturdayMeeting.evidence.length > 0 && (
              <div>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.4rem' }}>
                  Uploaded Geo-Tagged Photo Evidence (Compressed &le; 200 KB)
                </div>
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                  {selectedSaturdayMeeting.evidence.map((ev: any, idx: number) => (
                    <div key={idx} style={{ border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.5rem', backgroundColor: 'var(--surface-subtle)' }}>
                      <img
                        src={ev.file_path}
                        alt="Saturday session"
                        style={{ width: '160px', height: '120px', objectFit: 'cover', borderRadius: '6px' }}
                      />
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.35rem', textAlign: 'center' }}>
                        <div>Uploaded: {selectedSaturdayMeeting.photo_upload_date || '—'}</div>
                        <div>Time: {selectedSaturdayMeeting.photo_upload_time || '—'}</div>
                        {ev.file_size_kb && <div>Size: {ev.file_size_kb} KB</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Attendance Roster Table */}
            <div>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.4rem' }}>
                Attendance Roster ({selectedSaturdayMeeting.attendanceList?.length || 0} Assigned Mentees)
              </div>
              <div className="table-responsive" style={{ maxHeight: '240px', overflowY: 'auto' }}>
                <table className="table" style={{ margin: 0 }}>
                  <thead>
                    <tr>
                      <th>Register No</th>
                      <th>Mentee Name</th>
                      <th>Status</th>
                      <th>Points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selectedSaturdayMeeting.attendanceList || []).map((att: any, idx: number) => {
                      const isPresent = att.attendanceStatus === 'PRESENT';
                      return (
                        <tr key={idx}>
                          <td style={{ fontWeight: 700 }}>{att.registerNumber}</td>
                          <td>{att.studentName || 'Mentee'}</td>
                          <td>
                            <span className={`badge ${isPresent ? 'badge-success' : 'badge-danger'}`}>
                              {att.attendanceStatus}
                            </span>
                          </td>
                          <td style={{ fontWeight: 700, color: isPresent ? 'var(--tone-success-fg)' : 'var(--text-tertiary)' }}>
                            {isPresent ? '+2 pts' : '0 pts'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setShowSaturdayDetailsModal(false);
                  setSelectedSaturdayMeeting(null);
                }}
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

    </div>
  );
};
