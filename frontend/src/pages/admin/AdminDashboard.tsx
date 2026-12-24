import React, { useId, useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, STUDENT_PAGE_SIZES } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useFeatureFlags } from '../../context/FeatureFlagsContext';
import { Modal } from '../../components/common/Modal';
import { EmptyState } from '../../components/common/EmptyState';
import { Skeleton } from '../../components/common/Skeleton';
import { StudentDetailsView } from '../common/StudentDetailsView';
import { PageHeader } from '../../components/common/PageHeader';
import { StatDetailsModal, type StatCardKey } from '../../components/admin/StatDetailsModal';
import './SystemNotifications.css';
import { ExportDropdown } from '../../components/common/ExportDropdown';
import { AcademicYearPromotionCard } from './AcademicYearPromotionCard';

// Heavy tab-only and modal-only modules are lazy-loaded so the Admin Overview
// shell downloads only what it needs on first paint.
const AdminMentoringDashboard = lazy(() =>
  import('./AdminMentoringDashboard').then((m) => ({ default: m.AdminMentoringDashboard }))
);
const AdminHodManagement = lazy(() =>
  import('./AdminHodManagement').then((m) => ({ default: m.AdminHodManagement }))
);
const AdminDirectorManagement = lazy(() =>
  import('./AdminDirectorManagement').then((m) => ({ default: m.AdminDirectorManagement }))
);
const PasswordResetRequestsCenter = lazy(() =>
  import('../../components/admin/PasswordResetRequestsCenter').then((m) => ({
    default: m.PasswordResetRequestsCenter,
  }))
);
const AdminInternalMarks = lazy(() =>
  import('./AdminInternalMarks').then((m) => ({ default: m.AdminInternalMarks }))
);
const AdminSubjectManagement = lazy(() =>
  import('./AdminSubjectManagement').then((m) => ({ default: m.AdminSubjectManagement }))
);
const AdminStudentDocuments = lazy(() =>
  import('./AdminStudentDocuments').then((m) => ({ default: m.AdminStudentDocuments }))
);
const AdminBulkUpload = lazy(() =>
  import('./AdminBulkUpload').then((m) => ({ default: m.AdminBulkUpload }))
);
const EarlyWarningDashboard = lazy(() =>
  import('../../components/earlyWarning/EarlyWarningDashboard').then((m) => ({
    default: m.EarlyWarningDashboard,
  }))
);
const FollowUpCenter = lazy(() =>
  import('../../components/followUps/FollowUpCenter').then((m) => ({ default: m.FollowUpCenter }))
);
const GrowthPlanCenter = lazy(() =>
  import('../../components/growthPlan/GrowthPlanCenter').then((m) => ({
    default: m.GrowthPlanCenter,
  }))
);
const PlacementReadinessView = lazy(() =>
  import('../../components/placement/PlacementReadinessView').then((m) => ({
    default: m.PlacementReadinessView,
  }))
);
const PlacementReadinessControlView = lazy(() =>
  import('../../components/placement/PlacementReadinessControlView').then((m) => ({
    default: m.PlacementReadinessControlView,
  }))
);
const CertificateCenter = lazy(() =>
  import('../../components/certificates/CertificateCenter').then((m) => ({
    default: m.CertificateCenter,
  }))
);
const NotificationCentre = lazy(() =>
  import('../../components/notifications/NotificationCentre').then((m) => ({
    default: m.NotificationCentre,
  }))
);
const ExportCentre = lazy(() =>
  import('../../components/reports/ExportCentre').then((m) => ({ default: m.ExportCentre }))
);
const MentorCopilot = lazy(() =>
  import('../../components/ai/MentorCopilot').then((m) => ({ default: m.MentorCopilot }))
);
const BulkAssignMentees = lazy(() =>
  import('../../components/mentorship/BulkAssignMentees').then((m) => ({
    default: m.BulkAssignMentees,
  }))
);
const SnhDashboard = lazy(() =>
  import('../../components/snh/SnhDashboard').then((m) => ({ default: m.SnhDashboard }))
);
import { useRowSelection } from '../../hooks/useRowSelection';
import { BulkActionBar, type BulkBusyAction } from '../../components/bulk/BulkActionBar';
import { BulkDeleteModal } from '../../components/bulk/BulkDeleteModal';
import { SelectionCheckbox } from '../../components/bulk/SelectionCheckbox';
import { facultyMatchesQuery } from '../../utils/facultySearch';
import { studentMatchesQuery } from '../../utils/studentSearch';
import { hasActiveMentor, mentorLabel } from '../../utils/studentMentor';
import { ScopeFilterBar, type ScopeSelection, type DepartmentOption } from '../../components/common/ScopeFilterBar';
import { renderBloodGroupOptions, normalizeBloodGroup } from '../../utils/bloodGroup';
import {
  DashboardSkeleton,
  FacultySkeleton,
  ReportsSkeleton,
} from '../../components/common/SkeletonLoader';
import { NetworkErrorState } from '../error/NetworkErrorState';
import { ServiceUnavailableState } from '../error/ServiceUnavailableState';
import { ServerErrorState } from '../error/ServerErrorState';
import './AdminStudentsManagement.css';
import {
  Users,
  GraduationCap,
  CalendarCheck2,
  FileText,
  UserCheck,
  UserCog,
  ShieldAlert,
  BarChart3,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  Clock,
  Download,
  Settings,
  Key,
  Copy,
  Check,
  UserPlus,
  Eye,
  Edit,
  X,
  Trash2,
  School,
  FileCheck,
  FileSpreadsheet,
  Award,
  Bell,
  History,
  BookOpen,
  AlertCircle,
  Send,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  RotateCcw,
  SlidersHorizontal,
  UserX,
  Loader2,
} from 'lucide-react';

interface AdminDashboardProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
}

/**
 * UI-only presentation helpers for the Student Master directory. Every figure
 * shown by these components comes from the existing student/department APIs;
 * no placeholder or invented institutional data is introduced.
 */
interface StudentDirectorySummary {
  total: number;
  active: number;
  inactive: number;
  departments: number;
}

/** Derive the four directory metrics from the full roster returned by the API. */
const buildStudentDirectorySummary = (rows: any[]): StudentDirectorySummary => {
  const active = rows.filter((row) => row.is_active === 1 || row.isActive === true).length;
  const departments = new Set(
    rows
      .map((row) => row.department_id || row.departmentId || row.department_code || '')
      .filter(Boolean)
  ).size;
  return {
    total: rows.length,
    active,
    inactive: rows.length - active,
    departments,
  };
};

const StudentDirectorySkeleton: React.FC = () => (
  <div className="asm-page" aria-busy="true" aria-label="Loading student management">
    <div className="asm-skeleton-heading">
      <Skeleton height="0.8rem" width="9rem" borderRadius="4px" />
      <Skeleton height="2rem" width="19rem" borderRadius="8px" />
      <Skeleton height="0.95rem" width="30rem" borderRadius="6px" />
    </div>
    <div className="asm-summary-grid">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton key={index} variant="card" height="132px" borderRadius="14px" />
      ))}
    </div>
    <Skeleton height="112px" borderRadius="14px" style={{ marginBottom: '1.25rem' }} />
    <Skeleton variant="table" rows={7} borderRadius="14px" />
  </div>
);

const studentInitials = (value?: string): string => {
  const parts = (value || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase();
};

const studentAvatarTone = (value?: string): string => {
  const seed = value || '';
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 997;
  return `asm-avatar-${hash % 5}`;
};

const StudentSummaryCard: React.FC<{
  label: string;
  value: number | null;
  note: string;
  icon: React.ReactNode;
  tone: 'navy' | 'green' | 'slate' | 'gold';
  loading: boolean;
}> = ({ label, value, note, icon, tone, loading }) => (
  <article className={`asm-summary-card asm-summary-${tone}`} aria-live="polite">
    <div className="asm-summary-top">
      <span className="asm-summary-icon" aria-hidden="true">{icon}</span>
      <span className="asm-summary-label">{label}</span>
    </div>
    <div className="asm-summary-value">
      {loading ? (
        <Skeleton height="1.75rem" width="4.5rem" borderRadius="6px" />
      ) : (
        value === null ? '—' : value.toLocaleString()
      )}
    </div>
    <span className="asm-summary-note">{note}</span>
  </article>
);

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ currentTab, onSelectTab }) => {
  const toast = useToast();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { fiveDomainMentoringEnabled, refreshFeatureFlags } = useFeatureFlags();
  // Server-side authorisation is the real gate (the endpoint returns 403 for any
  // non-admin). This flag only keeps the control out of the UI for other roles.
  const isAdmin = user?.role === 'ADMIN';
  // Directors share the Admin operational surface. Director account management
  // and password resets remain strictly gated on `isAdmin`.
  const isLeadership = user?.role === 'ADMIN' || user?.role === 'DIRECTOR';
  // Mirrors `currentTab` for use inside `loadData` without adding it to that
  // callback's dependency list (which would re-fetch the whole admin shell on
  // every tab change). The mentoring dashboard loads its own college-wide data.
  const currentTabRef = useRef(currentTab);
  currentTabRef.current = currentTab;
  const [stats, setStats] = useState<any>(null);
  const [students, setStudents] = useState<any[]>([]);
  const [faculty, setFaculty] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | null>(null);

  // Additional institutional tabs state
  const [schools, setSchools] = useState<any[]>([]);
  const [schoolSearchQuery, setSchoolSearchQuery] = useState('');
  const [schoolDistrictFilter, setSchoolDistrictFilter] = useState('');

  const [meetings, setMeetings] = useState<any[]>([]);
  const [notifTriggerLoading, setNotifTriggerLoading] = useState(false);
  const [notifTriggerSuccess, setNotifTriggerSuccess] = useState<string | null>(null);

  const [selectedPdfStudentId, setSelectedPdfStudentId] = useState<string>('');
  const [pdfDownloading, setPdfDownloading] = useState(false);

  // Selected student for details view
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  // Selected student for the Student Documents tab's dedicated viewer. Kept
  // separate from `selectedStudentId` so the documents flow never redirects to
  // the full Student Profile.
  const [documentsStudent, setDocumentsStudent] = useState<any | null>(null);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDept, setSelectedDept] = useState('');
  const [selectedBatch, setSelectedBatch] = useState('');

  // -------------------------------------------------------------------------
  // Students Master directory — server-side pagination over the FULL dataset.
  // These are intentionally separate from `searchQuery`/`filteredStudents`
  // above, which still drive the (client-side) Student Documents tab.
  // -------------------------------------------------------------------------
  const [directoryRows, setDirectoryRows] = useState<any[]>([]);
  const [directoryTotal, setDirectoryTotal] = useState(0);
  const [directoryPage, setDirectoryPage] = useState(1);
  const [directoryLimit, setDirectoryLimit] = useState(50);
  const [directoryTotalPages, setDirectoryTotalPages] = useState(1);
  const [directorySearchInput, setDirectorySearchInput] = useState('');
  const [directorySearch, setDirectorySearch] = useState('');
  // Department + academic year are resolved by the Students API. The same
  // selection is reused by the student export and the Student Documents view.
  const [directoryScope, setDirectoryScope] = useState<ScopeSelection>({
    departmentId: '',
    departmentCode: '',
    academicYear: '',
  });
  const [directoryBatch, setDirectoryBatch] = useState('');
  const [directoryYear, setDirectoryYear] = useState('');
  const [directorySection, setDirectorySection] = useState('');
  const [directoryStatus, setDirectoryStatus] = useState('');
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [directorySummary, setDirectorySummary] = useState<StudentDirectorySummary | null>(null);
  const [directorySummaryLoading, setDirectorySummaryLoading] = useState(false);
  const directorySummaryRequest = useRef(0);
  const directoryFilterHeadingId = useId();

  // Faculty / Mentor Master and the meetings monitor keep their own scope.
  const [facultyScope, setFacultyScope] = useState<ScopeSelection>({
    departmentId: '',
    departmentCode: '',
    academicYear: '',
  });
  const [meetingScope, setMeetingScope] = useState<ScopeSelection>({
    departmentId: '',
    departmentCode: '',
    academicYear: '',
  });
  const facultyScopeRef = useRef(facultyScope);
  facultyScopeRef.current = facultyScope;
  const meetingScopeRef = useRef(meetingScope);
  meetingScopeRef.current = meetingScope;

  const scopeDepartments: DepartmentOption[] = departments.map((d: any) => ({
    id: d.id,
    name: d.name,
    code: d.code,
  }));

  /**
   * Department label for a faculty row in the Mentor Assignment desk.
   *
   * `GET /api/admin/faculty` resolves each faculty member's department against
   * the master and returns `department_name` / `department_code`; it does NOT
   * return `dept_name`, which is why that column rendered blank. If a row has a
   * stale department reference, resolve its id against the department master
   * that is already loaded on this page. Never fall back to a guessed code.
   */
  const facultyDepartmentLabel = (f: any): string => {
    const name = String(f?.department_name ?? '').trim();
    const code = String(f?.department_code ?? f?.departmentCode ?? '').trim();
    if (name && code && code.toUpperCase() !== name.toUpperCase()) return `${name} (${code})`;
    if (name || code) return name || code;

    const id = String(f?.department_id ?? f?.departmentId ?? '').trim();
    const master = id
      ? departments.find((d: any) => String(d?.id ?? d?._id ?? '') === id)
      : undefined;
    const masterName = String(master?.name ?? '').trim();
    const masterCode = String(master?.code ?? '').trim();
    if (masterName && masterCode && masterCode.toUpperCase() !== masterName.toUpperCase()) {
      return `${masterName} (${masterCode})`;
    }
    return masterName || masterCode || 'Not Assigned';
  };

  /** Drop blank scope values so endpoints can keep their unfiltered default. */
  const scopeParams = (scope: ScopeSelection): Record<string, string> => ({
    ...(scope.departmentId ? { departmentId: scope.departmentId } : {}),
    ...(scope.departmentCode ? { departmentCode: scope.departmentCode } : {}),
    ...(scope.academicYear ? { academicYear: scope.academicYear } : {}),
  });

  const loadFaculty = useCallback(async () => {
    try {
      const res = await api.admin.getFaculty(facultyScopeRef.current);
      if (res.success) setFaculty(res.data);
    } catch (err) {
      console.error('Failed to load faculty directory:', err);
    }
  }, []);

  const loadMeetings = useCallback(async () => {
    try {
      const res = await api.meetings.list(scopeParams(meetingScopeRef.current));
      if (res.success && Array.isArray(res.data)) setMeetings(res.data);
    } catch (err) {
      console.error('Failed to load meetings:', err);
    }
  }, []);

  useEffect(() => {
    loadFaculty();
  }, [loadFaculty, facultyScope.departmentId, facultyScope.departmentCode, facultyScope.academicYear]);

  useEffect(() => {
    loadMeetings();
  }, [loadMeetings, meetingScope.departmentId, meetingScope.departmentCode, meetingScope.academicYear]);

  // ── Faculty / Mentors + Mentor Assignment Desk search ──────────────────────
  // Client-side over the already-loaded, role-scoped `faculty` list (the API
  // returns only what this account may see). Kept separate from the Student
  // Master directory search above. Neither screen paginates: the whole eligible
  // set arrives in one request, so there is no page to reset on a query change.
  const [facultySearch, setFacultySearch] = useState('');
  const [mentorSearch, setMentorSearch] = useState('');

  // ── Mentoring Records (counselling tab) search + pagination ────────────────
  // Client-side over the already-loaded, role-scoped roster: the whole eligible
  // set arrives in ONE request when the dashboard loads, so a keystroke never
  // refetches the directory. The applied query is debounced (250 ms) so the
  // table, the "Showing X of Y students" count and the pager all settle once
  // typing stops, and the page snaps back to 1 whenever the query changes so a
  // narrowed search can never land on an empty later page.
  const [mentoringSearchInput, setMentoringSearchInput] = useState('');
  const [mentoringSearch, setMentoringSearch] = useState('');
  const [mentoringPage, setMentoringPage] = useState(1);
  const [mentoringLimit, setMentoringLimit] = useState<number>(25);

  useEffect(() => {
    const handler = setTimeout(() => {
      setMentoringSearch((prev) => (prev === mentoringSearchInput ? prev : mentoringSearchInput));
      setMentoringPage(1);
    }, 250);
    return () => clearTimeout(handler);
  }, [mentoringSearchInput]);

  const clearMentoringSearch = useCallback(() => {
    setMentoringSearchInput('');
    setMentoringSearch('');
    setMentoringPage(1);
  }, []);

  // Search and every directory filter are resolved by the API so that they
  // cover the whole dataset, not just the rows already on screen. The backend
  // returns the real `total` from countDocuments(), which drives both the header
  // count and the "Showing X-Y of Z students" range.
  const loadDirectory = useCallback(async () => {
    setDirectoryLoading(true);
    setDirectoryError(null);
    try {
      const params: Record<string, string> = {
        page: String(directoryPage),
        limit: String(directoryLimit),
      };
      if (directorySearch.trim()) params.search = directorySearch.trim();
      if (directoryScope.departmentId) params.departmentId = directoryScope.departmentId;
      if (directoryScope.departmentCode) params.departmentCode = directoryScope.departmentCode;
      if (directoryScope.academicYear) params.academicYear = directoryScope.academicYear;
      if (directoryBatch) params.batchId = directoryBatch;
      if (directoryYear) params.year = directoryYear;
      if (directorySection) params.section = directorySection;
      // Status is only sent when the user explicitly selects one, so the default
      // view continues to show both active and inactive student accounts.
      if (directoryStatus) params.isActive = directoryStatus;

      const res = await api.students.list(params);
      if (res.success) {
        setDirectoryRows(res.data?.students || []);
        setDirectoryTotal(res.data?.total || 0);
        const maxPage = Math.max(1, res.data?.pages || 1);
        setDirectoryTotalPages(maxPage);
        // Guard against a page that no longer exists (rows removed, or a filter
        // narrowed the result set while we were sitting on a later page).
        if (directoryPage > maxPage) {
          setDirectoryPage(maxPage);
          return;
        }
      }
    } catch (err: any) {
      console.error('Failed to load student directory:', err);
      setDirectoryError(err?.message || 'Failed to load students directory.');
      setDirectoryRows([]);
      setDirectoryTotal(0);
      setDirectoryTotalPages(1);
    } finally {
      setDirectoryLoading(false);
    }
  }, [
    directoryPage,
    directoryLimit,
    directorySearch,
    directoryScope.departmentId,
    directoryScope.departmentCode,
    directoryScope.academicYear,
    directoryBatch,
    directoryYear,
    directorySection,
    directoryStatus,
  ]);

  // Debounce the search box so typing does not fire a request per keystroke.
  useEffect(() => {
    if (directorySearchInput === directorySearch) return;
    const handler = setTimeout(() => {
      setDirectorySearch(directorySearchInput);
      setDirectoryPage(1);
    }, 300);
    return () => clearTimeout(handler);
  }, [directorySearchInput, directorySearch]);

  useEffect(() => {
    if (currentTab !== 'students') return;
    loadDirectory();
  }, [currentTab, loadDirectory]);

  // "Showing X-Y of Z students" bounds.
  const directoryFrom = directoryTotal === 0 ? 0 : (directoryPage - 1) * directoryLimit + 1;
  const directoryTo = Math.min(directoryPage * directoryLimit, directoryTotal);

  // Year and section options come from the already-loaded API roster. No hard-coded
  // academic structure is introduced by this presentation layer; a selected value
  // is kept in the list even if the current roster no longer contains it.
  const directoryYearOptions = Array.from(
    new Set([
      ...students.map((s: any) => Number(s.year)),
      ...directoryRows.map((s: any) => Number(s.year)),
      ...(directoryYear ? [Number(directoryYear)] : []),
    ])
  )
    .filter((year: number) => Number.isInteger(year) && year >= 1 && year <= 4)
    .sort((a: number, b: number) => a - b);
  const directorySectionOptions = Array.from(
    new Set([
      ...students.map((s: any) => String(s.section || '').trim().toUpperCase()),
      ...directoryRows.map((s: any) => String(s.section || '').trim().toUpperCase()),
      ...(directorySection ? [directorySection.toUpperCase()] : []),
    ])
  )
    .filter(Boolean)
    .sort();

  const hasDirectoryFilters = Boolean(
    directorySearchInput ||
      directoryScope.departmentId ||
      directoryScope.departmentCode ||
      directoryScope.academicYear ||
      directoryBatch ||
      directoryYear ||
      directorySection ||
      directoryStatus
  );

  const clearAllDirectoryFilters = useCallback(() => {
    setDirectorySearchInput('');
    setDirectorySearch('');
    setDirectoryScope({ departmentId: '', departmentCode: '', academicYear: '' });
    setDirectoryBatch('');
    setDirectoryYear('');
    setDirectorySection('');
    setDirectoryStatus('');
    setDirectoryPage(1);
  }, []);

  // Identity Edit Requests
  const [identityEditRequests, setIdentityEditRequests] = useState<any[]>([]);
  const [loadingEditRequests, setLoadingEditRequests] = useState(false);
  const [identityRequestFilter, setIdentityRequestFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [selectedEditRequest, setSelectedEditRequest] = useState<any | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewAction, setReviewAction] = useState<'APPROVED' | 'REJECTED'>('APPROVED');
  const [submittingReview, setSubmittingReview] = useState(false);

  // Modals
  const [showAddStudentModal, setShowAddStudentModal] = useState(false);
  const [showAddFacultyModal, setShowAddFacultyModal] = useState(false);
  const [showReassignModal, setShowReassignModal] = useState(false);
  const [showAddDeptModal, setShowAddDeptModal] = useState(false);
  const [newDeptForm, setNewDeptForm] = useState({ code: '', name: '' });

  // Assign Mentees modal state
  const [assignMenteesTarget, setAssignMenteesTarget] = useState<any | null>(null);
  // View Mentees modal state
  const [viewMenteesTarget, setViewMenteesTarget] = useState<any | null>(null);
  // Bulk Upload & Assign Mentees modal state
  const [showBulkAssign, setShowBulkAssign] = useState(false);
  // Overview statistics-card drill-down: which card's records are open (null = closed).
  const [statCard, setStatCard] = useState<StatCardKey | null>(null);

  // A drill-down already open when Admin disables the feature must close too.
  useEffect(() => {
    if (!fiveDomainMentoringEnabled && statCard === 'mentoringSessions') setStatCard(null);
  }, [fiveDomainMentoringEnabled, statCard]);

  // Form states
  const [newStudentForm, setNewStudentForm] = useState({
    fullName: '',
    registerNumber: '',
    departmentId: '',
    batchId: '',
    username: '',
    temporaryPassword: '',
    isActive: 1,
  });

  // Credentials dialog state
  const [createdStudentCredentials, setCreatedStudentCredentials] = useState<any | null>(null);
  const [showCredentialsModal, setShowCredentialsModal] = useState(false);
  const [copiedCredentials, setCopiedCredentials] = useState(false);

  // Reset password dialog state
  const [resetPasswordModalData, setResetPasswordModalData] = useState<{ studentId: string; registerNumber: string; studentName: string } | null>(null);
  const [tempNewPassword, setTempNewPassword] = useState('');
  const [showResetPasswordModal, setShowResetPasswordModal] = useState(false);

  // Edit Student Modal state
  const [editStudentTarget, setEditStudentTarget] = useState<any | null>(null);
  const [savingStudent, setSavingStudent] = useState(false);
  const [editStudentForm, setEditStudentForm] = useState({
    fullName: '',
    registerNumber: '',
    departmentId: '',
    batchId: '',
    mobileNumber: '',
    email: '',
    residentialType: 'DAY_SCHOLAR',
    bloodGroup: '',
    dob: '',
    address: '',
    fatherName: '',
    fatherContact: '',
    motherName: '',
    motherContact: '',
    isActive: 1,
    newPassword: '',
  });

  // Delete Confirmation Modals state
  const [deleteStudentTarget, setDeleteStudentTarget] = useState<any | null>(null);
  const [deletingStudent, setDeletingStudent] = useState(false);
  const [deleteFacultyTarget, setDeleteFacultyTarget] = useState<any | null>(null);
  const [deletingFaculty, setDeletingFaculty] = useState(false);

  // ── Bulk selection (Student Master + Faculty / Mentors) ────────────────────
  // Selection is keyed by record id (see useRowSelection), so it survives
  // pagination and a data refresh and never "jumps" to a different record when
  // row positions change. It is cleared whenever the eligible population
  // changes (a filter is applied, or the tab is switched).
  const studentSelection = useRowSelection();
  const facultySelection = useRowSelection();
  const [bulkBusy, setBulkBusy] = useState<BulkBusyAction>(null);
  const [bulkDeleteScope, setBulkDeleteScope] = useState<'students' | 'faculty' | null>(null);
  // Total eligible records for the current student filter (from the API), so
  // "Select all" can offer the whole set rather than only the visible page.
  const [studentEligibleTotal, setStudentEligibleTotal] = useState<number | null>(null);

  // Faculty Department Reassignment — ADMIN only. The two-step dialog picks a
  // new department, then shows an explicit confirmation. The backend keeps
  // every existing mentee assignment intact; this admin later reassigns those
  // mentees through the Mentor Reassignment desk.
  const [reassignDeptTarget, setReassignDeptTarget] = useState<any | null>(null);
  const [reassignDeptNewId, setReassignDeptNewId] = useState('');
  const [reassignDeptStep, setReassignDeptStep] = useState<'select' | 'confirm'>('select');
  const [savingReassignDept, setSavingReassignDept] = useState(false);

  const [newFacultyForm, setNewFacultyForm] = useState({
    username: '',
    fullName: '',
    email: '',
    departmentId: '',
    employeeId: '',
    designation: 'Assistant Professor',
    cabinLocation: 'IT Block Cabin 201',
    phoneNumber: '',
  });

  const [reassignForm, setReassignForm] = useState({
    studentId: '',
    newMentorId: '',
    reasonForChange: 'Academic restructuring and faculty research sabbatical',
    effectiveDate: new Date().toISOString().split('T')[0],
  });

  const [settingsForm, setSettingsForm] = useState({
    meetingDay: 'Saturday',
    meetingTime: '10:30 AM',
    meetingLocation: 'Faculty Cabin / Mentoring Room',
  });

  const [maintenanceForm, setMaintenanceForm] = useState({
    maintenanceTitle: '',
    maintenanceMessage: '',
    maintenanceEta: '',
    maintenanceContact: '',
  });

  // ── Admin Master Excel Export state (Students Master & Faculty / Mentors) ──
  const [excelExportBusy, setExcelExportBusy] = useState<
    | null
    | 'students-all'
    | 'students-filtered'
    | 'faculty-all'
    | 'faculty-filtered'
    | 'mentors-all'
    | 'mentors-filtered'
    | 'combined-all'
  >(null);
  const isAdminExcelExportAllowed = user?.role === 'ADMIN' || user?.role === 'DIRECTOR';

  const runAdminExcelExport = async (
    key: NonNullable<typeof excelExportBusy>,
    label: string,
    executor: () => Promise<{ filename: string; rowCount: number | null }>
  ) => {
    if (excelExportBusy) return;
    setExcelExportBusy(key);
    try {
      const { filename, rowCount } = await executor();
      const countText =
        rowCount !== null ? ` (${rowCount.toLocaleString()} record${rowCount === 1 ? '' : 's'})` : '';
      toast.success(`Downloaded ${filename}${countText}.`, `${label} ready`);
    } catch (err: any) {
      toast.error(err?.message || `Failed to export ${label}.`, 'Excel export failed');
    } finally {
      setExcelExportBusy(null);
    }
  };

  const fetchEditRequests = async () => {
    setLoadingEditRequests(true);
    try {
      const res = await api.admin.getEditRequests();
      if (res.success && res.data) {
        setIdentityEditRequests(res.data);
      }
    } catch (err: any) {
      console.error('Failed to load identity edit requests:', err);
    } finally {
      setLoadingEditRequests(false);
    }
  };

  const handleReviewEditRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEditRequest) return;
    setSubmittingReview(true);
    try {
      const res = await api.admin.reviewEditRequest(selectedEditRequest._id || selectedEditRequest.id, {
        status: reviewAction,
        reviewNotes: reviewNotes.trim() || undefined,
        action: reviewAction === 'APPROVED' ? 'APPROVE' : 'REJECT',
        adminComments: reviewNotes.trim() || undefined,
      });
      if (res.success) {
        toast.success(`Identity correction request ${reviewAction === 'APPROVED' ? 'approved & updated' : 'rejected'}.`);
        setSelectedEditRequest(null);
        setReviewNotes('');
        await fetchEditRequests();
        // Refresh students list to reflect changes immediately
        const studentsRes = await api.students.list();
        if (studentsRes.success) setStudents(studentsRes.data?.students || []);
      } else {
        toast.error(res.message || 'Failed to review request.');
      }
    } catch (err: any) {
      toast.error('Error reviewing request: ' + err.message);
    } finally {
      setSubmittingReview(false);
    }
  };

  const loadData = async () => {
    // The college-wide mentoring dashboard is a self-contained screen with its
    // own endpoints and loaders. Skip the admin shell fetch while it is active.
    if (currentTabRef.current.startsWith('mentoring-')) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [statsRes, studentsRes, facultyRes, deptsRes, batchesRes, auditRes, settingsRes, meetingsRes, schoolsRes, editReqsRes] =
        await Promise.all([
          api.admin.getStats(),
          api.students.list(),
          api.admin.getFaculty(facultyScopeRef.current),
          api.admin.getDepartments(),
          api.admin.getBatches(),
          api.audit.list({ limit: '30' }),
          api.admin.getSettings(),
          api.meetings.list(scopeParams(meetingScopeRef.current)).catch(() => ({ success: false, data: [] })),
          api.schools.list({ limit: 100 }).catch(() => ({ success: false, data: { schools: [] } })),
          api.admin.getEditRequests().catch(() => ({ success: false, data: [] })),
        ]);

      if (statsRes.success) setStats(statsRes.data);
      // No `limit` => the API returns the complete roster, not a truncated page.
      // This feeds the non-directory tabs (assignment, reassignment,
      // counselling, meetings, notifications, documents).
      if (studentsRes.success) {
        const roster = studentsRes.data?.students || [];
        setStudents(roster);
        // The directory cards read only this unfiltered, un-paginated roster.
        setDirectorySummary(buildStudentDirectorySummary(roster));
        setDirectorySummaryLoading(false);
      }
      if (facultyRes.success) setFaculty(facultyRes.data);
      if (editReqsRes.success && editReqsRes.data) setIdentityEditRequests(editReqsRes.data);
      if (deptsRes.success) {
        setDepartments(deptsRes.data);
        const itDept = deptsRes.data.find((d: any) => d.code === 'IT') || deptsRes.data[0];
        if (itDept) {
          setNewStudentForm(prev => ({ ...prev, departmentId: prev.departmentId || itDept.id }));
          setNewFacultyForm(prev => ({ ...prev, departmentId: prev.departmentId || itDept.id }));
        }
      }
      if (batchesRes.success) {
        setBatches(batchesRes.data);
        if (batchesRes.data.length > 0) {
          setNewStudentForm(prev => ({ ...prev, batchId: prev.batchId || batchesRes.data[0].id }));
        }
      }
      if (auditRes.success) setAuditLogs(auditRes.data);
      if (meetingsRes.success && Array.isArray(meetingsRes.data)) setMeetings(meetingsRes.data);
      if (schoolsRes.success && schoolsRes.data?.schools) setSchools(schoolsRes.data.schools);
      if (settingsRes.success && settingsRes.data?.map) {
        setSettings(settingsRes.data.map);
        setSettingsForm({
          meetingDay: settingsRes.data.map.saturday_meeting_day || 'Saturday',
          meetingTime: settingsRes.data.map.saturday_meeting_time || '10:30 AM',
          meetingLocation: settingsRes.data.map.saturday_meeting_location || 'Faculty Cabin',
        });
        setMaintenanceForm({
          maintenanceTitle: settingsRes.data.map.maintenance_title || '',
          maintenanceMessage: settingsRes.data.map.maintenance_message || '',
          maintenanceEta: settingsRes.data.map.maintenance_eta || '',
          maintenanceContact: settingsRes.data.map.maintenance_contact || '',
        });
      }
    } catch (err: any) {
      console.error('Failed to load admin data:', err);
      setLoadError(err instanceof ApiError ? err : new ApiError(500, err?.message));
      setDirectorySummary(null);
      setDirectorySummaryLoading(false);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  /** Populate the summary cards if the shell was first opened on another tab. */
  const loadDirectorySummary = useCallback(async () => {
    const requestId = directorySummaryRequest.current + 1;
    directorySummaryRequest.current = requestId;
    setDirectorySummaryLoading(true);
    try {
      const res = await api.students.list();
      if (requestId !== directorySummaryRequest.current) return;
      if (res.success) {
        const roster = res.data?.students || [];
        setStudents(roster);
        setDirectorySummary(buildStudentDirectorySummary(roster));
      } else {
        setDirectorySummary(null);
      }
    } catch (err: any) {
      console.error('Failed to load student summary:', err);
      if (requestId === directorySummaryRequest.current) setDirectorySummary(null);
    } finally {
      if (requestId === directorySummaryRequest.current) setDirectorySummaryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (currentTab !== 'students' || loading || loadError) return;
    if (directorySummary || directorySummaryRequest.current > 0) return;
    loadDirectorySummary();
  }, [currentTab, loading, loadError, directorySummary, loadDirectorySummary]);

  // ── Global "Delete All Documents" (Admin only) ────────────────────────────
  const [showDeleteAllDocsModal, setShowDeleteAllDocsModal] = useState(false);
  const [deletingAllDocs, setDeletingAllDocs] = useState(false);
  // Synchronous in-flight latch: `disabled` alone cannot stop a double-click,
  // because two clicks can both land before React re-renders with the new state.
  const deleteAllDocsInFlight = useRef(false);

  const handleDeleteAllDocuments = async () => {
    if (!isLeadership) return;
    if (deleteAllDocsInFlight.current) return;
    deleteAllDocsInFlight.current = true;
    setDeletingAllDocs(true);

    try {
      const res = await api.admin.deleteAllDocuments();
      if (res.success) {
        // Only update the UI after the backend operation has actually succeeded.
        setShowDeleteAllDocsModal(false);

        const d = res.data || {};
        const summary: string[] = [`${d.documentsDeleted ?? 0} document record(s)`];
        summary.push(`${d.filesDeleted ?? 0} file(s) removed`);
        if (d.filesNotDeleted) {
          summary.push(`${d.filesNotDeleted} file(s) could not be removed`);
        }

        toast.success(res.message || `All documents deleted: ${summary.join(', ')}.`);
        // Refresh the document list and the Uploaded Documents count.
        await loadData();
      } else {
        toast.error(res.message || 'Failed to delete all documents.');
      }
    } catch (err: any) {
      toast.error('Failed to delete all documents: ' + (err?.message || 'Unknown error.'));
    } finally {
      deleteAllDocsInFlight.current = false;
      setDeletingAllDocs(false);
    }
  };

  // Handle Add Student (Admin creates basic identity only)
  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...newStudentForm,
        username: newStudentForm.username ? newStudentForm.username.trim() : newStudentForm.registerNumber.trim(),
      };
      const res = await api.students.create(payload);
      setShowAddStudentModal(false);
      loadData();
      loadDirectory();
      if (res.success && res.data) {
        const deptObj = departments.find(d => d.id === newStudentForm.departmentId);
        const batchObj = batches.find(b => b.id === newStudentForm.batchId);
        setCreatedStudentCredentials({
          fullName: newStudentForm.fullName,
          registerNumber: res.data.registerNumber || newStudentForm.registerNumber,
          department: deptObj ? `${deptObj.name} (${deptObj.code})` : 'CSE Department',
          batch: batchObj ? batchObj.name : '2023-2027',
          username: res.data.username || payload.username,
          temporaryPassword: res.data.temporaryPassword || newStudentForm.temporaryPassword,
          studentId: res.data.studentId,
          isActive: newStudentForm.isActive === 1 ? 'Active' : 'Inactive',
        });
        setCopiedCredentials(false);
        setShowCredentialsModal(true);
        // Reset form
        const itDept = departments.find(d => d.code === 'IT') || departments[0];
        setNewStudentForm({
          fullName: '',
          registerNumber: '',
          departmentId: itDept?.id || '',
          batchId: batches[0]?.id || '',
          username: '',
          temporaryPassword: '',
          isActive: 1,
        });
      } else {
        toast.success('Student account created successfully.');
      }
    } catch (err: any) {
      toast.error('Error creating student account: ' + err.message);
    }
  };

  // Handle Reset Password
  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordModalData) return;
    try {
      const res = await api.students.resetPassword(resetPasswordModalData.studentId, tempNewPassword);
      if (res.success) {
        const oneTimePassword =
          (res.data as { newPassword?: string } | undefined)?.newPassword || tempNewPassword;
        toast.success(`Password for student ${resetPasswordModalData.registerNumber} (${resetPasswordModalData.studentName}) reset to: ${oneTimePassword}`);
        setShowResetPasswordModal(false);
      } else {
        toast.error(res.message || 'Failed to reset password.');
      }
    } catch (err: any) {
      toast.error('Error resetting password: ' + err.message);
    }
  };

  // Handle Save (Edit) Student
  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStudentTarget) return;
    setSavingStudent(true);
    try {
      const payload: any = {
        fullName: editStudentForm.fullName,
        mobileNumber: editStudentForm.mobileNumber,
        email: editStudentForm.email,
        residentialType: editStudentForm.residentialType,
        bloodGroup: editStudentForm.bloodGroup,
        dob: editStudentForm.dob,
        address: editStudentForm.address,
        fatherName: editStudentForm.fatherName,
        fatherContact: editStudentForm.fatherContact,
        motherName: editStudentForm.motherName,
        motherContact: editStudentForm.motherContact,
        registerNumber: editStudentForm.registerNumber,
        departmentId: editStudentForm.departmentId,
        batchId: editStudentForm.batchId,
        isActive: editStudentForm.isActive,
      };
      if (editStudentForm.newPassword.trim()) {
        payload.newPassword = editStudentForm.newPassword.trim();
      }
      const res = await api.students.update(editStudentTarget.id, payload);
      if (res.success) {
        toast.success(`Student "${editStudentForm.fullName}" updated successfully.`);
        setEditStudentTarget(null);
        loadData();
        loadDirectory();
      } else {
        toast.error(res.message || 'Failed to update student.');
      }
    } catch (err: any) {
      toast.error('Error updating student: ' + err.message);
    } finally {
      setSavingStudent(false);
    }
  };

  // Toggle student active status
  const handleToggleStudent = async (studentId: string) => {
    try {
      const res = await api.students.toggleStatus(studentId);
      if (res.success) {
        loadData();
        loadDirectory();
      } else {
        toast.error(res.message || 'Failed to toggle status.');
      }
    } catch (err: any) {
      toast.error('Failed to toggle status: ' + err.message);
    }
  };

  // Handle Add Faculty
  const handleAddFaculty = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.admin.createFaculty(newFacultyForm);
      setShowAddFacultyModal(false);
      loadData();
      const temp = (res.data as { temporaryPassword?: string } | undefined)?.temporaryPassword;
      toast.success(
        temp
          ? `Faculty registered successfully. One-time password: ${temp}`
          : 'Faculty registered successfully.'
      );
    } catch (err: any) {
      toast.error('Error creating faculty: ' + err.message);
    }
  };

  // Handle Reassign Mentor
  const handleReassignMentor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.mentorship.reassign(reassignForm);
      setShowReassignModal(false);
      loadData();
      loadDirectory();
      toast.success(res.message || 'Mentor reassigned successfully. All historical records remain intact.');
    } catch (err: any) {
      toast.error('Reassignment failed: ' + err.message);
    }
  };

  // Handle Update Settings
  const handleUpdateSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.admin.updateSettings(settingsForm);
      loadData();
      toast.success('Institutional Saturday meeting schedule updated.');
    } catch (err: any) {
      toast.error('Failed to update settings: ' + err.message);
    }
  };

  // Handle Toggle Growth Plan
  const handleToggleGrowthPlan = async () => {
    const currentVal = settings.my_growth_plan_enabled || 'DISABLED';
    const nextVal = currentVal === 'ENABLED' ? 'DISABLED' : 'ENABLED';
    try {
      await api.admin.updateSettings({ ...settingsForm, growthPlanSetting: nextVal });
      setSettings((prev) => ({ ...prev, my_growth_plan_enabled: nextVal }));
      toast.success(`My Growth Plan has been ${nextVal.toLowerCase()}.`);
      loadData();
    } catch (err: any) {
      toast.error('Failed to update Growth Plan status: ' + err.message);
    }
  };

  // Handle Toggle 5-Domain Mentoring (admin-only setting, JSON-backed)
  const handleToggleFiveDomainMentoring = async () => {
    const currentVal = settings.five_domain_mentoring_enabled || 'DISABLED';
    const nextVal = currentVal === 'ENABLED' ? 'DISABLED' : 'ENABLED';
    try {
      await api.admin.updateSettings({
        ...settingsForm,
        fiveDomainMentoringEnabled: nextVal,
      });
      setSettings((prev) => ({ ...prev, five_domain_mentoring_enabled: nextVal }));
      await refreshFeatureFlags();
      toast.success(`5-Domain Mentoring has been ${nextVal.toLowerCase()}.`);
      loadData();
    } catch (err: any) {
      toast.error('Failed to update 5-Domain Mentoring status: ' + err.message);
    }
  };

  // Handle Toggle Maintenance Mode (Admin-only, JSON-backed, survives restarts)
  const handleToggleMaintenance = async () => {
    const currentVal = settings.maintenance_mode_enabled || 'DISABLED';
    const nextVal = currentVal === 'ENABLED' ? 'DISABLED' : 'ENABLED';
    try {
      await api.admin.updateSettings({
        ...settingsForm,
        maintenanceModeEnabled: nextVal,
      });
      setSettings((prev: any) => ({ ...prev, maintenance_mode_enabled: nextVal }));
      toast.success(`Maintenance mode has been ${nextVal.toLowerCase()}.`);
      loadData();
    } catch (err: any) {
      toast.error('Failed to update maintenance mode: ' + err.message);
    }
  };

  // Handle Update Maintenance Message / ETA / Contact
  const handleUpdateMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.admin.updateSettings({
        ...settingsForm,
        maintenanceTitle: maintenanceForm.maintenanceTitle,
        maintenanceMessage: maintenanceForm.maintenanceMessage,
        maintenanceEta: maintenanceForm.maintenanceEta,
        maintenanceContact: maintenanceForm.maintenanceContact,
      });
      loadData();
      toast.success('Maintenance notice updated.');
    } catch (err: any) {
      toast.error('Failed to update maintenance notice: ' + err.message);
    }
  };

  // Create Department
  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.admin.createDepartment(newDeptForm);
      setShowAddDeptModal(false);
      setNewDeptForm({ code: '', name: '' });
      loadData();
      toast.success('Academic department created successfully.');
    } catch (err: any) {
      toast.error('Failed to create department: ' + err.message);
    }
  };

  // Toggle faculty status
  const handleToggleFaculty = async (facultyId: string) => {
    try {
      await api.admin.toggleFacultyStatus(facultyId);
      loadData();
    } catch (err: any) {
      toast.error('Failed to toggle status: ' + err.message);
    }
  };

  // Permanently delete student
  const handleConfirmDeleteStudent = async () => {
    if (!deleteStudentTarget) return;
    setDeletingStudent(true);
    try {
      const res = await api.students.delete(deleteStudentTarget.id);
      if (res.success) {
        toast.success(res.message || 'Student and all associated records deleted permanently.');
        setDeleteStudentTarget(null);
        loadData();
        loadDirectory();
      } else {
        toast.error(res.message || 'Failed to delete student.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Error deleting student.');
    } finally {
      setDeletingStudent(false);
    }
  };

  // Permanently delete faculty
  const handleConfirmDeleteFaculty = async () => {
    if (!deleteFacultyTarget) return;
    setDeletingFaculty(true);
    try {
      const res = await api.admin.deleteFaculty(deleteFacultyTarget.id);
      if (res.success) {
        toast.success(res.message || 'Faculty member deleted successfully. Mentee assignments terminated.');
        setDeleteFacultyTarget(null);
        loadData();
      } else {
        toast.error(res.message || 'Failed to delete faculty member.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Error deleting faculty member.');
    } finally {
      setDeletingFaculty(false);
    }
  };

  // Refresh a single faculty's mentee count in state
  const refreshFacultyMenteeCount = (facultyId: string, newCount: number) => {
    setFaculty((prev) =>
      prev.map((f) => (f.id === facultyId ? { ...f, mentee_count: newCount } : f))
    );
  };

  // ── Bulk action handlers (Student Master + Faculty / Mentors) ──────────────

  /** Current student filter as query params, matching the directory request. */
  const currentStudentFilterParams = (): Record<string, string> => ({
    ...(directorySearch ? { search: directorySearch } : {}),
    ...scopeParams(directoryScope),
    ...(directoryBatch ? { batchId: directoryBatch } : {}),
    ...(directoryYear ? { year: directoryYear } : {}),
    ...(directorySection ? { section: directorySection } : {}),
    ...(directoryStatus ? { isActive: directoryStatus } : {}),
  });

  /**
   * "Select all": ask the server for every id matching the current filter within
   * this user's scope, so the whole eligible set is selected — not just the
   * rows on the visible page.
   */
  const handleSelectAllStudents = async () => {
    setBulkBusy('select-all');
    try {
      const res = await api.students.selectionIds(currentStudentFilterParams());
      if (res.success) {
        studentSelection.replaceWith(res.data.ids);
        setStudentEligibleTotal(res.data.total);
        if (res.data.ids.length === 0) toast.info('No students match the current filters.');
      } else {
        toast.error(res.message || 'Could not select all students.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Could not select all students.');
    } finally {
      setBulkBusy(null);
    }
  };

  const closeBulkDelete = () => {
    if (bulkBusy === 'delete') return;
    setBulkDeleteScope(null);
  };

  /** Confirm and run a bulk delete for whichever scope the dialog is showing. */
  const handleConfirmBulkDelete = async () => {
    if (!bulkDeleteScope) return;
    const deletingStudents = bulkDeleteScope === 'students';
    const ids = deletingStudents
      ? Array.from(studentSelection.selected)
      : Array.from(facultySelection.selected);
    if (ids.length === 0) {
      setBulkDeleteScope(null);
      return;
    }

    setBulkBusy('delete');
    try {
      const res = deletingStudents
        ? await api.students.bulkDelete(ids)
        : await api.admin.bulkDeleteFaculty(ids);

      if (res.success) {
        const { summary, failed, deleted } = res.data;
        if (summary.failed === 0) {
          toast.success(res.message || `${summary.deleted} record(s) deleted permanently.`);
        } else if (summary.deleted === 0) {
          toast.error(res.message || 'No records could be deleted.', 'Bulk delete failed');
        } else {
          toast.warning(
            res.message || `${summary.deleted} deleted, ${summary.failed} failed.`,
            'Partial delete'
          );
        }
        // Refresh the affected lists and drop exactly the records that were
        // deleted; any that failed stay selected so they can be retried.
        if (deletingStudents) {
          await loadDirectory();
          await loadData();
          studentSelection.removeMany(deleted.map((d) => d.id));
        } else {
          await loadData();
          facultySelection.removeMany(deleted.map((d) => d.id));
        }
      } else {
        toast.error(res.message || 'Bulk delete failed.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Bulk delete failed.');
    } finally {
      setBulkBusy(null);
      setBulkDeleteScope(null);
    }
  };

  /** Download the selected records' documents as a single ZIP. */
  const handleBulkDownloadDocuments = async () => {
    const onFacultyTab = currentTab === 'faculty';
    const ids = onFacultyTab
      ? Array.from(facultySelection.selected)
      : Array.from(studentSelection.selected);
    if (ids.length === 0) return;

    setBulkBusy('download');
    try {
      const result = onFacultyTab
        ? await api.admin.bulkDownloadFacultyDocuments(ids)
        : await api.students.bulkDownloadDocuments(ids);
      if (result.hasDocuments) {
        toast.success(result.message || 'Documents downloaded.');
      } else {
        // No archive was produced; explain why rather than offering an empty ZIP.
        toast.info(result.message, 'Nothing to download');
      }
    } catch (err: any) {
      toast.error(err.message || 'Bulk download failed.');
    } finally {
      setBulkBusy(null);
    }
  };

  // A selected record's display fields, resolved from the loaded rosters so the
  // confirmation dialog can name every record — including ones selected on a
  // different page. Falls back to the raw id if a record is no longer loaded.
  const bulkDeleteItems = (() => {
    if (bulkDeleteScope === 'faculty') {
      return Array.from(facultySelection.selected).map((id) => {
        const f = faculty.find((x: any) => x.id === id);
        return {
          id,
          primary: f?.full_name || f?.employee_id || id,
          secondary: f
            ? [f.employee_id ? `EMP ${f.employee_id}` : '', f.department_code]
                .filter(Boolean)
                .join(' · ')
            : '',
        };
      });
    }
    const studentById = new Map(students.map((s: any) => [s.id, s]));
    return Array.from(studentSelection.selected).map((id) => {
      const s = studentById.get(id) || directoryRows.find((x: any) => x.id === id);
      return {
        id,
        primary: s?.full_name || id,
        secondary: s
          ? [s.register_number, s.department_code].filter(Boolean).join(' · ')
          : '',
      };
    });
  })();

  // Apply the confirmed faculty department reassignment. Only the Admin may do
  // this (the backend rejects every other role), and existing mentee
  // assignments are deliberately preserved — mentees are reassigned manually
  // through the Mentor Reassignment desk afterwards.
  const handleConfirmReassignDept = async () => {
    if (!reassignDeptTarget) return;
    if (!reassignDeptNewId || reassignDeptNewId === reassignDeptTarget.department_id) return;
    setSavingReassignDept(true);
    try {
      const res = await api.admin.reassignFacultyDepartment(reassignDeptTarget.id, reassignDeptNewId);
      toast.success(
        res.message || 'Faculty department reassigned. Existing mentees remain assigned.'
      );
      setReassignDeptTarget(null);
      setReassignDeptNewId('');
      setReassignDeptStep('select');
      loadData();
    } catch (err: any) {
      toast.error('Reassignment failed: ' + (err?.message || 'unknown error'));
    } finally {
      setSavingReassignDept(false);
    }
  };

  // A filter change swaps the eligible population, so any prior selection would
  // refer to a different set of records: clear it. Page changes deliberately do
  // NOT clear the selection (it accumulates across pages).
  useEffect(() => {
    studentSelection.clear();
    setStudentEligibleTotal(null);
  }, [
    directorySearch,
    directoryScope.departmentId,
    directoryScope.departmentCode,
    directoryScope.academicYear,
    directoryBatch,
    directoryYear,
    directorySection,
    directoryStatus,
  ]);

  // The faculty / mentor search narrows the eligible population the same way, so
  // any prior selection would refer to rows that are now hidden: clear it on
  // every query change. This keeps "Select All" and bulk delete/download scoped
  // strictly to the results the user can currently see.
  useEffect(() => {
    facultySelection.clear();
  }, [facultySearch, facultyScope.departmentId, facultyScope.departmentCode, facultyScope.academicYear]);

  // Reset student details view and both selections when the sidebar tab changes
  useEffect(() => {
    setSelectedStudentId(null);
    setDocumentsStudent(null);
    setBulkDeleteScope(null);
    studentSelection.clear();
    facultySelection.clear();
    if (currentTab === 'identity-requests') {
      fetchEditRequests();
    }
  }, [currentTab]);

  if (selectedStudentId) {
    return (
      <StudentDetailsView
        studentId={selectedStudentId}
        onBack={() => setSelectedStudentId(null)}
      />
    );
  }

  // College-wide mentoring dashboard. Rendered before the loading/error gates
  // because it owns its own loader and its own error states.
  const lazyTab = (node: React.ReactNode) => (
    <Suspense fallback={<DashboardSkeleton />}>{node}</Suspense>
  );

  if (currentTab.startsWith('mentoring-')) {
    return lazyTab(
      <AdminMentoringDashboard
        currentTab={currentTab}
        onSelectTab={onSelectTab}
        onOpenStudent={setSelectedStudentId}
      />
    );
  }

  // HOD Management tab. Also self-loading, so render before the gates too.
  if (currentTab === 'hod-management') {
    return lazyTab(<AdminHodManagement />);
  }

  // Director Management tab. Strictly Admin-only (Directors cannot manage
  // their own or another Director's account). Legacy AdminPrincipalManagement.tsx
  // stays preserved on disk; its backend routes were removed (404).
  if (currentTab === 'director-management' && isAdmin) {
    return lazyTab(<AdminDirectorManagement />);
  }

  // Password Reset Requests. Strictly Admin-only on both UI and backend.
  if (currentTab === 'password-reset-requests' && isAdmin) {
    return lazyTab(<PasswordResetRequestsCenter />);
  }

  // Early Warning System — consolidated at-risk dashboard (own loader/error
  // states, so it renders before the shared gates). Admin may also edit the
  // configurable severity rules inline. Attendance alerts are deferred.
  if (currentTab === 'early-warning') {
    return lazyTab(<EarlyWarningDashboard />);
  }

  // Smart Follow-up & Reminder (Step 9) — institution-wide follow-up centre.
  // Self-loading, so it renders before the shared loading/error gates.
  if (currentTab === 'follow-ups') {
    return lazyTab(<FollowUpCenter />);
  }

  // Student Growth Plan (Step 10) — self-loading, institution-wide scope
  // resolved and enforced by the server.
  if (currentTab === 'growth-plans') {
    return lazyTab(<GrowthPlanCenter />);
  }

  if (currentTab === 'placement-readiness') {
    return lazyTab(<PlacementReadinessView />);
  }

  if (currentTab === 'placement-readiness-control') {
    return lazyTab(<PlacementReadinessControlView />);
  }

  if (currentTab === 'certificates') {
    return lazyTab(<CertificateCenter />);
  }

  // AI Mentor Copilot (Step 11) — structured advisory surface; every request
  // re-checked server-side against this role's scope.
  if (currentTab === 'ai-copilot') {
    return lazyTab(<MentorCopilot />);
  }

  // Internal Marks tab (mark-entry window + correction queue). Self-loading.
  if (currentTab === 'internal-marks') {
    return lazyTab(<AdminInternalMarks />);
  }

  // Subject Management (Admin subject catalogue). Self-loading, so it is rendered
  // before the shared loading/error gates that the main dashboard tabs use.
  if (currentTab === 'subjects') {
    return lazyTab(<AdminSubjectManagement />);
  }

  // Bulk Upload (Admin only - Students & Faculty .xlsx). Self-loading.
  if (currentTab === 'bulk-upload') {
    return lazyTab(<AdminBulkUpload />);
  }

  // Student Documents tab — dedicated document list + viewer. Selecting a
  // student here renders `AdminStudentDocuments` (document list → viewer),
  // never the full Student Profile. Self-loading, so render before the gates.
  if (currentTab === 'documents' && documentsStudent) {
    return lazyTab(
      <AdminStudentDocuments
        student={documentsStudent}
        scope={directoryScope}
        departments={scopeDepartments}
        onBack={() => setDocumentsStudent(null)}
      />
    );
  }

  if (loading) {
    if (currentTab === 'students') return <StudentDirectorySkeleton />;
    if (currentTab === 'faculty') return <FacultySkeleton />;
    if (currentTab === 'reports') return <ReportsSkeleton />;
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

  // Client-side filter for the Student Documents tab only. The Students Master
  // directory is filtered and paginated by the API (see `loadDirectory`).
  const filteredStudents = students.filter((s) => {
    const matchesSearch =
      !searchQuery ||
      s.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.register_number?.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesDept = !selectedDept || s.department_id === selectedDept;
    const matchesBatch = !selectedBatch || s.batch_id === selectedBatch;
    return matchesSearch && matchesDept && matchesBatch;
  });

  // Mentoring Records: filter + paginate the roster in memory (see the state
  // block above). A blank query returns every student, so the default view is
  // unchanged. `mentoringSafePage` clamps the page when a search shrinks the
  // result set, so the table can never render an out-of-range empty page.
  const mentoringMatches = students.filter((s) => studentMatchesQuery(s, mentoringSearch));
  const mentoringTotalPages = Math.max(1, Math.ceil(mentoringMatches.length / mentoringLimit));
  const mentoringSafePage = Math.min(mentoringPage, mentoringTotalPages);
  const mentoringFrom = mentoringMatches.length === 0 ? 0 : (mentoringSafePage - 1) * mentoringLimit + 1;
  const mentoringTo = Math.min(mentoringSafePage * mentoringLimit, mentoringMatches.length);
  const mentoringRows = mentoringMatches.slice(
    (mentoringSafePage - 1) * mentoringLimit,
    mentoringSafePage * mentoringLimit
  );

  // Faculty / Mentor search: client-side over the already-loaded, role-scoped
  // list. A blank query returns the full list, so the default view is unchanged.
  // Both surfaces search the same vocabulary (name, employee ID, email,
  // designation, department). There is no pagination on either screen — the
  // whole eligible set arrives in one request — so nothing has to be reset.
  const filteredFaculty = faculty.filter((f: any) => facultyMatchesQuery(f, facultySearch));
  const filteredMentors = faculty.filter((f: any) => facultyMatchesQuery(f, mentorSearch));

  // "About Us" shortcut in the Mentor Assignment search. Typing the exact phrase
  // (case-insensitive, trimmed) surfaces an "About Us — View Page" result that
  // opens the About Us page. An incomplete word ("Abou") must NOT trigger it, so
  // this is an EXACT match; ordinary mentor search is completely unaffected.
  const showAboutUsResult = mentorSearch.trim().toLowerCase() === 'about us';

  // The official aggregate behind the clicked overview card, shown as the
  // drill-down header. Values come straight from the stats endpoint, so the
  // modal heading and the card can never disagree.
  const statCardValue = statCard
    ? ({
        totalStudents: stats?.totalStudents,
        totalFaculty: stats?.totalFaculty,
        assignedMentees: stats?.assignedMentees,
        unassignedStudents: stats?.unassignedStudents,
        activeArrears: stats?.activeArrears,
        mentoringSessions: stats?.counsellingSessions,
        uploadedDocuments: stats?.uploadedDocuments,
      }[statCard] ?? 0)
    : 0;

  return (
    <div>
      {/* Overview Tab */}
      {currentTab === 'overview' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Admin Dashboard"
            subtitle="College-wide mentoring, faculty and compliance statistics at a glance."
          />
          {/* Stat Cards — 7 real aggregations. Each card is a drill-down into the
              records behind its number (see StatDetailsModal). */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '1.25rem', marginBottom: '1.5rem' }}>
            {(
              [
                { key: 'totalStudents', label: 'Total Students', value: stats?.totalStudents ?? 0, icon: <GraduationCap size={24} />, iconBg: 'var(--primary-lighter)', iconColor: 'var(--primary)' },
                { key: 'totalFaculty', label: 'Total Faculty', value: stats?.totalFaculty ?? 0, icon: <Users size={24} />, iconBg: 'var(--tone-info-bg)', iconColor: 'var(--tone-info-fg)' },
                { key: 'assignedMentees', label: 'Assigned Mentees', value: stats?.assignedMentees ?? 0, icon: <UserCheck size={24} />, iconBg: 'var(--tone-success-bg)', iconColor: 'var(--tone-success-fg)' },
                { key: 'unassignedStudents', label: 'Unassigned Students', value: stats?.unassignedStudents ?? 0, icon: <UserPlus size={24} />, iconBg: 'var(--tone-warning-bg)', iconColor: 'var(--tone-warning-fg)' },
                { key: 'activeArrears', label: 'Active Arrears', value: stats?.activeArrears ?? 0, icon: <AlertCircle size={24} />, iconBg: 'var(--tone-danger-bg)', iconColor: 'var(--tone-danger-fg)' },
                { key: 'mentoringSessions', label: 'Mentoring Sessions', value: stats?.counsellingSessions ?? 0, icon: <BookOpen size={24} />, iconBg: 'var(--tone-violet-bg)', iconColor: 'var(--tone-violet-fg)' },
                { key: 'uploadedDocuments', label: 'Uploaded Documents', value: stats?.uploadedDocuments ?? 0, icon: <FileText size={24} />, iconBg: 'var(--tone-gold-bg)', iconColor: 'var(--accent-text)' },
              ] as {
                key: StatCardKey;
                label: string;
                value: number;
                icon: React.ReactNode;
                iconBg: string;
                iconColor: string;
              }[]
            ).filter((card) => fiveDomainMentoringEnabled || card.key !== 'mentoringSessions').map((card) => (
              <div
                key={card.key}
                className="stat-card stat-card--clickable"
                role="button"
                tabIndex={0}
                aria-label={`View ${card.label} records`}
                title={`View ${card.label} records`}
                onClick={() => setStatCard(card.key)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setStatCard(card.key);
                  }
                }}
              >
                <div className="stat-icon" style={{ backgroundColor: card.iconBg, color: card.iconColor }}>
                  {card.icon}
                </div>
                <div className="stat-info">
                  <h3>{card.label}</h3>
                  <div className="stat-value">{card.value}</div>
                </div>
                <ChevronRight size={16} className="stat-card-chevron" aria-hidden="true" />
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: '1.5rem', marginBottom: '1.5rem' }}>
            {/* Saturday Meeting Compliance */}
            <div className="card">
              <div className="card-header">
                <h3 className="card-title"><CalendarCheck2 size={18} /> Saturday Meeting Rhythm</h3>
                <span className="badge badge-primary">Institutional Saturday</span>
              </div>
              <div style={{ padding: '0.5rem 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                  <span style={{ color: 'var(--color-slate-500)', fontSize: '0.9rem' }}>Configured Meeting Day:</span>
                  <strong style={{ color: 'var(--heading)' }}>Every Saturday (Fixed)</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                  <span style={{ color: 'var(--color-slate-500)', fontSize: '0.9rem' }}>Meeting Time:</span>
                  <strong style={{ color: 'var(--heading)' }}>{settings.saturday_meeting_time || '10:30 AM'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                  <span style={{ color: 'var(--color-slate-500)', fontSize: '0.9rem' }}>Configured Venue:</span>
                  <strong style={{ color: 'var(--heading)' }}>{settings.saturday_meeting_location || 'Faculty Cabin'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '0.75rem', borderTop: '1px solid var(--color-slate-100)' }}>
                  <span style={{ color: 'var(--color-slate-500)', fontSize: '0.9rem' }}>Completed Saturday Sessions:</span>
                  <strong style={{ color: 'var(--tone-success-fg)' }}>{stats?.totalMeetings || 0} Sessions</strong>
                </div>
              </div>
            </div>

            {/* Quick Actions Card */}
            <div className="card">
              <div className="card-header">
                <h3 className="card-title"><Settings size={18} /> Administrative Operations</h3>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: '0.75rem' }}>
                <button
                  className="btn btn-primary"
                  onClick={() => setShowAddStudentModal(true)}
                  style={{ justifyContent: 'flex-start' }}
                >
                  <Plus size={16} /> Add Student
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() => setShowAddFacultyModal(true)}
                  style={{ justifyContent: 'flex-start' }}
                >
                  <Plus size={16} /> Add Faculty
                </button>
                <button
                  className="btn btn-gold"
                  onClick={() => setShowReassignModal(true)}
                  style={{ justifyContent: 'flex-start' }}
                >
                  <UserCog size={16} /> Reassign Mentor
                </button>
                <ExportDropdown
                  onExport={async (fmt) => {
                    await api.reports.exportStudents({ format: fmt, ...scopeParams(directoryScope) });
                  }}
                  label="Export Student Roster"
                />
              </div>
            </div>
          </div>

          {/* Recent Audit Log */}
          <div className="card">
            <div className="card-header">
              <h3 className="card-title"><ShieldAlert size={18} /> Recent Compliance Audit Trail</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => onSelectTab('audit-trail')}>
                View Complete Trail
              </button>
            </div>
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>User</th>
                    <th>Role</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {!stats?.recentActivities || stats.recentActivities.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-slate-500)' }}>
                        No audit activities recorded.
                      </td>
                    </tr>
                  ) : (
                    stats.recentActivities.map((a: any) => (
                      <tr key={a.id}>
                        <td style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>
                          {new Date(a.created_at).toLocaleString()}
                        </td>
                        <td style={{ fontWeight: 600 }}>{a.user_name || 'System'}</td>
                        <td><span className="badge badge-primary">{a.role || 'ADMIN'}</span></td>
                        <td><strong>{a.action}</strong></td>
                        <td>{a.entity}</td>
                        <td style={{ fontSize: '0.78rem', color: 'var(--color-slate-600)' }}>
                          {a.entity_id ? `ID: ${a.entity_id}` : '-'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Student Master Tab */}
      {currentTab === 'students' && (
        <div className="asm-page">
          <div className="asm-header-wrap">
            <PageHeader
              eyebrow="Administration / Student Master"
              title="Students Management"
              subtitle={
                <span>
                  Manage student records, account status and academic placement.{' '}
                  <strong className="asm-header-count">
                    {directoryTotal.toLocaleString()} {directoryTotal === 1 ? 'record' : 'records'}
                  </strong>{' '}
                  in the current view.
                </span>
              }
              actions={
                <div className="asm-header-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {isAdminExcelExportAllowed && (
                    <button
                      type="button"
                      className="btn btn-gold btn-sm"
                      disabled={excelExportBusy !== null}
                      aria-busy={excelExportBusy === 'students-all'}
                      onClick={() =>
                        void runAdminExcelExport(
                          'students-all',
                          'Students Excel',
                          () => api.adminExcelExport.students()
                        )
                      }
                      title="Download all student records in Student Bulk Upload Template Excel format"
                    >
                      {excelExportBusy === 'students-all' ? (
                        <Loader2 size={15} className="spin" aria-hidden="true" />
                      ) : (
                        <FileSpreadsheet size={15} aria-hidden="true" />
                      )}
                      {excelExportBusy === 'students-all' ? 'Generating…' : 'Download Students Excel'}
                    </button>
                  )}
                  <ExportDropdown
                    onExport={async (fmt) => {
                      await api.reports.exportStudents({ format: fmt, ...scopeParams(directoryScope) });
                    }}
                    label="Export Students"
                  />
                  <button
                    className="btn btn-primary btn-sm"
                    title="Add Student with Permanent ID"
                    onClick={() => setShowAddStudentModal(true)}
                  >
                    <Plus size={16} /> Add Student
                  </button>
                </div>
              }
            />
          </div>

          {/* Directory metrics. Every value comes from the unfiltered roster
              already returned by the students API. */}
          <div className="asm-summary-grid" aria-label="Student directory summary">
            <StudentSummaryCard
              label="Total Students"
              value={directorySummary?.total ?? null}
              note="All registered student accounts"
              icon={<Users size={18} />}
              tone="navy"
              loading={directorySummaryLoading}
            />
            <StudentSummaryCard
              label="Active Students"
              value={directorySummary?.active ?? null}
              note="Accounts enabled for login"
              icon={<UserCheck size={18} />}
              tone="green"
              loading={directorySummaryLoading}
            />
            <StudentSummaryCard
              label="Inactive Students"
              value={directorySummary?.inactive ?? null}
              note="Accounts currently disabled"
              icon={<UserX size={18} />}
              tone="slate"
              loading={directorySummaryLoading}
            />
            <StudentSummaryCard
              label="Department Coverage"
              value={directorySummary?.departments ?? null}
              note="Departments represented in roster"
              icon={<Building2 size={18} />}
              tone="gold"
              loading={directorySummaryLoading}
            />
          </div>

          {/* Search and filters are resolved by the API over the full dataset. */}
          <section className="asm-filter-panel" aria-labelledby={directoryFilterHeadingId}>
            <div className="asm-filter-heading">
              <div className="asm-filter-title">
                <SlidersHorizontal size={16} aria-hidden="true" />
                <h2 id={directoryFilterHeadingId}>Directory filters</h2>
              </div>
              {hasDirectoryFilters && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {isAdminExcelExportAllowed && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={excelExportBusy !== null}
                      aria-busy={excelExportBusy === 'students-filtered'}
                      onClick={() =>
                        void runAdminExcelExport(
                          'students-filtered',
                          'Filtered Students Excel',
                          () =>
                            api.adminExcelExport.students({
                              search: directorySearch.trim() || undefined,
                              departmentId: directoryScope.departmentId || undefined,
                              batchId: directoryBatch || undefined,
                              isActive:
                                directoryStatus === 'true' || directoryStatus === '1'
                                  ? true
                                  : directoryStatus === 'false' || directoryStatus === '0'
                                  ? false
                                  : undefined,
                            })
                        )
                      }
                      title="Download only students matching the active directory filters"
                    >
                      {excelExportBusy === 'students-filtered' ? (
                        <Loader2 size={14} className="spin" aria-hidden="true" />
                      ) : (
                        <FileSpreadsheet size={14} aria-hidden="true" />
                      )}
                      {excelExportBusy === 'students-filtered' ? 'Generating…' : 'Export Filtered Excel'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="asm-clear-filters"
                    onClick={clearAllDirectoryFilters}
                  >
                    <RotateCcw size={14} /> Clear all filters
                  </button>
                </div>
              )}
            </div>
            <div className="asm-filter-grid">
              <label className="asm-field asm-search-field">
                <span className="asm-field-label">Search students</span>
                <span className="asm-input-shell">
                  <Search size={16} aria-hidden="true" />
                  <input
                    type="search"
                    className="form-control"
                    placeholder="Name, register number or email..."
                    value={directorySearchInput}
                    onChange={(e) => setDirectorySearchInput(e.target.value)}
                    aria-label="Search students by name, register number or email"
                  />
                  {directorySearchInput && (
                    <button
                      type="button"
                      onClick={() => setDirectorySearchInput('')}
                      aria-label="Clear student search"
                      title="Clear search"
                    >
                      <X size={14} />
                    </button>
                  )}
                </span>
              </label>

              <div className="asm-field asm-scope-field">
                <span className="asm-field-label">Department & academic year</span>
                <ScopeFilterBar
                  value={directoryScope}
                  departments={scopeDepartments}
                  onChange={(next) => {
                    setDirectoryScope(next);
                    setDirectoryPage(1);
                  }}
                />
              </div>

              <label className="asm-field">
                <span className="asm-field-label">Batch</span>
                <select
                  className="form-control asm-select"
                  value={directoryBatch}
                  onChange={(e) => {
                    setDirectoryBatch(e.target.value);
                    setDirectoryPage(1);
                  }}
                >
                  <option value="">All batches</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </label>

              <label className="asm-field">
                <span className="asm-field-label">Study year</span>
                <select
                  className="form-control asm-select"
                  value={directoryYear}
                  onChange={(e) => {
                    setDirectoryYear(e.target.value);
                    setDirectoryPage(1);
                  }}
                >
                  <option value="">All years</option>
                  {directoryYearOptions.map((year) => (
                    <option key={year} value={year}>Year {year}</option>
                  ))}
                </select>
              </label>

              <label className="asm-field">
                <span className="asm-field-label">Section</span>
                <select
                  className="form-control asm-select"
                  value={directorySection}
                  onChange={(e) => {
                    setDirectorySection(e.target.value);
                    setDirectoryPage(1);
                  }}
                >
                  <option value="">All sections</option>
                  {directorySectionOptions.map((section) => (
                    <option key={section} value={section}>Section {section}</option>
                  ))}
                </select>
              </label>

              <label className="asm-field">
                <span className="asm-field-label">Account status</span>
                <select
                  className="form-control asm-select"
                  value={directoryStatus}
                  onChange={(e) => {
                    setDirectoryStatus(e.target.value);
                    setDirectoryPage(1);
                  }}
                >
                  <option value="">All statuses</option>
                  <option value="true">Active</option>
                  <option value="false">Inactive</option>
                </select>
              </label>
            </div>
          </section>

          {/* Bulk actions for the current selection (shown only when ≥1 row is
              selected). `Select all` resolves the whole eligible set server-side. */}
          <div className="asm-bulk-region">
            <BulkActionBar
              count={studentSelection.count}
              totalEligible={studentEligibleTotal ?? directoryTotal}
              allSelected={
                studentSelection.count > 0 &&
                studentSelection.count === (studentEligibleTotal ?? directoryTotal)
              }
              itemNoun="student"
              busy={bulkBusy}
              onSelectAll={handleSelectAllStudents}
              onClear={studentSelection.clear}
              onDelete={() => setBulkDeleteScope('students')}
              onDownload={handleBulkDownloadDocuments}
            />
          </div>

          {/* Students Table */}
          <div className="card asm-table-card" style={{ padding: 0 }}>
            <div className="asm-table-toolbar">
              <div>
                <h2>Student records</h2>
                <p>Accounts, academic placement and support indicators for the current page.</p>
              </div>
              <span className="asm-table-count" aria-live="polite">
                {directoryTotal.toLocaleString()} matching {directoryTotal === 1 ? 'student' : 'students'}
              </span>
            </div>
            <div className="asm-table-container desktop-only">
              <table className="table asm-table">
                <thead>
                  <tr>
                    <th className="bulk-select-cell">
                      <SelectionCheckbox
                        checked={
                          directoryRows.length > 0 &&
                          directoryRows.every((s: any) => studentSelection.has(s.id))
                        }
                        indeterminate={studentSelection.isPartiallySelected(
                          directoryRows.map((s: any) => s.id)
                        )}
                        onChange={() => {
                          const pageIds = directoryRows.map((s: any) => s.id);
                          if (studentSelection.isAllSelected(pageIds)) {
                            studentSelection.removeMany(pageIds);
                          } else {
                            studentSelection.addMany(pageIds);
                          }
                        }}
                        aria-label="Select all students on this page"
                        disabled={directoryRows.length === 0 || directoryLoading}
                      />
                    </th>
                    <th>Register Number</th>
                    <th>Student</th>
                    <th>Department & Batch</th>
                    <th>Profile Status</th>
                    <th>Account</th>
                    <th>Assigned Mentor</th>
                    <th>Arrears</th>
                    <th>Saturday Sessions</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {directoryLoading ? (
                    <tr>
                      <td colSpan={10} className="asm-table-state-cell">
                        <Skeleton variant="table" rows={6} />
                      </td>
                    </tr>
                  ) : directoryError ? (
                    <tr>
                      <td colSpan={10} className="asm-table-state-cell">
                        <div className="asm-error-panel" role="alert">
                          <span className="asm-error-icon"><AlertTriangle size={22} /></span>
                          <div>
                            <strong>We couldn’t load the student directory.</strong>
                            <p>{directoryError}</p>
                          </div>
                          <button className="btn btn-secondary btn-sm" onClick={loadDirectory}>
                            <RotateCcw size={14} /> Retry
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : directoryRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="asm-table-state-cell">
                        <EmptyState
                          icon={<GraduationCap size={28} />}
                          title="No students found"
                          description={
                            hasDirectoryFilters
                              ? 'No student records match the current search or filters.'
                              : 'No student records are currently available.'
                          }
                          action={
                            hasDirectoryFilters ? (
                              <button className="btn btn-secondary btn-sm" onClick={clearAllDirectoryFilters}>
                                <RotateCcw size={14} /> Clear all filters
                              </button>
                            ) : undefined
                          }
                          compact
                        />
                      </td>
                    </tr>
                  ) : (
                    directoryRows.map((s) => (
                    <tr key={s.id} className={studentSelection.has(s.id) ? 'row-selected' : undefined}>
                      <td className="bulk-select-cell">
                        <SelectionCheckbox
                          checked={studentSelection.has(s.id)}
                          onChange={() => studentSelection.toggle(s.id)}
                          aria-label={`Select student ${s.full_name}`}
                        />
                      </td>
                      <td><span className="asm-register">{s.register_number}</span></td>
                      <td>
                        <div className="asm-student-identity">
                          <span className={`asm-avatar ${studentAvatarTone(s.full_name)}`} aria-hidden="true">
                            {studentInitials(s.full_name)}
                          </span>
                          <span className="asm-identity-copy">
                            <strong>{s.full_name}</strong>
                            <span>ID: {s.id}</span>
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="asm-dept-copy">
                          <strong>{s.department_code || '—'}</strong>
                          <span>{s.batch_name || '—'}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`asm-status ${s.profile_completed === 1 ? 'asm-status-success' : 'asm-status-pending'}`}>
                          <span className="asm-status-dot" aria-hidden="true" />
                          {s.profile_completed === 1 ? 'Completed' : 'Pending (First Login)'}
                        </span>
                      </td>
                      <td>
                        <button
                          onClick={() => handleToggleStudent(s.id)}
                          className={`asm-status asm-status-button ${s.is_active === 1 ? 'asm-status-success' : 'asm-status-danger'}`}
                          title="Click to activate/deactivate account"
                        >
                          <span className="asm-status-dot" aria-hidden="true" />
                          {s.is_active === 1 ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td>
                        <span className={`asm-status ${hasActiveMentor(s) ? 'asm-status-success' : 'asm-status-pending'}`}>
                          <span className="asm-status-dot" aria-hidden="true" />
                          {hasActiveMentor(s) ? s.current_mentor_name : 'Unassigned'}
                        </span>
                      </td>
                      <td>
                        <span className={`asm-count-badge ${s.total_arrears > 0 ? 'is-danger' : 'is-neutral'}`}>
                          {s.total_arrears || 0}
                        </span>
                      </td>
                      <td><span className="asm-session-count">{s.completed_meetings_count || 0}</span></td>
                      <td>
                        <div className="asm-row-actions">
                          <button
                            className="btn btn-secondary btn-sm asm-action-btn"
                            onClick={() => setSelectedStudentId(s.id)}
                            title="View Complete Student Record Book"
                          >
                            View
                          </button>
                          <button
                            className="btn btn-secondary btn-sm asm-action-btn asm-action-edit"
                            title="Edit Student Profile"
                            onClick={() => {
                              setEditStudentTarget(s);
                              setEditStudentForm({
                                fullName: s.full_name || '',
                                registerNumber: s.register_number || '',
                                departmentId: s.department_id || '',
                                batchId: s.batch_id || '',
                                mobileNumber: s.mobile_number || '',
                                email: s.email || '',
                                residentialType: s.residential_type || 'DAY_SCHOLAR',
                                bloodGroup: normalizeBloodGroup(s.blood_group) || '',
                                dob: s.dob ? s.dob.split('T')[0] : '',
                                address: s.address || '',
                                fatherName: s.father_name || '',
                                fatherContact: s.father_contact || '',
                                motherName: s.mother_name || '',
                                motherContact: s.mother_contact || '',
                                isActive: s.is_active ?? 1,
                                newPassword: '',
                              });
                            }}
                          >
                            <Edit size={13} />
                          </button>
                          <button
                            className="btn btn-secondary btn-sm asm-action-btn"
                            title="Reset Student Password"
                            onClick={() => {
                              setResetPasswordModalData({
                                studentId: s.id,
                                registerNumber: s.register_number,
                                studentName: s.full_name,
                              });
                              setTempNewPassword('');
                              setShowResetPasswordModal(true);
                            }}
                          >
                            <Key size={13} />
                          </button>
                          <button
                            className="btn btn-pdf btn-sm asm-action-btn"
                            title="Download Official PDF"
                            onClick={() => api.pdf.downloadStudentPdf(s.id, `KSRCE_Mentee_${s.register_number}_Dossier.pdf`).catch((err) => toast.error(`Could not download the dossier: ${err?.message || 'Unknown error.'}`))}
                          >
                            <FileText size={13} /> PDF
                          </button>
                          <button
                            className="btn btn-sm asm-action-btn asm-action-delete"
                            title={`Permanently Delete Student ${s.full_name}`}
                            onClick={() => setDeleteStudentTarget(s)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View */}
            <div className="asm-mobile-list mobile-only">
              {directoryLoading ? (
                Array.from({ length: 3 }).map((_, index) => (
                  <Skeleton key={index} variant="card" height="180px" borderRadius="12px" />
                ))
              ) : directoryError ? (
                <div className="asm-error-panel asm-mobile-error" role="alert">
                  <span className="asm-error-icon"><AlertTriangle size={20} /></span>
                  <div>
                    <strong>We couldn’t load the student directory.</strong>
                    <p>{directoryError}</p>
                  </div>
                  <button className="btn btn-secondary btn-sm" onClick={loadDirectory}>
                    <RotateCcw size={14} /> Retry
                  </button>
                </div>
              ) : directoryRows.length === 0 ? (
                <EmptyState
                  icon={<GraduationCap size={28} />}
                  title="No students found"
                  description={
                    hasDirectoryFilters
                      ? 'No student records match the current search or filters.'
                      : 'No student records are currently available.'
                  }
                  action={
                    hasDirectoryFilters ? (
                      <button className="btn btn-secondary btn-sm" onClick={clearAllDirectoryFilters}>
                        <RotateCcw size={14} /> Clear all filters
                      </button>
                    ) : undefined
                  }
                  compact
                />
              ) : (
                directoryRows.map((s) => (
                  <article
                    key={s.id}
                    className={`asm-mobile-card ${studentSelection.has(s.id) ? 'is-selected' : ''}`}
                  >
                    <div className="asm-mobile-card-head">
                      <SelectionCheckbox
                        checked={studentSelection.has(s.id)}
                        onChange={() => studentSelection.toggle(s.id)}
                        aria-label={`Select student ${s.full_name}`}
                      />
                      <span className={`asm-avatar ${studentAvatarTone(s.full_name)}`} aria-hidden="true">
                        {studentInitials(s.full_name)}
                      </span>
                      <div className="asm-mobile-card-title">
                        <span className="asm-register">{s.register_number}</span>
                        <strong>{s.full_name}</strong>
                        <span>{s.department_code || '—'} • {s.batch_name || '—'}</span>
                      </div>
                      <button
                        className={`asm-status asm-status-button ${s.is_active === 1 ? 'asm-status-success' : 'asm-status-danger'}`}
                        onClick={() => handleToggleStudent(s.id)}
                        title="Click to activate/deactivate account"
                      >
                        <span className="asm-status-dot" aria-hidden="true" />
                        {s.is_active === 1 ? 'Active' : 'Inactive'}
                      </button>
                    </div>

                    <dl className="asm-mobile-details">
                      <div>
                        <dt>Assigned Mentor</dt>
                        <dd>{mentorLabel(s)}</dd>
                      </div>
                      <div>
                        <dt>Profile Setup</dt>
                        <dd>{s.profile_completed === 1 ? 'Completed' : 'Pending'}</dd>
                      </div>
                      <div>
                        <dt>Saturday Sessions</dt>
                        <dd>{s.completed_meetings_count || 0} completed</dd>
                      </div>
                      <div>
                        <dt>Arrears</dt>
                        <dd>
                          <span className={`asm-count-badge ${s.total_arrears > 0 ? 'is-danger' : 'is-neutral'}`}>
                            {s.total_arrears || 0}
                          </span>
                        </dd>
                      </div>
                    </dl>

                    <div className="asm-mobile-actions">
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => setSelectedStudentId(s.id)}
                      >
                        <Eye size={15} /> View
                      </button>
                      <button
                        className="btn btn-sm asm-action-edit"
                        onClick={() => {
                          setEditStudentTarget(s);
                          setEditStudentForm({
                            fullName: s.full_name || '',
                            registerNumber: s.register_number || '',
                            departmentId: s.department_id || '',
                            batchId: s.batch_id || '',
                            mobileNumber: s.mobile_number || '',
                            email: s.email || '',
                            residentialType: s.residential_type || 'DAY_SCHOLAR',
                            bloodGroup: normalizeBloodGroup(s.blood_group) || '',
                            dob: s.dob ? s.dob.split('T')[0] : '',
                            address: s.address || '',
                            fatherName: s.father_name || '',
                            fatherContact: s.father_contact || '',
                            motherName: s.mother_name || '',
                            motherContact: s.mother_contact || '',
                            isActive: s.is_active ?? 1,
                            newPassword: '',
                          });
                        }}
                      >
                        <Edit size={15} /> Edit
                      </button>
                      <button
                        className="btn btn-pdf btn-sm"
                        onClick={() => api.pdf.downloadStudentPdf(s.id, `KSRCE_Mentee_${s.register_number}_Dossier.pdf`).catch((err) => toast.error(`Could not download the dossier: ${err?.message || 'Unknown error.'}`))}
                      >
                        <FileText size={15} /> PDF
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => {
                          setResetPasswordModalData({ studentId: s.id, registerNumber: s.register_number, studentName: s.full_name });
                          setTempNewPassword('');
                          setShowResetPasswordModal(true);
                        }}
                      >
                        <Key size={15} /> Reset Pwd
                      </button>
                      <button
                        className="btn btn-sm asm-action-delete asm-mobile-delete"
                        title={`Permanently Delete Student ${s.full_name}`}
                        onClick={() => setDeleteStudentTarget(s)}
                      >
                        <Trash2 size={15} /> Delete
                      </button>
                    </div>
                  </article>
                ))
              )}
            </div>

            {/* Pagination Bar — every student is reachable by walking `pages`.
                The range and total come from the API, not from this page's length. */}
            <div className="asm-pagination">
              <div className="asm-pagination-summary" aria-live="polite">
                Showing <strong>{directoryFrom.toLocaleString()}&ndash;{directoryTo.toLocaleString()}</strong> of{' '}
                <strong>{directoryTotal.toLocaleString()}</strong> students
              </div>
              <div className="asm-pagination-controls">
                <label className="asm-page-size">
                  <span>Rows per page</span>
                  <select
                    className="form-control asm-select"
                    aria-label="Students per page"
                    value={directoryLimit}
                    onChange={(e) => {
                      setDirectoryLimit(parseInt(e.target.value, 10));
                      setDirectoryPage(1);
                    }}
                  >
                    {STUDENT_PAGE_SIZES.map((size) => (
                      <option key={size} value={size}>{size}</option>
                    ))}
                  </select>
                </label>
                <button
                  className="btn btn-secondary btn-sm"
                  aria-label="Previous page of students"
                  disabled={directoryPage <= 1 || directoryLoading}
                  onClick={() => setDirectoryPage((prev) => Math.max(1, prev - 1))}
                >
                  <ChevronLeft size={16} /> Prev
                </button>
                <span className="asm-page-position" aria-live="polite">
                  Page {directoryPage} of {directoryTotalPages}
                </span>
                <button
                  className="btn btn-secondary btn-sm"
                  aria-label="Next page of students"
                  disabled={directoryPage >= directoryTotalPages || directoryLoading}
                  onClick={() => setDirectoryPage((prev) => Math.min(directoryTotalPages, prev + 1))}
                >
                  Next <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Faculty Directory Tab */}
      {currentTab === 'faculty' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title={`Faculty & Mentor Master (${faculty.length} Faculty Members)`}
            actions={
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                {isAdminExcelExportAllowed && (
                  <>
                    <button
                      type="button"
                      className="btn btn-gold btn-sm"
                      disabled={excelExportBusy !== null}
                      aria-busy={excelExportBusy === 'faculty-all'}
                      onClick={() =>
                        void runAdminExcelExport(
                          'faculty-all',
                          'Faculty Excel',
                          () => api.adminExcelExport.faculty()
                        )
                      }
                      title="Download all faculty records in Faculty Bulk Upload Template Excel format"
                    >
                      {excelExportBusy === 'faculty-all' ? (
                        <Loader2 size={15} className="spin" aria-hidden="true" />
                      ) : (
                        <FileSpreadsheet size={15} aria-hidden="true" />
                      )}
                      {excelExportBusy === 'faculty-all' ? 'Generating…' : 'Download Faculty Excel'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={excelExportBusy !== null}
                      aria-busy={excelExportBusy === 'mentors-all'}
                      onClick={() =>
                        void runAdminExcelExport(
                          'mentors-all',
                          'Mentors Excel',
                          () => api.adminExcelExport.mentors()
                        )
                      }
                      title="Download only faculty with active mentor assignments (Faculty + Mentor Assignments sheets)"
                    >
                      {excelExportBusy === 'mentors-all' ? (
                        <Loader2 size={15} className="spin" aria-hidden="true" />
                      ) : (
                        <FileSpreadsheet size={15} aria-hidden="true" />
                      )}
                      {excelExportBusy === 'mentors-all' ? 'Generating…' : 'Download Mentors Excel'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={excelExportBusy !== null}
                      aria-busy={excelExportBusy === 'combined-all'}
                      onClick={() =>
                        void runAdminExcelExport(
                          'combined-all',
                          'All Faculty & Mentors Excel',
                          () => api.adminExcelExport.facultyAndMentors()
                        )
                      }
                      title="Download combined workbook with Faculty, Mentors, and Mentor Assignments worksheets"
                    >
                      {excelExportBusy === 'combined-all' ? (
                        <Loader2 size={15} className="spin" aria-hidden="true" />
                      ) : (
                        <FileSpreadsheet size={15} aria-hidden="true" />
                      )}
                      {excelExportBusy === 'combined-all' ? 'Generating…' : 'Download All Faculty & Mentors'}
                    </button>
                  </>
                )}
                <ExportDropdown
                  onExport={async (fmt) => {
                    await api.reports.exportFaculty({ format: fmt, ...scopeParams(facultyScope) });
                  }}
                  label="Export Faculty"
                />
                <button className="btn btn-primary btn-sm" onClick={() => setShowAddFacultyModal(true)}>
                  <Plus size={16} /> Add Faculty Member
                </button>
              </div>
            }
          />

          {/* Faculty / Mentors search — client-side over the already-loaded,
              role-scoped list. Matches name, employee ID, email, designation
              and department; partial and case-insensitive. Department and
              academic year are resolved by the faculty list API. */}
          <div className="card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <ScopeFilterBar
                value={facultyScope}
                departments={scopeDepartments}
                onChange={(next) => setFacultyScope(next)}
              />
              <div style={{ flex: 1, minWidth: '240px', position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--color-slate-400)' }} />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2rem', paddingRight: '2.25rem' }}
                  placeholder="Search by name, employee ID, or email..."
                  value={facultySearch}
                  onChange={(e) => setFacultySearch(e.target.value)}
                  aria-label="Search faculty by name, employee ID, email, designation or department"
                />
                {facultySearch.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setFacultySearch('')}
                    aria-label="Clear faculty search"
                    title="Clear search"
                    style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center', color: 'var(--color-slate-400)', lineHeight: 0 }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)' }} aria-live="polite">
                {facultySearch.trim().length > 0
                  ? `Showing ${filteredFaculty.length} of ${faculty.length} faculty member${faculty.length === 1 ? '' : 's'}`
                  : `${faculty.length} faculty member${faculty.length === 1 ? '' : 's'}`}
              </div>
              {isAdminExcelExportAllowed && (facultySearch.trim().length > 0 || Boolean(facultyScope.departmentId)) && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={excelExportBusy !== null}
                    aria-busy={excelExportBusy === 'faculty-filtered'}
                    onClick={() =>
                      void runAdminExcelExport(
                        'faculty-filtered',
                        'Filtered Faculty Excel',
                        () =>
                          api.adminExcelExport.faculty({
                            search: facultySearch.trim() || undefined,
                            departmentId: facultyScope.departmentId || undefined,
                          })
                      )
                    }
                  >
                    {excelExportBusy === 'faculty-filtered' ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <FileSpreadsheet size={14} aria-hidden="true" />
                    )}
                    Export Filtered Faculty
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={excelExportBusy !== null}
                    aria-busy={excelExportBusy === 'mentors-filtered'}
                    onClick={() =>
                      void runAdminExcelExport(
                        'mentors-filtered',
                        'Filtered Mentors Excel',
                        () =>
                          api.adminExcelExport.mentors({
                            search: facultySearch.trim() || undefined,
                            departmentId: facultyScope.departmentId || undefined,
                          })
                      )
                    }
                  >
                    {excelExportBusy === 'mentors-filtered' ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <FileSpreadsheet size={14} aria-hidden="true" />
                    )}
                    Export Filtered Mentors
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Bulk actions for the selected faculty / mentor records. A Faculty
              record IS the mentor record here, so one action covers both. */}
          <BulkActionBar
            count={facultySelection.count}
            totalEligible={filteredFaculty.length}
            allSelected={
              facultySelection.count > 0 && facultySelection.count === filteredFaculty.length
            }
            itemNoun="faculty member"
            busy={bulkBusy}
            onSelectAll={() => facultySelection.replaceWith(filteredFaculty.map((f: any) => f.id))}
            onClear={facultySelection.clear}
            onDelete={() => setBulkDeleteScope('faculty')}
            onDownload={handleBulkDownloadDocuments}
          />

          <div className="card" style={{ padding: 0 }}>
            {/* Desktop Table View */}
            <div className="table-responsive desktop-only">
              <table className="table">
                <thead>
                  <tr>
                    <th className="bulk-select-cell">
                      <SelectionCheckbox
                        checked={
                          filteredFaculty.length > 0 &&
                          filteredFaculty.every((f: any) => facultySelection.has(f.id))
                        }
                        indeterminate={facultySelection.isPartiallySelected(
                          filteredFaculty.map((f: any) => f.id)
                        )}
                        onChange={() => {
                          const allIds = filteredFaculty.map((f: any) => f.id);
                          if (facultySelection.isAllSelected(allIds)) {
                            facultySelection.removeMany(allIds);
                          } else {
                            facultySelection.addMany(allIds);
                          }
                        }}
                        aria-label="Select all faculty members in the current results"
                        disabled={filteredFaculty.length === 0}
                      />
                    </th>
                    <th>Emp ID</th>
                    <th>Faculty Name</th>
                    <th>Department</th>
                    <th>Designation &amp; Cabin</th>
                    <th>Contact</th>
                    <th>Assigned Mentees</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFaculty.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        {facultySearch.trim().length > 0
                          ? 'No matching faculty found'
                          : 'No faculty members available.'}
                      </td>
                    </tr>
                  ) : (
                    filteredFaculty.map((f) => (
                    <tr key={f.id} className={facultySelection.has(f.id) ? 'row-selected' : undefined}>
                      <td className="bulk-select-cell">
                        <SelectionCheckbox
                          checked={facultySelection.has(f.id)}
                          onChange={() => facultySelection.toggle(f.id)}
                          aria-label={`Select faculty ${f.full_name}`}
                        />
                      </td>
                      <td style={{ fontWeight: 700 }}>{f.employee_id}</td>
                      <td>
                        <strong>{f.full_name}</strong>
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>{f.email}</div>
                      </td>
                      <td>{f.department_code || 'CSE'}</td>
                      <td>
                        {f.designation}
                        <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>{f.cabin_location || '-'}</div>
                      </td>
                      <td>{f.phone_number || '-'}</td>
                      {/* ── Assigned Mentees column ── */}
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', alignItems: 'flex-start' }}>
                          <button
                            onClick={() => setViewMenteesTarget(f)}
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                            title={`View mentees of ${f.full_name}`}
                          >
                            <Eye size={13} style={{ color: 'var(--primary)' }} />
                            <strong style={{ color: f.mentee_count > 0 ? 'var(--text-primary)' : 'var(--text-muted)', fontSize: '0.875rem' }}>
                              {f.mentee_count || 0} Mentee{f.mentee_count !== 1 ? 's' : ''}
                            </strong>
                          </button>
                          {f.is_active === 1 && (
                            <button
                              className="btn btn-sm"
                              style={{ fontSize: '0.72rem', padding: '0.25rem 0.6rem', background: 'rgba(59, 130, 246, 0.12)', color: 'var(--primary)', border: '1px solid rgba(59, 130, 246, 0.28)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                              onClick={() => setAssignMenteesTarget(f)}
                              title={`Assign students to ${f.full_name}`}
                            >
                              <UserPlus size={11} /> Assign
                            </button>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${f.is_active ? 'badge-success' : 'badge-danger'}`}>
                          {f.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.35rem' }}>
                          <button
                            className={`btn btn-sm ${f.is_active ? 'btn-secondary' : 'btn-primary'}`}
                            onClick={() => handleToggleFaculty(f.id)}
                          >
                            {f.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            className="btn btn-sm"
                            style={{
                              fontSize: '0.72rem',
                              padding: '0.35rem 0.6rem',
                              background: 'rgba(139, 92, 246, 0.12)',
                              color: 'var(--tone-info-fg)',
                              border: '1px solid rgba(139, 92, 246, 0.28)',
                              borderRadius: '6px',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem',
                            }}
                            title={`Reassign department for ${f.full_name}`}
                            onClick={() => {
                              setReassignDeptTarget(f);
                              setReassignDeptNewId('');
                              setReassignDeptStep('select');
                            }}
                          >
                            <ArrowRightLeft size={13} /> Reassign Dept
                          </button>
                          <button
                            className="btn btn-sm"
                            style={{
                              padding: '0.35rem 0.6rem',
                              backgroundColor: 'var(--tone-danger-bg)',
                              color: 'var(--tone-danger-fg)',
                              border: '1px solid var(--tone-danger-border)',
                              borderRadius: '6px',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                            }}
                            title={`Permanently Delete Faculty ${f.full_name}`}
                            onClick={() => setDeleteFacultyTarget(f)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View */}
            <div className="mobile-only" style={{ flexDirection: 'column', gap: '0.85rem', padding: '0.85rem' }}>
              {filteredFaculty.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-slate-500)' }}>
                  {facultySearch.trim().length > 0
                    ? 'No matching faculty found'
                    : 'No faculty members available.'}
                </div>
              ) : (
                filteredFaculty.map((f) => (
                  <div
                    key={f.id}
                    className="card"
                    style={{
                      padding: '1rem',
                      borderRadius: '12px',
                      border: facultySelection.has(f.id) ? '1px solid var(--color-gold-500)' : '1px solid var(--border-color)',
                      boxShadow: 'var(--shadow-sm)',
                      background: facultySelection.has(f.id) ? 'var(--table-row-selected)' : 'var(--surface)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', marginBottom: '0.5rem' }}>
                      <SelectionCheckbox
                        checked={facultySelection.has(f.id)}
                        onChange={() => facultySelection.toggle(f.id)}
                        aria-label={`Select faculty ${f.full_name}`}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-slate-500)', letterSpacing: '0.5px' }}>
                          EMP: {f.employee_id}
                        </div>
                        <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--heading)', marginTop: '1px' }}>
                          {f.full_name}
                        </div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--color-slate-500)' }}>{f.email}</div>
                      </div>
                      <span className={`badge ${f.is_active ? 'badge-success' : 'badge-danger'}`}>
                        {f.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </div>

                    <div style={{ background: 'var(--color-slate-50)', padding: '0.75rem', borderRadius: '8px', fontSize: '0.82rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem', margin: '0.65rem 0' }}>
                      <div>
                        <span style={{ color: 'var(--color-slate-500)', fontSize: '0.75rem', display: 'block' }}>Department</span>
                        <strong>{f.department_code || 'IT'}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--color-slate-500)', fontSize: '0.75rem', display: 'block' }}>Designation</span>
                        <strong>{f.designation || 'Faculty'}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--color-slate-500)', fontSize: '0.75rem', display: 'block' }}>Cabin</span>
                        <strong>{f.cabin_location || 'IT Lab'}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--color-slate-500)', fontSize: '0.75rem', display: 'block' }}>Contact</span>
                        <strong>{f.phone_number || '-'}</strong>
                      </div>
                      <div style={{ gridColumn: '1 / -1', borderTop: '1px dashed #E2E8F0', paddingTop: '0.4rem', marginTop: '0.2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: 'var(--color-slate-500)', fontSize: '0.78rem' }}>Assigned Mentees</span>
                        <strong style={{ color: 'var(--tone-info-fg)', fontSize: '0.95rem' }}>{f.mentee_count || 0} Students</strong>
                      </div>
                    </div>

                    {/* Mobile Action Buttons */}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.75rem' }}>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={() => setViewMenteesTarget(f)}
                        style={{ minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', fontWeight: 600 }}
                      >
                        <Eye size={15} /> View Mentees
                      </button>
                      {f.is_active === 1 && (
                        <button
                          className="btn btn-primary btn-sm"
                          onClick={() => setAssignMenteesTarget(f)}
                          style={{ minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', fontWeight: 600 }}
                        >
                          <UserPlus size={15} /> Assign Mentees
                        </button>
                      )}
                    </div>
                    <button
                      className="btn btn-sm"
                      onClick={() => {
                        setReassignDeptTarget(f);
                        setReassignDeptNewId('');
                        setReassignDeptStep('select');
                      }}
                      style={{
                        marginTop: '0.5rem',
                        width: '100%',
                        minHeight: '44px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem',
                        fontWeight: 600,
                        background: 'var(--surface-tint)',
                        color: 'var(--tone-info-fg)',
                        border: '1px solid #DDD6FE',
                      }}
                    >
                      <ArrowRightLeft size={15} /> Reassign Department
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Academic Departments Master Tab */}
      {currentTab === 'departments' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title={`Academic Departments Master (${departments.length} Departments)`}
            actions={
              <button className="btn btn-primary btn-sm" onClick={() => setShowAddDeptModal(true)}>
                <Plus size={16} /> Add Department
              </button>
            }
          />

          <div className="card">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Department Code</th>
                    <th>Department Name</th>
                    <th>Enrolled Students</th>
                    <th>Faculty Members</th>
                  </tr>
                </thead>
                <tbody>
                  {departments.length === 0 ? (
                    <tr>
                      <td colSpan={4} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        No departments found.
                      </td>
                    </tr>
                  ) : (
                    departments.map((d) => (
                      <tr key={d.id}>
                        <td style={{ fontWeight: 700, color: 'var(--heading)' }}>
                          <span className="badge badge-primary">{d.code}</span>
                        </td>
                        <td><strong>{d.name}</strong></td>
                        <td>{d.student_count || 0} Students</td>
                        <td>{d.faculty_count || 0} Faculty</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Mentor Reassignment Desk Tab */}
      {currentTab === 'reassignment' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Institutional Mentor Reassignment Desk"
            subtitle={<>Enforces the Cardinal Rule: <strong>Student Data is Permanent</strong>. When Mentor A is changed to Mentor B, all academic, meeting, and mentoring records are preserved.</>}
          />

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: '1.5rem' }}>
            <div className="card" style={{ borderLeft: '4px solid #C59B27' }}>
              <div className="card-header">
                <h3 className="card-title"><UserCog size={18} /> Execute Mentor Reassignment</h3>
              </div>
              <form onSubmit={handleReassignMentor}>
                <div className="form-group">
                  <label className="form-label">Select Student / Mentee</label>
                  <select
                    className="form-control"
                    value={reassignForm.studentId}
                    onChange={(e) => setReassignForm({ ...reassignForm, studentId: e.target.value })}
                    required
                  >
                    <option value="">-- Choose Student --</option>
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name} ({s.register_number}) — Current: {s.current_mentor_name || 'None'}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Assign New Mentor</label>
                  <select
                    className="form-control"
                    value={reassignForm.newMentorId}
                    onChange={(e) => setReassignForm({ ...reassignForm, newMentorId: e.target.value })}
                    required
                  >
                    <option value="">-- Choose New Faculty Mentor --</option>
                    {faculty
                      .filter((f) => f.is_active)
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.full_name} ({f.designation}, {f.cabin_location})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Effective Transfer Date</label>
                  <input
                    type="date"
                    className="form-control"
                    value={reassignForm.effectiveDate}
                    onChange={(e) => setReassignForm({ ...reassignForm, effectiveDate: e.target.value })}
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Institutional Reason for Change (Mandatory Audit Requirement)</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    value={reassignForm.reasonForChange}
                    onChange={(e) => setReassignForm({ ...reassignForm, reasonForChange: e.target.value })}
                    placeholder="e.g. Faculty sabbatical, department rotation, student section change..."
                    required
                  />
                </div>

                <button type="submit" className="btn btn-gold" style={{ width: '100%', padding: '0.75rem' }}>
                  Execute Reassignment with Full Historical Ledger
                </button>
              </form>
            </div>

            <div className="card" style={{ backgroundColor: 'var(--color-slate-50)' }}>
              <div className="card-header">
                <h3 className="card-title"><CheckCircle2 size={18} /> Institutional Guarantee</h3>
              </div>
              <ul style={{ paddingLeft: '1.25rem', fontSize: '0.85rem', color: 'var(--color-slate-600)', lineHeight: 1.8 }}>
                <li><strong>Permanent Student ID</strong>: Student retains the exact same ID and Register Number.</li>
                <li><strong>Academic Persistence</strong>: 10th/12th, Cut-off, and Semesters 1-8 CGPA/arrears remain 100% untouched.</li>
                <li><strong>Past Mentoring Preservation</strong>: Prior mentoring entries made by old mentors remain intact.</li>
                <li><strong>Saturday Meetings Record</strong>: Past Saturday meeting records retain previous mentor references.</li>
                <li><strong>Audited Transition</strong>: Old assignment status becomes <code>COMPLETED</code>; new assignment becomes <code>ACTIVE</code>.</li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Saturday Settings Tab */}
      {currentTab === 'saturday-settings' && (
        <div style={{ maxWidth: '680px', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
          <div>
            <PageHeader
              eyebrow="Administration"
              title="Institutional Saturday Meeting Configuration"
              subtitle={<>Saturday is institutionally fixed. Mentors and students automatically follow this configured schedule.</>}
            />

            <div className="card">
              <form onSubmit={handleUpdateSettings}>
                <div className="form-group">
                  <label className="form-label">Fixed Meeting Day</label>
                  <input
                    type="text"
                    className="form-control"
                    value={settingsForm.meetingDay}
                    disabled
                    style={{ backgroundColor: 'var(--color-slate-100)' }}
                  />
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>Institutional policy dictates Saturday is fixed.</span>
                </div>

                <div className="form-group">
                  <label className="form-label">Configured Meeting Time</label>
                  <input
                    type="text"
                    className="form-control"
                    value={settingsForm.meetingTime}
                    onChange={(e) => setSettingsForm({ ...settingsForm, meetingTime: e.target.value })}
                    placeholder="e.g. 10:30 AM"
                    required
                  />
                </div>

                <div className="form-group">
                  <label className="form-label">Default Meeting Venue / Location</label>
                  <input
                    type="text"
                    className="form-control"
                    value={settingsForm.meetingLocation}
                    onChange={(e) => setSettingsForm({ ...settingsForm, meetingLocation: e.target.value })}
                    placeholder="e.g. Faculty Cabin / Mentoring Room"
                    required
                  />
                </div>

                <button type="submit" className="btn btn-primary" style={{ padding: '0.65rem 1.5rem' }}>
                  Save Saturday Configuration
                </button>
              </form>
            </div>
          </div>

          {/* Maintenance Mode Control */}
          <div>
            <PageHeader
              eyebrow="System Maintenance"
              title="Maintenance Mode"
              subtitle={<>Enable or disable system-wide maintenance. While ON, non-admin access to all business APIs is refused with HTTP 503 and users see the Maintenance Page. Admin login and dashboard access are preserved.</>}
            />

            <div className="card" style={{ padding: '1.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h4 style={{ margin: '0 0 0.25rem', fontSize: '1rem', fontWeight: 600 }}>Maintenance Mode Status</h4>
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
                    When enabled, students, mentors, faculty, HODs and Directors cannot access the application; only Administrators can log in and disable it.
                  </p>
                </div>
                <div>
                  <span
                    className={`badge ${settings.maintenance_mode_enabled === 'ENABLED' ? 'badge-danger' : 'badge-success'}`}
                    style={{ fontSize: '0.85rem', padding: '0.35rem 0.85rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}
                  >
                    {settings.maintenance_mode_enabled === 'ENABLED' ? 'MAINTENANCE ON' : 'MAINTENANCE OFF'}
                  </span>
                </div>
              </div>

              <div
                style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '10px',
                  marginBottom: '1.25rem',
                  backgroundColor: settings.maintenance_mode_enabled === 'ENABLED' ? 'var(--tone-danger-bg)' : 'var(--tone-success-bg)',
                  border: `1px solid ${settings.maintenance_mode_enabled === 'ENABLED' ? 'var(--tone-danger-border)' : 'var(--tone-success-border)'}`,
                  color: settings.maintenance_mode_enabled === 'ENABLED' ? 'var(--tone-danger-fg)' : 'var(--tone-success-fg)',
                  fontSize: '0.85rem',
                  lineHeight: 1.5,
                }}
              >
                {settings.maintenance_mode_enabled === 'ENABLED' ? (
                  <>
                    <strong>Maintenance mode is Active.</strong> The system is offline for all non-admin users. Existing data is fully preserved and access resumes immediately when disabled.
                  </>
                ) : (
                  <>
                    <strong>Maintenance mode is Disabled.</strong> The system is operational for all roles.
                  </>
                )}
              </div>

              <button
                type="button"
                className={`btn ${settings.maintenance_mode_enabled === 'ENABLED' ? 'btn-danger' : 'btn-primary'}`}
                onClick={handleToggleMaintenance}
                style={{ padding: '0.65rem 1.5rem', fontWeight: 600 }}
              >
                {settings.maintenance_mode_enabled === 'ENABLED' ? 'Disable Maintenance Mode' : 'Enable Maintenance Mode'}
              </button>
            </div>
          </div>

          {/* Maintenance Notice (title / message / ETA / contact) */}
          <div>
            <PageHeader
              eyebrow="Maintenance Notice"
              title="Configurable Maintenance Notice"
              subtitle={<>Optional title, message, estimated completion time and support contact shown on the Maintenance Page. Leave a field blank to use the default.</>}
            />

            <div className="card" style={{ padding: '1.5rem' }}>
              <form onSubmit={handleUpdateMaintenance}>
                <div className="form-group">
                  <label className="form-label">Maintenance Title</label>
                  <input
                    type="text"
                    className="form-control"
                    value={maintenanceForm.maintenanceTitle}
                    onChange={(e) => setMaintenanceForm({ ...maintenanceForm, maintenanceTitle: e.target.value })}
                    placeholder={`e.g. "We're Under Maintenance"`}
                  />
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>Defaults to &quot;We&apos;re Under Maintenance&quot; when blank.</span>
                </div>

                <div className="form-group">
                  <label className="form-label">Maintenance Message</label>
                  <textarea
                    className="form-control"
                    rows={3}
                    value={maintenanceForm.maintenanceMessage}
                    onChange={(e) => setMaintenanceForm({ ...maintenanceForm, maintenanceMessage: e.target.value })}
                    placeholder='e.g. "The system is temporarily offline for scheduled maintenance. It will be available again once maintenance is complete."'
                  />
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>Defaults to the standard institutional notice when blank.</span>
                </div>

                <div className="form-group">
                  <label className="form-label">Estimated Completion (optional)</label>
                  <input
                    type="text"
                    className="form-control"
                    value={maintenanceForm.maintenanceEta}
                    onChange={(e) => setMaintenanceForm({ ...maintenanceForm, maintenanceEta: e.target.value })}
                    placeholder='e.g. "2:00 PM" or "End of day"'
                  />
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>Optional. Omit to show no estimate — no fabricated countdown is displayed.</span>
                </div>

                <div className="form-group">
                  <label className="form-label">Support / Contact (optional)</label>
                  <input
                    type="text"
                    className="form-control"
                    value={maintenanceForm.maintenanceContact}
                    onChange={(e) => setMaintenanceForm({ ...maintenanceForm, maintenanceContact: e.target.value })}
                    placeholder='e.g. "support@ksrce.ac.in" or "IT Helpdesk: ext. 102"'
                  />
                  <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>Optional. Omit to show no contact information.</span>
                </div>

                <button type="submit" className="btn btn-primary" style={{ padding: '0.65rem 1.5rem' }}>
                  Save Maintenance Notice
                </button>
              </form>
            </div>
          </div>

          <div>
            <PageHeader
              eyebrow="Institutional Feature Access Control"
              title="My Growth Plan – Institutional Access Control"
              subtitle={<>Enable or disable the My Growth Plan feature across student and mentor dashboards. Default status is DISABLED.</>}
            />

            <div className="card" style={{ padding: '1.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h4 style={{ margin: '0 0 0.25rem', fontSize: '1rem', fontWeight: 600 }}>My Growth Plan Status</h4>
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
                    Controls student goal setting, semester tracking, and mentor growth-plan reviews.
                  </p>
                </div>
                <div>
                  <span
                    className={`badge ${settings.my_growth_plan_enabled === 'ENABLED' ? 'badge-success' : 'badge-danger'}`}
                    style={{ fontSize: '0.85rem', padding: '0.35rem 0.85rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}
                  >
                    {settings.my_growth_plan_enabled === 'ENABLED' ? 'ENABLED' : 'DISABLED'}
                  </span>
                </div>
              </div>

              <div
                style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '6px',
                  marginBottom: '1.25rem',
                  backgroundColor: settings.my_growth_plan_enabled === 'ENABLED' ? 'var(--tone-success-bg)' : 'var(--tone-danger-bg)',
                  border: `1px solid ${settings.my_growth_plan_enabled === 'ENABLED' ? 'var(--tone-success-border)' : 'var(--tone-danger-border)'}`,
                  color: settings.my_growth_plan_enabled === 'ENABLED' ? 'var(--tone-success-fg)' : 'var(--tone-danger-fg)',
                  fontSize: '0.85rem',
                  lineHeight: 1.5,
                }}
              >
                {settings.my_growth_plan_enabled === 'ENABLED' ? (
                  <>
                    <strong>Feature is currently Active.</strong> Students can view and update their career growth plans, semester milestones, and skill roadmaps. Mentors can track assigned mentees' progress.
                  </>
                ) : (
                  <>
                    <strong>Feature is currently Disabled.</strong> My Growth Plan is hidden from Student and Mentor dashboard navigations, and direct API endpoints are locked (403 Forbidden). Existing data is fully preserved.
                  </>
                )}
              </div>

              <button
                type="button"
                className={`btn ${settings.my_growth_plan_enabled === 'ENABLED' ? 'btn-danger' : 'btn-primary'}`}
                onClick={handleToggleGrowthPlan}
                style={{ padding: '0.65rem 1.5rem', fontWeight: 600 }}
              >
                {settings.my_growth_plan_enabled === 'ENABLED' ? 'Disable My Growth Plan' : 'Enable My Growth Plan'}
              </button>
            </div>
          </div>

          <div>
            <PageHeader
              eyebrow="Institutional Feature Access Control"
              title="5-Domain Mentoring – Institutional Access Control"
              subtitle={<>Enable or disable the complete 5-Domain Mentoring feature across all role dashboards. Default status is DISABLED.</>}
            />

            <div className="card" style={{ padding: '1.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <h4 style={{ margin: '0 0 0.25rem', fontSize: '1rem', fontWeight: 600 }}>5-Domain Mentoring Status</h4>
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
                    Controls mentoring records, the mentoring desk, mentoring history and related navigation for every role.
                  </p>
                </div>
                <div>
                  <span
                    className={`badge ${settings.five_domain_mentoring_enabled === 'ENABLED' ? 'badge-success' : 'badge-danger'}`}
                    style={{ fontSize: '0.85rem', padding: '0.35rem 0.85rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}
                  >
                    {settings.five_domain_mentoring_enabled === 'ENABLED' ? 'ENABLED' : 'DISABLED'}
                  </span>
                </div>
              </div>

              <div
                style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '6px',
                  marginBottom: '1.25rem',
                  backgroundColor: settings.five_domain_mentoring_enabled === 'ENABLED' ? 'var(--tone-success-bg)' : 'var(--tone-danger-bg)',
                  border: `1px solid ${settings.five_domain_mentoring_enabled === 'ENABLED' ? 'var(--tone-success-border)' : 'var(--tone-danger-border)'}`,
                  color: settings.five_domain_mentoring_enabled === 'ENABLED' ? 'var(--tone-success-fg)' : 'var(--tone-danger-fg)',
                  fontSize: '0.85rem',
                  lineHeight: 1.5,
                }}
              >
                {settings.five_domain_mentoring_enabled === 'ENABLED' ? (
                  <>
                    <strong>Feature is currently Active.</strong> Authorized roles can see 5-Domain Mentoring again; all historical records remain intact.
                  </>
                ) : (
                  <>
                    <strong>Feature is currently Disabled.</strong> Navigation and dashboard entry points are hidden for all roles and direct 5-domain record API access is blocked (403 Forbidden). Existing records are preserved. Saturday Meetings are unaffected.
                  </>
                )}
              </div>

              <button
                type="button"
                className={`btn ${settings.five_domain_mentoring_enabled === 'ENABLED' ? 'btn-danger' : 'btn-primary'}`}
                onClick={handleToggleFiveDomainMentoring}
                style={{ padding: '0.65rem 1.5rem', fontWeight: 600 }}
              >
                {settings.five_domain_mentoring_enabled === 'ENABLED' ? 'Disable 5-Domain Mentoring' : 'Enable 5-Domain Mentoring'}
              </button>
            </div>
          </div>

          {/* Academic-year promotion: the Admin-only confirmation that lets class
              assignments move to the next session (kept in System Settings so it
              sits with the other institutional controls). */}
          <div>
            <AcademicYearPromotionCard />
          </div>
        </div>
      )}

      {/* Audit Trail Tab */}
      {currentTab === 'audit-trail' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Institutional Compliance & Security Audit Logs"
          />

          <div className="card">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>User</th>
                    <th>Role</th>
                    <th>Action</th>
                    <th>Entity</th>
                    <th>Entity ID</th>
                    <th>IP / Agent</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        No audit records logged.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)' }}>
                        {new Date(log.created_at).toLocaleString()}
                      </td>
                      <td style={{ fontWeight: 600 }}>{log.user_name || log.username || 'System'}</td>
                      <td><span className="badge badge-primary">{log.user_role || 'ADMIN'}</span></td>
                      <td><span className="badge badge-info">{log.action}</span></td>
                      <td>{log.entity}</td>
                      <td style={{ fontSize: '0.78rem' }}>{log.entity_id || '-'}</td>
                      <td style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)' }}>{log.ip_address || '127.0.0.1'}</td>
                    </tr>
                  ))
                )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Reports Tab */}
      {currentTab === 'reports' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Institutional Reports & Exports"
            actions={
              <ExportDropdown
                onExport={async (fmt) => {
                  await api.reports.exportStudents({ format: fmt, ...scopeParams(directoryScope) });
                }}
                label="Export Mentee Roster"
              />
            }
          />

          <div className="card">
            <div className="card-header">
              <h3 className="card-title"><BarChart3 size={18} /> Departmental Mentoring Progress Summary</h3>
            </div>
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Dept Code</th>
                    <th>Department Name</th>
                    <th>Total Students</th>
                    <th>Assigned Students</th>
                    <th>Faculty Count</th>
                    <th>Saturday Sessions</th>
                  </tr>
                </thead>
                <tbody>
                  {departments.map((d) => (
                    <tr key={d.id}>
                      <td style={{ fontWeight: 700 }}>{d.code}</td>
                      <td>{d.name}</td>
                      <td>{d.student_count || 0}</td>
                      <td><span className="badge badge-success">{d.student_count || 0}</span></td>
                      <td>{d.faculty_count || 0}</td>
                      <td>{stats?.totalMeetings || 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {lazyTab(
            <ExportCentre
              eyebrow="Institution-wide"
              title="Export Centre"
              subtitle="Download role-scoped reports generated from the same services the dashboards read."
            />
          )}
        </div>
      )}

      {/* Feeder Schools Directory Tab */}
      {currentTab === 'schools' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title={`Institutional Feeder Schools Directory (${schools.length} Schools)`}
          />

          <div className="card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: '240px', position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--color-slate-400)' }} />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2rem' }}
                  placeholder="Search feeder schools by name, city, district..."
                  value={schoolSearchQuery}
                  onChange={(e) => setSchoolSearchQuery(e.target.value)}
                />
              </div>
              <input
                type="text"
                className="form-control"
                style={{ width: '180px' }}
                placeholder="Filter by District..."
                value={schoolDistrictFilter}
                onChange={(e) => setSchoolDistrictFilter(e.target.value)}
              />
            </div>
          </div>

          <div className="card">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>School Code</th>
                    <th>School Name</th>
                    <th>City / Town</th>
                    <th>District</th>
                    <th>Board</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {schools
                    .filter((s) => {
                      const name = s.schoolName || s.name || '';
                      const city = s.city || '';
                      const dist = s.district || '';
                      const matchQuery =
                        !schoolSearchQuery ||
                        name.toLowerCase().includes(schoolSearchQuery.toLowerCase()) ||
                        city.toLowerCase().includes(schoolSearchQuery.toLowerCase()) ||
                        dist.toLowerCase().includes(schoolSearchQuery.toLowerCase());
                      const matchDist =
                        !schoolDistrictFilter || dist.toLowerCase().includes(schoolDistrictFilter.toLowerCase());
                      return matchQuery && matchDist;
                    })
                    .map((s, idx) => (
                      <tr key={s._id || s.id || idx}>
                        <td style={{ fontWeight: 700, color: 'var(--heading)' }}>SCH-{(idx + 1).toString().padStart(3, '0')}</td>
                        <td style={{ fontWeight: 600 }}>{s.schoolName || s.name}</td>
                        <td>{s.city}</td>
                        <td>{s.district}</td>
                        <td><span className="badge badge-info">{s.schoolType || s.board || 'State Board'}</span></td>
                        <td><span className="badge badge-success">Active</span></td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Mentor Assignment Tab */}
      {currentTab === 'assignment' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Mentor Assignment Desk"
            actions={
              <button
                type="button"
                className="btn btn-gold btn-sm"
                onClick={() => setShowBulkAssign(true)}
              >
                <ArrowRightLeft size={16} /> Bulk Assign Mentees
              </button>
            }
          />

          {/* Mentor search — same client-side matcher over the already-loaded,
              role-scoped roster. Matches mentor name, employee ID, email,
              designation and department. */}
          <div className="card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: '240px', position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--color-slate-400)' }} />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2rem', paddingRight: '2.25rem' }}
                  placeholder="Search by name, employee ID, or email... (try “About Us”)"
                  value={mentorSearch}
                  onChange={(e) => setMentorSearch(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter on the exact "About Us" query opens the About Us page,
                    // mirroring selecting the visible result below. An incomplete
                    // query never triggers this.
                    if (e.key === 'Enter' && showAboutUsResult) {
                      e.preventDefault();
                      navigate('/about');
                    }
                  }}
                  aria-label="Search mentors by name, employee ID, email, designation or department. Type About Us to open the About Us page."
                />
                {mentorSearch.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMentorSearch('')}
                    aria-label="Clear mentor search"
                    title="Clear search"
                    style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center', color: 'var(--color-slate-400)', lineHeight: 0 }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)' }} aria-live="polite">
                {mentorSearch.trim().length > 0
                  ? `Showing ${filteredMentors.length} of ${faculty.length} mentor${faculty.length === 1 ? '' : 's'}`
                  : `${faculty.length} mentor${faculty.length === 1 ? '' : 's'}`}
              </div>
            </div>
          </div>

          {/* "About Us" search result. Appears only for the exact query so it
              never interferes with ordinary mentor search. */}
          {showAboutUsResult && (
            <div className="card" style={{ padding: '0.4rem', marginBottom: '1.25rem' }}>
              <div
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  color: 'var(--color-slate-400)',
                  padding: '0.35rem 0.6rem 0.2rem',
                }}
              >
                Pages
              </div>
              <button
                type="button"
                onClick={() => navigate('/about')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  width: '100%',
                  textAlign: 'left',
                  background: 'none',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '0.6rem',
                  cursor: 'pointer',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--color-navy-50)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'none';
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    backgroundColor: 'var(--color-navy-50)',
                    color: 'var(--heading)',
                    flexShrink: 0,
                  }}
                >
                  <School size={18} />
                </span>
                <span style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontWeight: 700, color: 'var(--heading)' }}>
                    About Us
                  </span>
                  <span style={{ display: 'block', fontSize: '0.8rem', color: 'var(--color-slate-500)' }}>
                    View Page — institution and platform information
                  </span>
                </span>
                <ChevronRight size={16} style={{ color: 'var(--color-slate-400)' }} aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="card" style={{ padding: '1.25rem', marginBottom: '1.25rem', backgroundColor: 'var(--surface-tint)', border: '1px solid var(--tone-info-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <UserCheck size={24} color="#1D4ED8" />
              <div>
                <h4 style={{ margin: 0, color: 'var(--tone-info-fg)', fontWeight: 700 }}>Faculty Mentoring Roster</h4>
                <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: 'var(--tone-info-fg)' }}>
                  Assign students to faculty mentors. Total Faculty: <strong>{faculty.length}</strong> • Total Enrolled Students: <strong>{students.length}</strong>
                </p>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Faculty Name</th>
                    <th>Employee ID</th>
                    <th>Department</th>
                    <th>Designation</th>
                    <th>Assigned Mentees</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMentors.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        {mentorSearch.trim().length > 0
                          ? showAboutUsResult
                            ? 'No mentors match “About Us” — open the About Us result above.'
                            : 'No matching mentors found'
                          : 'No mentors available.'}
                      </td>
                    </tr>
                  ) : (
                    filteredMentors.map((f) => (
                    <tr key={f.id}>
                      <td style={{ fontWeight: 600 }}>{f.full_name}</td>
                      <td>{f.employee_id}</td>
                      <td>{facultyDepartmentLabel(f)}</td>
                      <td>{f.designation}</td>
                      <td>
                        <span className={`badge ${f.mentee_count > 0 ? 'badge-success' : 'badge-warning'}`}>
                          {f.mentee_count || 0} Students
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => setAssignMenteesTarget(f)}
                          >
                            <UserPlus size={14} /> Assign Mentees
                          </button>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setViewMenteesTarget(f)}
                          >
                            <Eye size={14} /> View Roster
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Faculty action modals. Rendered at page level so both the Faculty /
          Mentors tab and the Mentor Assignment desk can open the same actions. */}
      {assignMenteesTarget && (
        <AssignMenteesModal
          faculty={assignMenteesTarget}
          departments={departments}
          batches={batches}
          onClose={() => setAssignMenteesTarget(null)}
          onAssigned={(newCount) => {
            refreshFacultyMenteeCount(assignMenteesTarget.id, newCount);
            setAssignMenteesTarget(null);
          }}
        />
      )}

      {viewMenteesTarget && (
        <ViewMenteesModal
          faculty={viewMenteesTarget}
          onClose={() => setViewMenteesTarget(null)}
          onCountChanged={(newCount) => refreshFacultyMenteeCount(viewMenteesTarget.id, newCount)}
          onViewStudent={(sid) => { setViewMenteesTarget(null); setSelectedStudentId(sid); }}
        />
      )}

      {/* Bulk Upload & Assign Mentees (Admin, college-wide) */}
      {showBulkAssign && lazyTab(
        <BulkAssignMentees
          isOpen={showBulkAssign}
          onClose={() => setShowBulkAssign(false)}
          onCompleted={() => {
            loadData();
          }}
        />
      )}

      {/* Overview statistics-card drill-down. Renders only when a card is open. */}
      <StatDetailsModal
        cardKey={statCard}
        cardValue={statCardValue}
        onClose={() => setStatCard(null)}
      />

      {/* SNH Cross-Department Mentor-Mentee Management */}
      {currentTab === 'snh-management' && lazyTab(<SnhDashboard role="ADMIN" />)}

      {/* Student Documents Tab */}
      {currentTab === 'documents' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Institutional Student Documents & Verification Desk"
            actions={
              isLeadership && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={deletingAllDocs}
                  onClick={() => setShowDeleteAllDocsModal(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontWeight: 700,
                    padding: '0.55rem 1.15rem',
                    borderRadius: '8px',
                  }}
                >
                  <Trash2 size={16} />
                  {deletingAllDocs ? 'Deleting All Documents...' : 'Delete All Documents'}
                </button>
              )
            }
          />

          <div className="card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: '220px', position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--color-slate-400)' }} />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2rem' }}
                  placeholder="Filter student documents by name or register number..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>
          </div>

          <div className="card">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Register Number</th>
                    <th>Student Name</th>
                    <th>Department</th>
                    <th>Batch</th>
                    <th>Profile Status</th>
                    <th>Assigned Mentor</th>
                    <th>Document Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '2rem', color: 'var(--color-slate-500)' }}>
                        No student documents records found.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((s) => (
                      <tr key={s.id}>
                        <td style={{ fontWeight: 700, color: 'var(--heading)' }}>{s.register_number}</td>
                        <td style={{ fontWeight: 600 }}>{s.full_name}</td>
                        <td>{s.department_code || '—'}</td>
                        <td>{s.batch_name}</td>
                        <td>
                          {s.profile_completed ? (
                            <span className="badge badge-success">Completed</span>
                          ) : (
                            <span className="badge badge-warning">Pending Wizard</span>
                          )}
                        </td>
                        <td>{mentorLabel(s)}</td>
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setDocumentsStudent(s)}
                          >
                            <FileCheck size={14} /> Open Student Documents
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Global purge confirmation — explicit, admin-only, cannot be undone */}
          <Modal
            isOpen={showDeleteAllDocsModal}
            onClose={() => {
              if (deletingAllDocs) return;
              setShowDeleteAllDocsModal(false);
            }}
            title="Delete ALL Documents?"
            footer={
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={deletingAllDocs}
                  onClick={() => setShowDeleteAllDocsModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={deletingAllDocs}
                  onClick={handleDeleteAllDocuments}
                  style={{ fontWeight: 700 }}
                >
                  {deletingAllDocs ? 'Deleting...' : 'Yes, Delete ALL Documents'}
                </button>
              </div>
            }
          >
            <div
              style={{
                display: 'flex',
                gap: '0.85rem',
                alignItems: 'flex-start',
                background: 'var(--tone-danger-bg)',
                border: '1px solid var(--tone-danger-border)',
                borderRadius: '8px',
                padding: '1rem',
              }}
            >
              <AlertTriangle size={22} color="#DC2626" style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ fontSize: '0.9rem', color: 'var(--tone-danger-fg)', lineHeight: 1.5 }}>
                <strong style={{ display: 'block', marginBottom: '0.35rem' }}>This action cannot be undone.</strong>
                This will permanently delete <strong>every deletable student document record</strong> in
                the system together with the corresponding files stored on the server. Students, staff
                and all other records are not affected, but no deleted document can be recovered or
                re-verified.
                <br />
                <br />
                <strong style={{ display: 'block', marginBottom: '0.35rem' }}>Mentor-confirmed records are protected.</strong>
                Documents a mentor has confirmed are official verified academic records and are
                permanently locked, so they are <strong>retained</strong> and cannot be deleted — by an
                administrator or anyone else. The response reports exactly how many were retained.
              </div>
            </div>
          </Modal>
        </div>
      )}

      {/* Counselling Records Tab */}
      {currentTab === 'counselling' && fiveDomainMentoringEnabled && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Institutional 5-Domain Mentoring Hub"
          />

          <div className="grid-cols-4" style={{ marginBottom: '1.5rem' }}>
            {[
              { title: 'Academic Domain', desc: 'Arrears, internal marks, study habits', color: 'var(--tone-info-fg)' },
              { title: 'Attendance Domain', desc: 'Biometric tracking, Saturday sessions', color: 'var(--tone-warning-fg)' },
              { title: 'Career Guidance', desc: 'Skill upgrades, internships, placements', color: 'var(--tone-success-fg)' },
              { title: 'Emotional & Social', desc: 'Wellbeing, stress, discipline, personal', color: 'var(--tone-info-fg)' },
            ].map((d, i) => (
              <div key={i} className="card" style={{ padding: '1rem', borderTop: `3px solid ${d.color}` }}>
                <h4 style={{ margin: '0 0 4px', fontSize: '0.95rem', color: 'var(--heading)' }}>{d.title}</h4>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--color-slate-500)' }}>{d.desc}</p>
              </div>
            ))}
          </div>

          {/* Mentoring Records search — client-side over the already-loaded,
              role-scoped roster: one request per page load, never one per
              keystroke. Matches student name, register number, department,
              mentor name and mentor employee ID (case-insensitive, partial,
              every word must match). */}
          <div className="card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: '260px', position: 'relative' }}>
                <Search size={16} style={{ position: 'absolute', left: '10px', top: '10px', color: 'var(--color-slate-400)' }} />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2rem', paddingRight: '2.25rem' }}
                  placeholder="Search by student name, register number, department, mentor or employee ID..."
                  value={mentoringSearchInput}
                  onChange={(e) => setMentoringSearchInput(e.target.value)}
                  aria-label="Search mentoring records by student name, register number, department, mentor name or mentor employee ID"
                />
                {mentoringSearchInput.length > 0 && (
                  <button
                    type="button"
                    onClick={clearMentoringSearch}
                    aria-label="Clear mentoring search"
                    title="Clear search"
                    style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', padding: '4px', display: 'flex', alignItems: 'center', color: 'var(--color-slate-400)', lineHeight: 0 }}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)' }} aria-live="polite">
                {mentoringSearch.trim().length > 0
                  ? `Showing ${mentoringMatches.length} of ${students.length} student${students.length === 1 ? '' : 's'}`
                  : `${students.length} student${students.length === 1 ? '' : 's'}`}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title"><FileText size={18} /> Student Mentoring Directory</h3>
            </div>
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Register Number</th>
                    <th>Student Name</th>
                    <th>Department</th>
                    <th>Arrears</th>
                    <th>Assigned Mentor</th>
                    <th>Mentoring Action</th>
                  </tr>
                </thead>
                <tbody>
                  {mentoringRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: 0, border: 'none' }}>
                        <EmptyState
                          icon={<GraduationCap size={28} />}
                          title={students.length === 0 ? 'No Students Enrolled' : 'No Mentoring Records Found'}
                          description={
                            students.length === 0
                              ? 'No student records are currently available for this account.'
                              : `Nothing matched "${mentoringSearch.trim()}". Search by student name, register number, department, mentor name or mentor employee ID.`
                          }
                          action={
                            mentoringSearchInput ? (
                              <button className="btn btn-secondary btn-sm" onClick={clearMentoringSearch}>
                                <X size={14} /> Clear Search
                              </button>
                            ) : undefined
                          }
                          compact
                        />
                      </td>
                    </tr>
                  ) : (
                    mentoringRows.map((s) => (
                      <tr key={s.id}>
                        <td style={{ fontWeight: 700 }}>{s.register_number}</td>
                        <td>{s.full_name}</td>
                        <td>{s.department_code || '—'}</td>
                        <td>
                          <span className={`badge ${s.total_arrears > 0 ? 'badge-danger' : 'badge-success'}`}>
                            {s.total_arrears || 0} Arrears
                          </span>
                        </td>
                        <td>
                          {hasActiveMentor(s) ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                              <span className="badge badge-success" style={{ alignSelf: 'flex-start' }}>
                                {s.current_mentor_name}
                              </span>
                              {s.mentor_employee_id && (
                                <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>
                                  {s.mentor_employee_id}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="badge badge-warning" title="No active mentor assignment">
                              Unassigned
                            </span>
                          )}
                        </td>
                        <td>
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => setSelectedStudentId(s.id)}
                          >
                            <FileText size={14} /> View Student Mentoring
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Bar — every student stays reachable by walking the
                pages, and the range is computed from the SAME filtered set the
                table renders, so the pager can never disagree with it. */}
            {mentoringMatches.length > 0 && (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '0.75rem 1rem',
                  borderTop: '1px solid var(--border-color)',
                  backgroundColor: 'var(--surface-hover)',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                }}
              >
                <div style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)' }}>
                  Showing <strong>{mentoringFrom.toLocaleString()}&ndash;{mentoringTo.toLocaleString()}</strong> of{' '}
                  <strong>{mentoringMatches.length.toLocaleString()}</strong> students
                  {mentoringTotalPages > 1 && (
                    <span> (Page {mentoringSafePage} of {mentoringTotalPages})</span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <select
                    className="form-control"
                    aria-label="Mentoring records per page"
                    style={{ width: 'auto', padding: '0.25rem 0.5rem', fontSize: '0.85rem' }}
                    value={mentoringLimit}
                    onChange={(e) => {
                      setMentoringLimit(parseInt(e.target.value, 10));
                      setMentoringPage(1);
                    }}
                  >
                    {STUDENT_PAGE_SIZES.map((size) => (
                      <option key={size} value={size}>{size} / page</option>
                    ))}
                  </select>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={mentoringSafePage <= 1}
                    onClick={() => setMentoringPage(Math.max(1, mentoringSafePage - 1))}
                  >
                    <ChevronLeft size={16} /> Prev
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={mentoringSafePage >= mentoringTotalPages}
                    onClick={() => setMentoringPage(Math.min(mentoringTotalPages, mentoringSafePage + 1))}
                  >
                    Next <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Saturday Meetings Tab */}
      {currentTab === 'meetings' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Institutional Saturday Mentoring Meetings Monitor"
            subtitle={<>Fixed Institutional Day: <strong>{settingsForm.meetingDay}</strong> at <strong>{settingsForm.meetingTime}</strong> in <strong>{settingsForm.meetingLocation}</strong></>}
            actions={
              <button
                className="btn btn-secondary"
                onClick={async () => {
                  try {
                    setNotifTriggerLoading(true);
                    await api.notifications.triggerReminders('SATURDAY_TODAY');
                    toast.success('Saturday mentoring reminders successfully dispatched to all mentors and mentees.');
                    setTimeout(() => setNotifTriggerSuccess(null), 4000);
                  } catch (e: any) {
                    toast.error(e.message || 'Failed to dispatch reminders');
                  } finally {
                    setNotifTriggerLoading(false);
                  }
                }}
                disabled={notifTriggerLoading}
              >
                <CalendarCheck2 size={16} /> {notifTriggerLoading ? 'Sending Alerts...' : 'Trigger Saturday Meeting Alerts'}
              </button>
            }
          />

          {notifTriggerSuccess && (
            <div style={{ backgroundColor: 'var(--tone-success-bg)', color: 'var(--tone-success-fg)', padding: '0.75rem 1rem', borderRadius: '8px', marginBottom: '1rem', border: '1px solid #6EE7B7' }}>
              ✓ {notifTriggerSuccess}
            </div>
          )}

          <div className="card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <ScopeFilterBar
              value={meetingScope}
              departments={scopeDepartments}
              onChange={(next) => setMeetingScope(next)}
            />
          </div>

          <div className="card">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Meeting Date</th>
                    <th>Department</th>
                    <th>Mentor</th>
                    <th>Mentee</th>
                    <th>Attendance</th>
                    <th>Topics Discussed</th>
                    <th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {meetings.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        No Saturday meetings logged yet. As faculty conduct weekly Saturday sessions, records will stream here.
                      </td>
                    </tr>
                  ) : (
                    meetings.map((m) => (
                      <tr key={m._id || m.id}>
                        <td style={{ fontWeight: 600 }}>{m.meeting_date || m.date || 'Saturday'}</td>
                        <td>{m.dept_name || 'Engineering'}</td>
                        <td>{m.mentor_name || 'Faculty'}</td>
                        <td>{m.student_name || 'Mentee'}</td>
                        <td>
                          <span className={`badge ${m.attendance_status === 'PRESENT' ? 'badge-success' : 'badge-danger'}`}>
                            {m.attendance_status || 'PRESENT'}
                          </span>
                        </td>
                        <td>{m.topics_discussed || 'Academic Performance & Review'}</td>
                        <td>{m.remarks || 'Regular Saturday review session.'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Monthly Progress Tab */}
      {currentTab === 'monthly-progress' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Monthly Student Progress & Action Plans"
          />

          <div className="card" style={{ padding: '1.25rem', marginBottom: '1.25rem', backgroundColor: 'var(--color-slate-50)', border: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <Award size={24} color="#0B2545" />
              <div>
                <h4 style={{ margin: 0, color: 'var(--heading)', fontWeight: 700 }}>Continuous Academic Monitoring</h4>
                <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: 'var(--color-slate-500)' }}>
                  Evaluate monthly targets, arrears clearance commitments, and academic improvement plans across all batches.
                </p>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Register Number</th>
                    <th>Student Name</th>
                    <th>Department</th>
                    <th>Batch</th>
                    <th>Current Arrears</th>
                    <th>Assigned Mentor</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 700 }}>{s.register_number}</td>
                      <td>{s.full_name}</td>
                      <td>{s.department_code || '—'}</td>
                      <td>{s.batch_name}</td>
                      <td>
                        <span className={`badge ${s.total_arrears > 0 ? 'badge-danger' : 'badge-success'}`}>
                          {s.total_arrears || 0} Arrears
                        </span>
                      </td>
                      <td>{mentorLabel(s)}</td>
                      <td>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => setSelectedStudentId(s.id)}
                        >
                          <Award size={14} /> Open Student Progress
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Notifications Tab */}
      {currentTab === 'notifications' && (
        <div className="sys-notifications-page">
          <PageHeader
            eyebrow="Administration"
            title="System Notifications & Mentoring Alerts"
            actions={
              <button
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    setNotifTriggerLoading(true);
                    await api.notifications.triggerReminders('SATURDAY_TODAY');
                    toast.success('Automated Saturday mentoring reminders sent successfully.');
                    setTimeout(() => setNotifTriggerSuccess(null), 4000);
                  } catch (e: any) {
                    toast.error(e.message || 'Failed to dispatch reminders');
                  } finally {
                    setNotifTriggerLoading(false);
                  }
                }}
                disabled={notifTriggerLoading}
              >
                <Bell size={16} /> {notifTriggerLoading ? 'Sending...' : 'Dispatch Saturday Meeting Reminders'}
              </button>
            }
          />

          {notifTriggerSuccess && (
            <div style={{ backgroundColor: 'var(--tone-success-bg)', color: 'var(--tone-success-fg)', padding: '0.75rem 1rem', borderRadius: '8px', marginBottom: '1rem', border: '1px solid #6EE7B7' }}>
              ✓ {notifTriggerSuccess}
            </div>
          )}

          {/* Step 16: the shared Notification Centre replaces the old ad-hoc
              table. Same data, but filterable/paginated with read management
              and a server-computed summary — one inbox, not a second copy. */}
          {lazyTab(<NotificationCentre eyebrow="Administration" title="Notification Centre" />)}
        </div>
      )}

      {/* PDF Downloads Tab */}
      {currentTab === 'pdf-downloads' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Institutional PDF Dossier Downloads"
          />

          <div className="card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--heading)', marginBottom: '0.75rem' }}>
              Download Autonomous KSRCE 6-Page Student Mentoring Dossier
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)', marginBottom: '1.25rem' }}>
              Generate complete, official Anna University Autonomous compliant PDF records containing bio-data, feeder school history, 8-semester marks, arrears tracking, Saturday session logs, and 5-domain mentoring summaries.
            </p>

            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                className="form-control"
                style={{ flex: 1, minWidth: '260px' }}
                value={selectedPdfStudentId}
                onChange={(e) => setSelectedPdfStudentId(e.target.value)}
              >
                <option value="">-- Select a Student to Download PDF --</option>
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.register_number} - {s.full_name} ({s.department_code || '—'})
                  </option>
                ))}
              </select>

              <button
                className="btn btn-primary"
                disabled={!selectedPdfStudentId || pdfDownloading}
                onClick={async () => {
                  if (!selectedPdfStudentId) return;
                  setPdfDownloading(true);
                  try {
                    const st = students.find((s) => s.id === selectedPdfStudentId);
                    await api.pdf.downloadStudentPdf(
                      selectedPdfStudentId,
                      `KSRCE_Mentee_${st?.register_number || selectedPdfStudentId}_Dossier.pdf`
                    );
                    toast.success('Student Dossier PDF downloaded successfully.');
                  } catch (err: any) {
                    toast.error('PDF generation error: ' + err.message);
                  } finally {
                    setPdfDownloading(false);
                  }
                }}
              >
                <Download size={16} /> {pdfDownloading ? 'Generating PDF...' : 'Download Student Dossier PDF'}
              </button>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 className="card-title"><Download size={18} /> Quick Student PDF Roster</h3>
            </div>
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Register Number</th>
                    <th>Student Name</th>
                    <th>Department</th>
                    <th>Batch</th>
                    <th>Assigned Mentor</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 700 }}>{s.register_number}</td>
                      <td>{s.full_name}</td>
                      <td>{s.department_code || '—'}</td>
                      <td>{s.batch_name}</td>
                      <td>{mentorLabel(s)}</td>
                      <td>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            api.pdf
                              .downloadStudentPdf(s.id, `KSRCE_Mentee_${s.register_number}_Dossier.pdf`)
                              .catch((err) => toast.error(`Could not download the dossier: ${err?.message || 'Unknown error.'}`));
                          }}
                        >
                          <Download size={14} /> Download PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Identity Edit Requests Tab */}
      {currentTab === 'identity-requests' && (
        <div>
          <PageHeader
            eyebrow="Administration"
            title="Student Identity Correction Requests"
            subtitle={<>Review and approve student correction requests for official institutional records (Full Name, Register Number, Department, Batch).</>}
            actions={
              <button
                className="btn btn-secondary btn-sm"
                onClick={fetchEditRequests}
                disabled={loadingEditRequests}
                style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <History size={14} /> {loadingEditRequests ? 'Refreshing...' : 'Refresh Requests'}
              </button>
            }
          />

          {/* Filter Pills */}
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
            {[
              { id: 'ALL', label: 'All Requests', count: identityEditRequests.length },
              { id: 'PENDING', label: 'Pending Review', count: identityEditRequests.filter(r => r.status === 'PENDING').length },
              { id: 'APPROVED', label: 'Approved', count: identityEditRequests.filter(r => r.status === 'APPROVED').length },
              { id: 'REJECTED', label: 'Rejected', count: identityEditRequests.filter(r => r.status === 'REJECTED').length },
            ].map(f => (
              <button
                key={f.id}
                onClick={() => setIdentityRequestFilter(f.id as any)}
                className={`btn btn-sm ${identityRequestFilter === f.id ? 'btn-primary' : 'btn-secondary'}`}
                style={{ borderRadius: '20px', padding: '0.35rem 0.85rem', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <span>{f.label}</span>
                <span
                  style={{
                    backgroundColor: identityRequestFilter === f.id ? 'rgba(255,255,255,0.25)' : '#E2E8F0',
                    color: identityRequestFilter === f.id ? '#fff' : '#475569',
                    borderRadius: '10px',
                    padding: '1px 6px',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                  }}
                >
                  {f.count}
                </span>
              </button>
            ))}
          </div>

          <div className="card">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date Submitted</th>
                    <th>Student Name & Reg No</th>
                    <th>Requested Changes</th>
                    <th>Reason / Justification</th>
                    <th>Status</th>
                    <th>Review Decision</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {identityEditRequests
                    .filter(r => identityRequestFilter === 'ALL' || r.status === identityRequestFilter)
                    .length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                          <CheckCircle2 size={32} color="#94A3B8" />
                          <div style={{ fontWeight: 600, color: 'var(--color-slate-600)' }}>No identity correction requests found.</div>
                          <div style={{ fontSize: '0.8rem' }}>
                            {identityRequestFilter === 'PENDING'
                              ? 'There are no pending student edit requests awaiting review.'
                              : 'No requests match the selected filter.'}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    identityEditRequests
                      .filter(r => identityRequestFilter === 'ALL' || r.status === identityRequestFilter)
                      .map((req) => {
                        const rf = req.requestedFields || {};
                        const cv = req.currentValues || {};
                        return (
                          <tr key={req._id || req.id}>
                            <td style={{ fontSize: '0.8rem', color: 'var(--color-slate-500)', whiteSpace: 'nowrap' }}>
                              {req.createdAt ? new Date(req.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A'}
                            </td>
                            <td>
                              <div style={{ fontWeight: 700, color: 'var(--heading)' }}>{req.studentName}</div>
                              <div style={{ fontSize: '0.78rem', color: 'var(--color-slate-500)' }}>{req.registerNumber}</div>
                            </td>
                            <td>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.8rem' }}>
                                {rf.fullName && (
                                  <div>
                                    <span style={{ color: 'var(--color-slate-500)' }}>Name:</span>{' '}
                                    <span style={{ textDecoration: 'line-through', color: 'var(--text-tertiary)' }}>{cv.fullName || '—'}</span>{' '}
                                    <strong style={{ color: 'var(--heading)' }}>➔ {rf.fullName}</strong>
                                  </div>
                                )}
                                {rf.registerNumber && (
                                  <div>
                                    <span style={{ color: 'var(--color-slate-500)' }}>Reg No:</span>{' '}
                                    <span style={{ textDecoration: 'line-through', color: 'var(--text-tertiary)' }}>{cv.registerNumber || '—'}</span>{' '}
                                    <strong style={{ color: 'var(--heading)' }}>➔ {rf.registerNumber}</strong>
                                  </div>
                                )}
                                {rf.departmentName && (
                                  <div>
                                    <span style={{ color: 'var(--color-slate-500)' }}>Dept:</span>{' '}
                                    <span style={{ textDecoration: 'line-through', color: 'var(--text-tertiary)' }}>{cv.departmentName || '—'}</span>{' '}
                                    <strong style={{ color: 'var(--heading)' }}>➔ {rf.departmentName}</strong>
                                  </div>
                                )}
                                {rf.batchName && (
                                  <div>
                                    <span style={{ color: 'var(--color-slate-500)' }}>Batch:</span>{' '}
                                    <span style={{ textDecoration: 'line-through', color: 'var(--text-tertiary)' }}>{cv.batchName || '—'}</span>{' '}
                                    <strong style={{ color: 'var(--heading)' }}>➔ {rf.batchName}</strong>
                                  </div>
                                )}
                              </div>
                            </td>
                            <td style={{ maxWidth: '240px' }}>
                              <div style={{ fontSize: '0.82rem', color: 'var(--color-slate-700)', fontStyle: 'italic', background: 'var(--color-slate-50)', padding: '6px 8px', borderRadius: '4px' }}>
                                "{req.reason || 'No justification provided'}"
                              </div>
                            </td>
                            <td>
                              {req.status === 'PENDING' && (
                                <span className="badge badge-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <Clock size={12} /> Pending Review
                                </span>
                              )}
                              {req.status === 'APPROVED' && (
                                <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <CheckCircle2 size={12} /> Approved
                                </span>
                              )}
                              {req.status === 'REJECTED' && (
                                <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <X size={12} /> Rejected
                                </span>
                              )}
                            </td>
                            <td style={{ fontSize: '0.78rem', color: 'var(--color-slate-500)' }}>
                              {req.status !== 'PENDING' ? (
                                <div>
                                  <div>By: <strong>{req.reviewerName || 'Administrator'}</strong></div>
                                  {req.reviewedAt && (
                                    <div>On: {new Date(req.reviewedAt).toLocaleDateString('en-IN')}</div>
                                  )}
                                  {req.adminComments && (
                                    <div style={{ color: 'var(--color-slate-600)', fontStyle: 'italic', marginTop: '2px' }}>
                                      Note: "{req.adminComments}"
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span style={{ color: 'var(--text-tertiary)' }}>Awaiting decision</span>
                              )}
                            </td>
                            <td>
                              {req.status === 'PENDING' ? (
                                <button
                                  className="btn btn-primary btn-sm"
                                  onClick={() => {
                                    setSelectedEditRequest(req);
                                    setReviewAction('APPROVED');
                                    setReviewNotes('');
                                  }}
                                  style={{ whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '4px' }}
                                >
                                  <FileCheck size={14} /> Review Request
                                </button>
                              ) : (
                                <button
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    setSelectedEditRequest(req);
                                    setReviewAction(req.status === 'APPROVED' ? 'APPROVED' : 'REJECTED');
                                    setReviewNotes(req.adminComments || '');
                                  }}
                                  style={{ whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: '4px' }}
                                >
                                  <Eye size={14} /> View Details
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Add Student (Admin creates basic login account identity only) */}
      <Modal
        isOpen={showAddStudentModal}
        onClose={() => setShowAddStudentModal(false)}
        title="Create Student Login Account"
      >
        <div style={{ backgroundColor: 'var(--surface-tint)', border: '1px solid var(--tone-info-border)', padding: '0.85rem', borderRadius: '6px', marginBottom: '1.25rem', fontSize: '0.85rem', color: 'var(--tone-info-fg)' }}>
          <strong>Admin Account Creation:</strong> Admin creates ONLY the student's login account and basic identity. The student will personally complete their personal, family, and academic details after logging in.
        </div>

        <form onSubmit={handleAddStudent}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Student Name *</label>
              <input
                type="text"
                className="form-control"
                value={newStudentForm.fullName}
                onChange={(e) => setNewStudentForm({ ...newStudentForm, fullName: e.target.value })}
                placeholder="e.g. K. Priya"
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Register Number *</label>
              <input
                type="text"
                className="form-control"
                value={newStudentForm.registerNumber}
                onChange={(e) => {
                  const reg = e.target.value;
                  setNewStudentForm({
                    ...newStudentForm,
                    registerNumber: reg,
                    username: newStudentForm.username === '' || newStudentForm.username === newStudentForm.registerNumber ? reg : newStudentForm.username,
                  });
                }}
                placeholder="e.g. 731523104088"
                required
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Department *</label>
              <select
                className="form-control"
                value={newStudentForm.departmentId}
                onChange={(e) => setNewStudentForm({ ...newStudentForm, departmentId: e.target.value })}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Academic Batch *</label>
              <select
                className="form-control"
                value={newStudentForm.batchId}
                onChange={(e) => setNewStudentForm({ ...newStudentForm, batchId: e.target.value })}
              >
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Username / Login ID</label>
              <input
                type="text"
                className="form-control"
                value={newStudentForm.username}
                onChange={(e) => setNewStudentForm({ ...newStudentForm, username: e.target.value })}
                placeholder="Defaults to Register Number"
              />
              <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>Leave blank to auto-use Register Number</span>
            </div>
            <div className="form-group">
              <label className="form-label">Temporary Password *</label>
              <input
                type="text"
                className="form-control"
                value={newStudentForm.temporaryPassword}
                onChange={(e) => setNewStudentForm({ ...newStudentForm, temporaryPassword: e.target.value })}
                placeholder="Leave blank to auto-generate"
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Account Status</label>
            <select
              className="form-control"
              value={newStudentForm.isActive}
              onChange={(e) => setNewStudentForm({ ...newStudentForm, isActive: parseInt(e.target.value, 10) })}
            >
              <option value={1}>Active</option>
              <option value={0}>Inactive</option>
            </select>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setShowAddStudentModal(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Create Student Login
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Student Login Credentials Dialog */}
      <Modal
        isOpen={showCredentialsModal}
        onClose={() => setShowCredentialsModal(false)}
        title="Student Login Account Created"
      >
        {createdStudentCredentials && (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', backgroundColor: 'var(--tone-success-bg)', border: '1px solid var(--tone-success-border)', padding: '1rem', borderRadius: '8px', color: 'var(--tone-success-fg)', marginBottom: '1.25rem' }}>
              <CheckCircle2 size={24} color="#059669" />
              <div>
                <strong style={{ fontSize: '0.95rem' }}>Account created successfully!</strong>
                <div style={{ fontSize: '0.8rem', color: 'var(--tone-success-fg)' }}>
                  Hand over these login credentials to the student. They will complete their profile upon first login.
                </div>
              </div>
            </div>

            <div style={{ backgroundColor: 'var(--color-slate-50)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '1.25rem', marginBottom: '1.25rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', fontSize: '0.875rem' }}>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block', fontSize: '0.75rem' }}>Student Name</span>
                  <strong style={{ color: 'var(--heading)' }}>{createdStudentCredentials.fullName}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block', fontSize: '0.75rem' }}>Register Number</span>
                  <strong style={{ color: 'var(--heading)' }}>{createdStudentCredentials.registerNumber}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block', fontSize: '0.75rem' }}>Permanent Student ID</span>
                  <code style={{ color: 'var(--color-slate-800)', backgroundColor: 'var(--surface-sunken)', padding: '2px 6px', borderRadius: '4px' }}>{createdStudentCredentials.studentId}</code>
                </div>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block', fontSize: '0.75rem' }}>Department & Batch</span>
                  <strong style={{ color: 'var(--heading)' }}>{createdStudentCredentials.department} • {createdStudentCredentials.batch}</strong>
                </div>
                <div style={{ gridColumn: 'span 2', height: '1px', backgroundColor: 'var(--color-slate-200)', margin: '4px 0' }} />
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block', fontSize: '0.75rem' }}>Login Username</span>
                  <strong style={{ color: 'var(--tone-info-fg)', fontSize: '1rem' }}>{createdStudentCredentials.username}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block', fontSize: '0.75rem' }}>Temporary Password</span>
                  <strong style={{ color: 'var(--tone-danger-fg)', fontSize: '1rem' }}>{createdStudentCredentials.temporaryPassword}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block', fontSize: '0.75rem' }}>Account Status</span>
                  <span className="badge badge-success">{createdStudentCredentials.isActive}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block', fontSize: '0.75rem' }}>Profile Status</span>
                  <span className="badge badge-warning">Pending First Login</span>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const text = `KSRCE Digital Mentor–Mentee Management System\nStudent Login Credentials\n==========================================\nName: ${createdStudentCredentials.fullName}\nRegister Number: ${createdStudentCredentials.registerNumber}\nStudent ID: ${createdStudentCredentials.studentId}\nDepartment: ${createdStudentCredentials.department}\nBatch: ${createdStudentCredentials.batch}\nUsername / Login ID: ${createdStudentCredentials.username}\nTemporary Password: ${createdStudentCredentials.temporaryPassword}\nStatus: ${createdStudentCredentials.isActive}\nPortal: ${window.location.origin}\n==========================================\nUpon your first login, you will complete your student profile.`;
                  navigator.clipboard.writeText(text);
                  setCopiedCredentials(true);
                  setTimeout(() => setCopiedCredentials(false), 2500);
                }}
              >
                {copiedCredentials ? <Check size={16} /> : <Copy size={16} />}
                {copiedCredentials ? 'Copied to Clipboard!' : 'Copy Credentials'}
              </button>

              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowCredentialsModal(false)}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: Reset Student Password */}
      <Modal
        isOpen={showResetPasswordModal}
        onClose={() => setShowResetPasswordModal(false)}
        title="Reset Student Password"
      >
        {resetPasswordModalData && (
          <form onSubmit={handleResetPassword}>
            <div style={{ marginBottom: '1rem', fontSize: '0.875rem' }}>
              Resetting password for: <strong>{resetPasswordModalData.studentName}</strong> (Reg No: <strong>{resetPasswordModalData.registerNumber}</strong>)
            </div>

            <div className="form-group">
              <label className="form-label">New Temporary Password *</label>
              <input
                type="text"
                className="form-control"
                value={tempNewPassword}
                onChange={(e) => setTempNewPassword(e.target.value)}
                placeholder="Leave blank to auto-generate"
              />
              <span style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)' }}>Provide this new temporary password to the student.</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowResetPasswordModal(false)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Update Password
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: Edit Student */}
      <Modal
        isOpen={!!editStudentTarget}
        onClose={() => setEditStudentTarget(null)}
        title={`Edit Student — ${editStudentTarget?.full_name || ''}`}
      >
        {editStudentTarget && (
          <form onSubmit={handleSaveStudent}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '1rem' }}>

              {/* Identity Fields */}
              <div className="form-group">
                <label className="form-label">Full Name *</label>
                <input
                  type="text"
                  className="form-control"
                  value={editStudentForm.fullName}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, fullName: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">Register Number *</label>
                <input
                  type="text"
                  className="form-control"
                  value={editStudentForm.registerNumber}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, registerNumber: e.target.value })}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">Department *</label>
                <select
                  className="form-control"
                  value={editStudentForm.departmentId}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, departmentId: e.target.value })}
                  required
                >
                  <option value="">-- Select Department --</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Batch *</label>
                <select
                  className="form-control"
                  value={editStudentForm.batchId}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, batchId: e.target.value })}
                  required
                >
                  <option value="">-- Select Batch --</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              {/* Contact Details */}
              <div className="form-group">
                <label className="form-label">Mobile Number</label>
                <input
                  type="tel"
                  className="form-control"
                  value={editStudentForm.mobileNumber}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, mobileNumber: e.target.value })}
                  placeholder="9876543210"
                />
              </div>
              <div className="form-group">
                <label className="form-label">Email</label>
                <input
                  type="email"
                  className="form-control"
                  value={editStudentForm.email}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, email: e.target.value })}
                  placeholder="student@ksrce.ac.in"
                />
              </div>

              {/* Personal Details */}
              <div className="form-group">
                <label className="form-label">Date of Birth</label>
                <input
                  type="date"
                  className="form-control"
                  value={editStudentForm.dob}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, dob: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Blood Group</label>
                <select
                  className="form-control"
                  value={editStudentForm.bloodGroup}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, bloodGroup: e.target.value })}
                >
                  {renderBloodGroupOptions(editStudentForm.bloodGroup, true, '-- Select --')}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Residential Type</label>
                <select
                  className="form-control"
                  value={editStudentForm.residentialType}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, residentialType: e.target.value })}
                >
                  <option value="DAY_SCHOLAR">Day Scholar</option>
                  <option value="HOSTELLER">Hosteller</option>
                </select>
              </div>
              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Address</label>
                <textarea
                  className="form-control"
                  value={editStudentForm.address}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, address: e.target.value })}
                  rows={2}
                  placeholder="Door No, Street, City, District - Pincode"
                />
              </div>

              {/* Parent Details */}
              <div className="form-group">
                <label className="form-label">Father's Name</label>
                <input
                  type="text"
                  className="form-control"
                  value={editStudentForm.fatherName}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, fatherName: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Father's Contact</label>
                <input
                  type="tel"
                  className="form-control"
                  value={editStudentForm.fatherContact}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, fatherContact: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Mother's Name</label>
                <input
                  type="text"
                  className="form-control"
                  value={editStudentForm.motherName}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, motherName: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Mother's Contact</label>
                <input
                  type="tel"
                  className="form-control"
                  value={editStudentForm.motherContact}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, motherContact: e.target.value })}
                />
              </div>

              {/* Account Settings */}
              <div className="form-group">
                <label className="form-label">Account Status</label>
                <select
                  className="form-control"
                  value={editStudentForm.isActive}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, isActive: Number(e.target.value) })}
                >
                  <option value={1}>Active</option>
                  <option value={0}>Inactive</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">New Password <span style={{ color: 'var(--text-tertiary)', fontSize: '0.75rem' }}>(leave blank to keep current)</span></label>
                <input
                  type="text"
                  className="form-control"
                  value={editStudentForm.newPassword}
                  onChange={(e) => setEditStudentForm({ ...editStudentForm, newPassword: e.target.value })}
                  placeholder="Optional — e.g. NewPass@456"
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem', borderTop: '1px solid #E2E8F0', paddingTop: '1rem' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setEditStudentTarget(null)} disabled={savingStudent}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={savingStudent}>
                {savingStudent ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* MODAL: Add Faculty */}
      <Modal
        isOpen={showAddFacultyModal}
        onClose={() => setShowAddFacultyModal(false)}
        title="Add New Faculty Member"
      >
        <form onSubmit={handleAddFaculty}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Username</label>
              <input
                type="text"
                className="form-control"
                value={newFacultyForm.username}
                onChange={(e) => setNewFacultyForm({ ...newFacultyForm, username: e.target.value })}
                placeholder="e.g. faculty_c"
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Faculty Full Name</label>
              <input
                type="text"
                className="form-control"
                value={newFacultyForm.fullName}
                onChange={(e) => setNewFacultyForm({ ...newFacultyForm, fullName: e.target.value })}
                placeholder="Dr. S. Karthi"
                required
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Employee ID</label>
              <input
                type="text"
                className="form-control"
                value={newFacultyForm.employeeId}
                onChange={(e) => setNewFacultyForm({ ...newFacultyForm, employeeId: e.target.value })}
                placeholder="KSRCE-FAC-0201"
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Department</label>
              <select
                className="form-control"
                value={newFacultyForm.departmentId}
                onChange={(e) => setNewFacultyForm({ ...newFacultyForm, departmentId: e.target.value })}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div className="form-group">
              <label className="form-label">Designation</label>
              <input
                type="text"
                className="form-control"
                value={newFacultyForm.designation}
                onChange={(e) => setNewFacultyForm({ ...newFacultyForm, designation: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Cabin Location</label>
              <input
                type="text"
                className="form-control"
                value={newFacultyForm.cabinLocation}
                onChange={(e) => setNewFacultyForm({ ...newFacultyForm, cabinLocation: e.target.value })}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Email</label>
            <input
              type="email"
              className="form-control"
              value={newFacultyForm.email}
              onChange={(e) => setNewFacultyForm({ ...newFacultyForm, email: e.target.value })}
              placeholder="faculty@ksrce.ac.in"
              required
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setShowAddFacultyModal(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Register Faculty
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Reassign Mentor (Quick Launch) */}
      <Modal
        isOpen={showReassignModal}
        onClose={() => setShowReassignModal(false)}
        title="Quick Mentor Reassignment"
      >
        <form onSubmit={handleReassignMentor}>
          <div className="form-group">
            <label className="form-label">Select Student / Mentee</label>
            <select
              className="form-control"
              value={reassignForm.studentId}
              onChange={(e) => setReassignForm({ ...reassignForm, studentId: e.target.value })}
              required
            >
              <option value="">-- Choose Student --</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.register_number}) — Current: {s.current_mentor_name || 'None'}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">Assign New Mentor</label>
            <select
              className="form-control"
              value={reassignForm.newMentorId}
              onChange={(e) => setReassignForm({ ...reassignForm, newMentorId: e.target.value })}
              required
            >
              <option value="">-- Choose New Faculty Mentor --</option>
              {faculty
                .filter((f) => f.is_active)
                .map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.full_name} ({f.designation}, {f.cabin_location})
                  </option>
                ))}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">Institutional Reason for Change (Required)</label>
            <input
              type="text"
              className="form-control"
              value={reassignForm.reasonForChange}
              onChange={(e) => setReassignForm({ ...reassignForm, reasonForChange: e.target.value })}
              required
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setShowReassignModal(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-gold">
              Submit Reassignment
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Reassign Faculty Department (ADMIN only, two-step confirm) */}
      <Modal
        isOpen={reassignDeptTarget !== null}
        onClose={() => {
          if (savingReassignDept) return;
          setReassignDeptTarget(null);
          setReassignDeptNewId('');
          setReassignDeptStep('select');
        }}
        title={reassignDeptStep === 'confirm' ? 'Reassign Faculty?' : 'Reassign Department'}
      >
        {reassignDeptTarget && (
          <div>
            {reassignDeptStep === 'select' ? (
              <>
                <p style={{ margin: 0, color: 'var(--color-slate-500)', fontSize: '0.9rem' }}>
                  Move <strong>{reassignDeptTarget.full_name}</strong> to a new academic department.
                </p>

                <div className="form-group" style={{ marginTop: '1rem' }}>
                  <label className="form-label">Current Department</label>
                  <input
                    type="text"
                    className="form-control"
                    value={`${reassignDeptTarget.department_name || 'Unassigned'}${reassignDeptTarget.department_code ? ` (${reassignDeptTarget.department_code})` : ''}`}
                    readOnly
                    style={{ backgroundColor: 'var(--color-slate-100)', fontWeight: 700, color: 'var(--color-slate-700)' }}
                  />
                </div>

                <div className="form-group" style={{ marginTop: '0.85rem' }}>
                  <label className="form-label">New Department</label>
                  <select
                    className="form-control"
                    value={reassignDeptNewId}
                    onChange={(e) => setReassignDeptNewId(e.target.value)}
                  >
                    <option value="">-- Select the new department --</option>
                    {departments
                      .filter((d) => d.id !== reassignDeptTarget.department_id)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({d.code})
                        </option>
                      ))}
                  </select>
                  <div style={{ fontSize: '0.72rem', color: 'var(--color-slate-500)', marginTop: '0.3rem' }}>
                    The same department cannot be selected.
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    gap: '0.6rem',
                    alignItems: 'flex-start',
                    background: 'var(--surface-tint)',
                    border: '1px solid var(--tone-info-border)',
                    borderRadius: '8px',
                    padding: '0.85rem 1rem',
                    marginTop: '0.85rem',
                    fontSize: '0.88rem',
                    color: 'var(--tone-info-fg)',
                    lineHeight: 1.5,
                  }}
                >
                  <BookOpen size={17} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    <strong>Existing mentees are NOT moved automatically.</strong> This changes the
                    faculty's department scope only. The {reassignDeptTarget.mentee_count || 0} current
                    mentee assignment{reassignDeptTarget.mentee_count === 1 ? '' : 's'} stay until you
                    reassign them manually through the Mentor Reassignment desk.
                  </div>
                </div>

                <div className="modal-footer" style={{ padding: 0, marginTop: '1.25rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setReassignDeptTarget(null);
                      setReassignDeptNewId('');
                      setReassignDeptStep('select');
                    }}
                    disabled={savingReassignDept}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-gold"
                    disabled={savingReassignDept || !reassignDeptNewId || reassignDeptNewId === reassignDeptTarget.department_id}
                    onClick={() => setReassignDeptStep('confirm')}
                  >
                    Reassign Department
                  </button>
                </div>
              </>
            ) : (
              <>
                <p style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--tone-warning-fg)' }}>
                  Reassign Faculty?
                </p>
                <p style={{ margin: '0.6rem 0 0', color: 'var(--color-slate-600)', lineHeight: 1.6 }}>
                  <strong>{reassignDeptTarget.full_name}</strong> will be moved from{' '}
                  <strong>{reassignDeptTarget.department_name || 'the old department'}</strong> to{' '}
                  <strong>
                    {departments.find((d) => d.id === reassignDeptNewId)?.name ||
                      'the new department'}
                  </strong>
                  .
                </p>

                <div
                  style={{
                    display: 'flex',
                    gap: '0.6rem',
                    alignItems: 'flex-start',
                    background: 'var(--tone-warning-bg)',
                    border: '1px solid var(--tone-warning-border)',
                    borderRadius: '8px',
                    padding: '0.85rem 1rem',
                    marginTop: '0.85rem',
                    fontSize: '0.9rem',
                    color: 'var(--tone-warning-fg)',
                    lineHeight: 1.5,
                  }}
                >
                  <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
                  <div>
                    The faculty's future department-scoped access will follow the new department.
                    Existing mentee assignments and all historical records remain unchanged — you
                    must reassign mentees manually afterwards if they should move too.
                  </div>
                </div>

                <div className="modal-footer" style={{ padding: 0, marginTop: '1rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setReassignDeptStep('select')}
                    disabled={savingReassignDept}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-gold"
                    disabled={savingReassignDept}
                    onClick={handleConfirmReassignDept}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                  >
                    <ArrowRightLeft size={15} />
                    {savingReassignDept ? 'Reassigning…' : 'Confirm Reassignment'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* MODAL: Add Department */}
      <Modal
        isOpen={showAddDeptModal}
        onClose={() => setShowAddDeptModal(false)}
        title="Add Academic Department"
      >
        <form onSubmit={handleCreateDepartment}>
          <div className="form-group">
            <label className="form-label">Department Code (e.g. AI-DS, EEE, CIVIL)</label>
            <input
              type="text"
              className="form-control"
              value={newDeptForm.code}
              onChange={(e) => setNewDeptForm({ ...newDeptForm, code: e.target.value.toUpperCase() })}
              placeholder="e.g. AI-DS"
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Department Name</label>
            <input
              type="text"
              className="form-control"
              value={newDeptForm.name}
              onChange={(e) => setNewDeptForm({ ...newDeptForm, name: e.target.value })}
              placeholder="e.g. Artificial Intelligence and Data Science"
              required
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
            <button type="button" className="btn btn-secondary" onClick={() => setShowAddDeptModal(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Create Department
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL: Bulk Delete Confirmation (students OR faculty/mentors) */}
      <BulkDeleteModal
        isOpen={bulkDeleteScope !== null}
        entityLabel={bulkDeleteScope === 'faculty' ? 'faculty member' : 'student'}
        items={bulkDeleteItems}
        busy={bulkBusy === 'delete'}
        onClose={closeBulkDelete}
        onConfirm={handleConfirmBulkDelete}
      />

      {/* MODAL: Delete Student Confirmation */}
      <Modal
        isOpen={!!deleteStudentTarget}
        onClose={() => !deletingStudent && setDeleteStudentTarget(null)}
        title="Permanently Delete Student Record"
        maxWidth="520px"
      >
        {deleteStudentTarget && (
          <div>
            <div
              style={{
                backgroundColor: 'var(--tone-danger-bg)',
                border: '1px solid var(--tone-danger-border)',
                padding: '1rem',
                borderRadius: '8px',
                marginBottom: '1.25rem',
                display: 'flex',
                gap: '12px',
                alignItems: 'flex-start',
              }}
            >
              <AlertCircle size={24} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong style={{ color: 'var(--tone-danger-fg)', fontSize: '0.95rem' }}>Irreversible Administrative Action</strong>
                <p style={{ color: 'var(--tone-danger-fg)', fontSize: '0.85rem', margin: '4px 0 0' }}>
                  Are you sure you want to permanently delete this student record? This will delete the student profile, academic semester ledger, mentoring history, meeting records, and portal login account.
                </p>
              </div>
            </div>

            <div style={{ backgroundColor: 'var(--color-slate-50)', padding: '1rem', borderRadius: '8px', marginBottom: '1.5rem', border: '1px solid var(--border-color)', fontSize: '0.875rem' }}>
              <div style={{ marginBottom: '6px' }}>
                <span style={{ color: 'var(--color-slate-500)' }}>Student Name: </span>
                <strong style={{ color: 'var(--heading)' }}>{deleteStudentTarget.full_name}</strong>
              </div>
              <div style={{ marginBottom: '6px' }}>
                <span style={{ color: 'var(--color-slate-500)' }}>Register Number: </span>
                <strong>{deleteStudentTarget.register_number}</strong>
              </div>
              <div style={{ marginBottom: '6px' }}>
                <span style={{ color: 'var(--color-slate-500)' }}>Department & Batch: </span>
                <span>{deleteStudentTarget.department_code} • {deleteStudentTarget.batch_name}</span>
              </div>
              <div>
                <span style={{ color: 'var(--color-slate-500)' }}>Permanent Student ID: </span>
                <code>{deleteStudentTarget.id}</code>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeleteStudentTarget(null)}
                disabled={deletingStudent}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleConfirmDeleteStudent}
                disabled={deletingStudent}
                style={{ backgroundColor: '#DC2626', borderColor: '#DC2626', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <Trash2 size={16} />
                {deletingStudent ? 'Deleting Student...' : 'Permanently Delete Student'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: Delete Faculty Confirmation */}
      <Modal
        isOpen={!!deleteFacultyTarget}
        onClose={() => !deletingFaculty && setDeleteFacultyTarget(null)}
        title="Permanently Delete Faculty Profile"
        maxWidth="520px"
      >
        {deleteFacultyTarget && (
          <div>
            <div
              style={{
                backgroundColor: 'var(--tone-danger-bg)',
                border: '1px solid var(--tone-danger-border)',
                padding: '1rem',
                borderRadius: '8px',
                marginBottom: '1.25rem',
                display: 'flex',
                gap: '12px',
                alignItems: 'flex-start',
              }}
            >
              <AlertCircle size={24} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                <strong style={{ color: 'var(--tone-danger-fg)', fontSize: '0.95rem' }}>Irreversible Administrative Action</strong>
                <p style={{ color: 'var(--tone-danger-fg)', fontSize: '0.85rem', margin: '4px 0 0' }}>
                  Are you sure you want to permanently delete this faculty profile? Their login account will be deleted and any currently assigned mentees will be safely released to 'Unassigned' status for reallocation.
                </p>
              </div>
            </div>

            <div style={{ backgroundColor: 'var(--color-slate-50)', padding: '1rem', borderRadius: '8px', marginBottom: '1.5rem', border: '1px solid var(--border-color)', fontSize: '0.875rem' }}>
              <div style={{ marginBottom: '6px' }}>
                <span style={{ color: 'var(--color-slate-500)' }}>Faculty Name: </span>
                <strong style={{ color: 'var(--heading)' }}>{deleteFacultyTarget.full_name}</strong>
              </div>
              <div style={{ marginBottom: '6px' }}>
                <span style={{ color: 'var(--color-slate-500)' }}>Employee ID: </span>
                <strong>{deleteFacultyTarget.employee_id}</strong>
              </div>
              <div style={{ marginBottom: '6px' }}>
                <span style={{ color: 'var(--color-slate-500)' }}>Designation: </span>
                <span>{deleteFacultyTarget.designation}</span>
              </div>
              <div>
                <span style={{ color: 'var(--color-slate-500)' }}>Active Mentees: </span>
                <span className="badge badge-warning">{deleteFacultyTarget.mentee_count || 0} Mentees</span>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeleteFacultyTarget(null)}
                disabled={deletingFaculty}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleConfirmDeleteFaculty}
                disabled={deletingFaculty}
                style={{ backgroundColor: '#DC2626', borderColor: '#DC2626', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <Trash2 size={16} />
                {deletingFaculty ? 'Deleting Faculty...' : 'Permanently Delete Faculty'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: Review Identity Edit Request */}
      <Modal
        isOpen={!!selectedEditRequest}
        onClose={() => setSelectedEditRequest(null)}
        title={selectedEditRequest?.status === 'PENDING' ? 'Review Student Identity Correction' : 'Student Identity Request Details'}
      >
        {selectedEditRequest && (
          <div>
            <div style={{ backgroundColor: 'var(--color-slate-50)', border: '1px solid var(--border-color)', padding: '1rem', borderRadius: '8px', marginBottom: '1.25rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', fontSize: '0.85rem' }}>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block' }}>Student Name</span>
                  <strong style={{ color: 'var(--heading)', fontSize: '0.95rem' }}>{selectedEditRequest.studentName}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block' }}>Register Number</span>
                  <strong style={{ color: 'var(--heading)', fontSize: '0.95rem' }}>{selectedEditRequest.registerNumber}</strong>
                </div>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block' }}>Requested On</span>
                  <span>{new Date(selectedEditRequest.createdAt).toLocaleString('en-IN')}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--color-slate-500)', display: 'block' }}>Request Status</span>
                  <span className={`badge ${selectedEditRequest.status === 'APPROVED' ? 'badge-success' : selectedEditRequest.status === 'REJECTED' ? 'badge-danger' : 'badge-warning'}`}>
                    {selectedEditRequest.status}
                  </span>
                </div>
              </div>
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-slate-700)', display: 'block', marginBottom: '0.5rem' }}>
                Requested Modifications:
              </label>
              <div className="table-responsive" style={{ border: '1px solid var(--border-color)', borderRadius: '8px' }}>
                <table className="table" style={{ margin: 0, fontSize: '0.85rem' }}>
                  <thead>
                    <tr style={{ background: 'var(--surface-sunken)' }}>
                      <th>Field</th>
                      <th>Current Value</th>
                      <th>Requested Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedEditRequest.requestedFields?.fullName && (
                      <tr>
                        <td style={{ fontWeight: 600 }}>Full Name</td>
                        <td style={{ color: 'var(--color-slate-500)' }}>{selectedEditRequest.currentValues?.fullName || '—'}</td>
                        <td><strong style={{ color: 'var(--tone-success-fg)' }}>{selectedEditRequest.requestedFields.fullName}</strong></td>
                      </tr>
                    )}
                    {selectedEditRequest.requestedFields?.registerNumber && (
                      <tr>
                        <td style={{ fontWeight: 600 }}>Register Number</td>
                        <td style={{ color: 'var(--color-slate-500)' }}>{selectedEditRequest.currentValues?.registerNumber || '—'}</td>
                        <td><strong style={{ color: 'var(--tone-success-fg)' }}>{selectedEditRequest.requestedFields.registerNumber}</strong></td>
                      </tr>
                    )}
                    {selectedEditRequest.requestedFields?.departmentName && (
                      <tr>
                        <td style={{ fontWeight: 600 }}>Department</td>
                        <td style={{ color: 'var(--color-slate-500)' }}>{selectedEditRequest.currentValues?.departmentName || '—'}</td>
                        <td><strong style={{ color: 'var(--tone-success-fg)' }}>{selectedEditRequest.requestedFields.departmentName}</strong></td>
                      </tr>
                    )}
                    {selectedEditRequest.requestedFields?.batchName && (
                      <tr>
                        <td style={{ fontWeight: 600 }}>Academic Batch</td>
                        <td style={{ color: 'var(--color-slate-500)' }}>{selectedEditRequest.currentValues?.batchName || '—'}</td>
                        <td><strong style={{ color: 'var(--tone-success-fg)' }}>{selectedEditRequest.requestedFields.batchName}</strong></td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-slate-700)', display: 'block', marginBottom: '0.35rem' }}>
                Student's Reason / Justification:
              </label>
              <div style={{ background: 'var(--color-slate-50)', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '0.85rem', color: 'var(--color-slate-800)' }}>
                {selectedEditRequest.reason || 'No written explanation provided.'}
              </div>
            </div>

            {selectedEditRequest.status === 'PENDING' ? (
              <form onSubmit={handleReviewEditRequest}>
                <div style={{ marginBottom: '1.25rem' }}>
                  <label style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--color-slate-700)', display: 'block', marginBottom: '0.5rem' }}>
                    Administrative Action *
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(180px, 100%), 1fr))', gap: '0.75rem' }}>
                    <button
                      type="button"
                      className={`btn ${reviewAction === 'APPROVED' ? 'btn-success' : 'btn-secondary'}`}
                      style={{
                        padding: '0.75rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                      onClick={() => setReviewAction('APPROVED')}
                    >
                      <CheckCircle2 size={16} /> Approve & Apply Changes
                    </button>
                    <button
                      type="button"
                      className={`btn ${reviewAction === 'REJECTED' ? 'btn-danger' : 'btn-secondary'}`}
                      style={{
                        padding: '0.75rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                      onClick={() => setReviewAction('REJECTED')}
                    >
                      <X size={16} /> Reject Correction
                    </button>
                  </div>
                </div>

                <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                  <label className="form-label">
                    Administrator Review Notes / Resolution Remark {reviewAction === 'REJECTED' && <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>}
                  </label>
                  <textarea
                    className="form-control"
                    rows={3}
                    placeholder={
                      reviewAction === 'APPROVED'
                        ? 'e.g., Verified with original admission record and official Anna University register.'
                        : 'e.g., Register number does not match admission certificate.'
                    }
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    required={reviewAction === 'REJECTED'}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setSelectedEditRequest(null)}
                    disabled={submittingReview}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={`btn ${reviewAction === 'APPROVED' ? 'btn-success' : 'btn-danger'}`}
                    disabled={submittingReview}
                  >
                    {submittingReview
                      ? 'Submitting Decision...'
                      : reviewAction === 'APPROVED'
                      ? 'Confirm & Apply Official Update'
                      : 'Reject Request'}
                  </button>
                </div>
              </form>
            ) : (
              <div>
                <div style={{ backgroundColor: 'var(--color-slate-50)', padding: '0.85rem', borderRadius: '6px', border: '1px solid var(--border-color)', marginBottom: '1rem', fontSize: '0.85rem' }}>
                  <div style={{ fontWeight: 600, color: 'var(--color-slate-700)', marginBottom: '4px' }}>Review Record:</div>
                  <div>Reviewed By: <strong>{selectedEditRequest.reviewerName || 'Administrator'}</strong></div>
                  <div>Decision Date: {selectedEditRequest.reviewedAt ? new Date(selectedEditRequest.reviewedAt).toLocaleString('en-IN') : 'N/A'}</div>
                  {selectedEditRequest.adminComments && (
                    <div style={{ marginTop: '4px' }}>
                      Admin Notes: <em>"{selectedEditRequest.adminComments}"</em>
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setSelectedEditRequest(null)}
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════════
   ASSIGN MENTEES MODAL
   ═══════════════════════════════════════════════════════════════ */
interface AssignMenteesModalProps {
  faculty: any;
  departments: any[];
  batches: any[];
  onClose: () => void;
  onAssigned: (newCount: number) => void;
}

const AssignMenteesModal: React.FC<AssignMenteesModalProps> = ({
  faculty, departments, batches, onClose, onAssigned,
}) => {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('unassigned');
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showConfirm, setShowConfirm] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchStudents = useCallback(async (params: Record<string, string>) => {
    setLoading(true);
    try {
      const res = await api.admin.getStudentsForAssignment(params);
      if (res.success) setStudents(res.data?.students || []);
    } catch { setStudents([]); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const params: Record<string, string> = { limit: '50' };
      if (search.trim()) params.search = search.trim();
      if (deptFilter) params.department = deptFilter;
      if (batchFilter) params.batch = batchFilter;
      if (statusFilter) params.assignmentStatus = statusFilter;
      fetchStudents(params);
    }, 350);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [search, deptFilter, batchFilter, statusFilter, fetchStudents]);

  const toggleSelect = (id: string, hasActiveMentor: boolean) => {
    if (hasActiveMentor) return; // already assigned elsewhere
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    const eligibleIds = students.filter((s) => !s.has_active_mentor).map((s) => s.student_id);
    const allSelected = eligibleIds.every((id) => selected.has(id));
    if (allSelected) {
      setSelected((prev) => { const n = new Set(prev); eligibleIds.forEach((id) => n.delete(id)); return n; });
    } else {
      setSelected((prev) => { const n = new Set(prev); eligibleIds.forEach((id) => n.add(id)); return n; });
    }
  };

  const handleAssign = async () => {
    if (selected.size === 0) return;
    setAssigning(true);
    setResultMsg(null);
    try {
      const res = await api.admin.assignMentees(faculty.id, Array.from(selected));
      if (res.success) {
        const { assigned, alreadyAssigned, newMenteeCount } = res.data;
        let msg = `✅ ${assigned.length} student(s) assigned to ${faculty.full_name}.`;
        if (alreadyAssigned.length > 0) msg += ` (${alreadyAssigned.length} skipped — already have a mentor)`;
        setResultMsg(msg);
        toast.success(msg);
        setSelected(new Set());
        setShowConfirm(false);
        onAssigned(newMenteeCount);
        // Refresh list
        const params: Record<string, string> = { limit: '50', assignmentStatus: statusFilter };
        if (search.trim()) params.search = search.trim();
        fetchStudents(params);
      } else {
        const errMsg = res.message || 'Assignment failed.';
        setResultMsg('❌ ' + errMsg);
        toast.error(errMsg);
        setShowConfirm(false);
      }
    } catch (err: any) {
      setResultMsg('❌ ' + err.message);
      toast.error(err.message || 'Error assigning mentees.');
      setShowConfirm(false);
    } finally { setAssigning(false); }
  };

  const eligibleCount = students.filter((s) => !s.has_active_mentor && selected.has(s.student_id)).length;

  return (
    <div className="modal-overlay">
      <div style={{
        background: 'var(--surface)', borderRadius: '16px', width: '100%', maxWidth: '700px',
        maxHeight: '92vh', display: 'flex', flexDirection: 'column',
        boxShadow: '0 20px 40px rgba(0,0,0,0.18)', animation: 'scaleUp 0.18s ease',
        margin: '0 1rem',
      }}>
        {/* Header */}
        <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #E2E8F0', background: 'var(--color-slate-50)', borderRadius: '16px 16px 0 0', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h3 style={{ fontWeight: 800, color: 'var(--heading)', fontSize: '1.1rem', marginBottom: '2px' }}>Assign Mentees</h3>
            <div style={{ fontSize: '0.82rem', color: 'var(--color-slate-600)' }}>
              <strong>{faculty.full_name}</strong> — {faculty.department_name} ({faculty.department_code})
              <span style={{ marginLeft: '0.75rem', color: 'var(--color-slate-500)' }}>Currently: {faculty.mentee_count || 0} mentees</span>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-slate-500)', padding: '4px' }}><X size={20} /></button>
        </div>

        {/* Filters */}
        <div style={{ padding: '0.875rem 1.5rem', borderBottom: '1px solid var(--color-slate-100)', background: 'var(--surface-subtle)', display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 200px' }}>
            <Search size={14} style={{ position: 'absolute', left: '0.6rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-slate-400)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or register number..."
              style={{ width: '100%', padding: '0.5rem 0.5rem 0.5rem 2rem', border: '1px solid var(--border-color-hover)', borderRadius: '8px', fontSize: '0.85rem', outline: 'none' }}
            />
          </div>
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} style={{ padding: '0.5rem 0.6rem', border: '1px solid var(--border-color-hover)', borderRadius: '8px', fontSize: '0.82rem', flex: '0 0 auto' }}>
            <option value="">All Depts</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.code}</option>)}
          </select>
          <select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)} style={{ padding: '0.5rem 0.6rem', border: '1px solid var(--border-color-hover)', borderRadius: '8px', fontSize: '0.82rem', flex: '0 0 auto' }}>
            <option value="">All Batches</option>
            {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ padding: '0.5rem 0.6rem', border: '1px solid var(--border-color-hover)', borderRadius: '8px', fontSize: '0.82rem', flex: '0 0 auto' }}>
            <option value="">All Status</option>
            <option value="unassigned">Unassigned Only</option>
            <option value="assigned">Already Assigned</option>
          </select>
        </div>

        {/* Result message */}
        {resultMsg && (
          <div style={{ padding: '0.6rem 1.5rem', background: resultMsg.startsWith('✅') ? 'var(--tone-success-bg)' : 'var(--tone-danger-bg)', color: resultMsg.startsWith('✅') ? 'var(--tone-success-fg)' : 'var(--tone-danger-fg)', fontSize: '0.82rem', fontWeight: 600 }}>
            {resultMsg}
          </div>
        )}

        {/* Student List */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem 0' }}>
          {loading ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.9rem' }}>⏳ Loading students...</div>
          ) : students.length === 0 ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-tertiary)', fontSize: '0.9rem' }}>
              {search ? `No students found for "${search}"` : 'No students found with current filters.'}
            </div>
          ) : (
            <>
              {/* Select All */}
              <div style={{ padding: '0.5rem 1.5rem', display: 'flex', alignItems: 'center', gap: '0.6rem', borderBottom: '1px solid var(--border-color)' }}>
                <input
                  type="checkbox"
                  checked={students.filter((s) => !s.has_active_mentor).length > 0 && students.filter((s) => !s.has_active_mentor).every((s) => selected.has(s.student_id))}
                  onChange={toggleAll}
                  style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                />
                <span style={{ fontSize: '0.8rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
                  Select all unassigned ({students.filter((s) => !s.has_active_mentor).length})
                </span>
                {selected.size > 0 && (
                  <span style={{ marginLeft: 'auto', background: 'var(--primary)', color: 'var(--text-on-primary)', fontSize: '0.72rem', padding: '2px 10px', borderRadius: '9999px', fontWeight: 700 }}>
                    {selected.size} selected
                  </span>
                )}
              </div>

              {students.map((s) => {
                const isSelected = selected.has(s.student_id);
                const hasOtherMentor = s.has_active_mentor;
                return (
                  <div
                    key={s.student_id}
                    onClick={() => toggleSelect(s.student_id, hasOtherMentor)}
                    style={{
                      display: 'flex', alignItems: 'flex-start', gap: '0.75rem', padding: '0.75rem 1.5rem',
                      borderBottom: '1px solid var(--border-color)', cursor: hasOtherMentor ? 'not-allowed' : 'pointer',
                      background: isSelected ? 'var(--table-row-selected)' : hasOtherMentor ? 'var(--surface-subtle)' : 'transparent',
                      opacity: hasOtherMentor ? 0.7 : 1, transition: 'background 0.1s',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelect(s.student_id, hasOtherMentor)}
                      disabled={hasOtherMentor}
                      onClick={(e) => e.stopPropagation()}
                      style={{ width: '16px', height: '16px', marginTop: '2px', cursor: hasOtherMentor ? 'not-allowed' : 'pointer', flexShrink: 0 }}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, color: 'var(--color-slate-800)', fontSize: '0.875rem' }}>{s.full_name}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--color-slate-500)', display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '2px' }}>
                        <span style={{ background: 'var(--surface-sunken)', borderRadius: '4px', padding: '1px 6px', fontWeight: 600 }}>{s.register_number}</span>
                        <span>{s.department_code} • Year {s.year_of_study}</span>
                        <span>Batch: {s.batch_name}</span>
                      </div>
                    </div>
                    <div style={{ flexShrink: 0, textAlign: 'right' }}>
                      {hasOtherMentor ? (
                        <span style={{ fontSize: '0.72rem', background: 'var(--tone-warning-bg)', color: 'var(--tone-warning-fg)', padding: '2px 8px', borderRadius: '4px', fontWeight: 600, whiteSpace: 'nowrap' }}>
                          ✓ Assigned: {s.current_mentor_name || 'Another mentor'}
                        </span>
                      ) : (
                        <span style={{ fontSize: '0.72rem', background: 'var(--tone-success-bg)', color: 'var(--tone-success-fg)', padding: '2px 8px', borderRadius: '4px', fontWeight: 600 }}>
                          Unassigned
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid #E2E8F0', background: 'var(--color-slate-50)', borderRadius: '0 0 16px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          {!showConfirm ? (
            <>
              <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button
                className="btn btn-primary"
                disabled={selected.size === 0 || assigning}
                onClick={() => setShowConfirm(true)}
                style={{ minWidth: '200px' }}
              >
                <UserPlus size={16} /> Assign {selected.size > 0 ? `${selected.size} Student${selected.size !== 1 ? 's' : ''}` : 'Selected Students'}
              </button>
            </>
          ) : (
            <div style={{ width: '100%' }}>
              <div style={{ background: 'var(--tone-warning-bg)', borderRadius: '8px', padding: '0.75rem 1rem', marginBottom: '0.75rem', fontSize: '0.88rem', color: 'var(--tone-warning-fg)', fontWeight: 600 }}>
                ⚠ Assign <strong>{selected.size} student(s)</strong> to <strong>{faculty.full_name}</strong>?
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                <button className="btn btn-secondary" onClick={() => setShowConfirm(false)} disabled={assigning}>Cancel</button>
                <button className="btn btn-primary" onClick={handleAssign} disabled={assigning} style={{ backgroundColor: '#059669' }}>
                  <CheckCircle2 size={16} /> {assigning ? 'Assigning...' : 'Confirm Assignment'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ═══════════════════════════════════════════════════════════════
   VIEW MENTEES MODAL
   ═══════════════════════════════════════════════════════════════ */
interface ViewMenteesModalProps {
  faculty: any;
  onClose: () => void;
  onCountChanged: (newCount: number) => void;
  onViewStudent: (studentId: string) => void;
}

const ViewMenteesModal: React.FC<ViewMenteesModalProps> = ({ faculty, onClose, onCountChanged, onViewStudent }) => {
  const toast = useToast();
  const [mentees, setMentees] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [removeTarget, setRemoveTarget] = useState<any | null>(null);
  const [removing, setRemoving] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstRender = useRef(true);

  const fetchMentees = useCallback(async (q = '') => {
    setLoading(true);
    try {
      const params: Record<string, string> = { limit: '100' };
      if (q.trim()) params.search = q.trim();
      const res = await api.admin.getMentees(faculty.id, params);
      if (res.success) setMentees(res.data?.mentees || []);
    } catch { setMentees([]); }
    finally { setLoading(false); }
  }, [faculty.id]);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      fetchMentees('');
      return;
    }
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => fetchMentees(search), 350);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [search, fetchMentees]);

  const handleRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      const res = await api.admin.removeAssignment(removeTarget.assignment_id);
      if (res.success) {
        const newCount = res.data?.newMenteeCount ?? 0;
        onCountChanged(newCount);
        setRemoveTarget(null);
        fetchMentees(search);
        toast.success('Assignment removed successfully.');
      } else {
        toast.error(res.message || 'Failed to remove assignment.');
      }
    } catch (err: any) {
      toast.error('Error: ' + err.message);
    } finally { setRemoving(false); }
  };

  return (
    <div className="modal-overlay">
      <div style={{
        background: 'var(--surface)', borderRadius: '16px', width: '100%', maxWidth: '680px',
        maxHeight: '90vh', display: 'flex', flexDirection: 'column',
        boxShadow: '0 20px 40px rgba(0,0,0,0.18)', animation: 'scaleUp 0.18s ease',
        margin: '0 1rem',
      }}>
        {/* Header */}
        <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid #E2E8F0', background: 'var(--color-slate-50)', borderRadius: '16px 16px 0 0', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h3 style={{ fontWeight: 800, color: 'var(--heading)', fontSize: '1.1rem', marginBottom: '2px' }}>
              {faculty.full_name}'s Mentees
            </h3>
            <div style={{ fontSize: '0.82rem', color: 'var(--color-slate-600)' }}>
              {faculty.department_name} ({faculty.department_code}) — {mentees.length} active mentee{mentees.length !== 1 ? 's' : ''}
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-slate-500)', padding: '4px' }}><X size={20} /></button>
        </div>

        {/* Search */}
        <div style={{ padding: '0.75rem 1.5rem', borderBottom: '1px solid var(--color-slate-100)' }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: '0.6rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--color-slate-400)' }} />
            <input
              type="text" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Search mentee name or register number..."
              style={{ width: '100%', padding: '0.5rem 0.5rem 0.5rem 2rem', border: '1px solid var(--border-color-hover)', borderRadius: '8px', fontSize: '0.85rem', outline: 'none' }}
            />
          </div>
        </div>

        {/* Removal confirmation banner */}
        {removeTarget && (
          <div style={{ padding: '0.875rem 1.5rem', background: 'var(--tone-danger-bg)', borderBottom: '1px solid #FECACA' }}>
            <p style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--tone-danger-fg)', marginBottom: '0.6rem' }}>
              Remove <strong>{removeTarget.full_name}</strong> ({removeTarget.register_number}) from {faculty.full_name}?<br />
              <span style={{ fontWeight: 400, color: 'var(--tone-danger-fg)', fontSize: '0.8rem' }}>Student data, meetings, mentoring records remain intact.</span>
            </p>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button className="btn btn-secondary btn-sm" onClick={() => setRemoveTarget(null)} disabled={removing}>Cancel</button>
              <button className="btn btn-sm" style={{ background: '#DC2626', color: '#fff' }} onClick={handleRemove} disabled={removing}>
                {removing ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        )}

        {/* List */}
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {loading ? (
            <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--color-slate-500)' }}>⏳ Loading mentees...</div>
          ) : mentees.length === 0 ? (
            <div style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--color-slate-500)', fontSize: '0.9rem' }}>
              {search ? `No mentees matching "${search}"` : `${faculty.full_name} has no assigned mentees yet.`}
            </div>
          ) : (
            mentees.map((m) => (
              <div
                key={m.student_id}
                style={{ padding: '0.875rem 1.5rem', borderBottom: '1px solid var(--color-slate-100)', display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}
              >
                <div style={{ flex: 1, minWidth: '180px' }}>
                  <div style={{ fontWeight: 700, color: 'var(--color-slate-800)', fontSize: '0.875rem' }}>{m.full_name}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--color-slate-500)', display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '2px' }}>
                    <span style={{ background: 'var(--surface-sunken)', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>{m.register_number}</span>
                    <span>{m.department_code} • Yr {m.year_of_study}</span>
                    <span>{m.batch_name}</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexShrink: 0 }}>
                  {m.cgpa !== null && (
                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: m.cgpa >= 7.5 ? '#059669' : m.cgpa >= 6 ? '#D97706' : '#DC2626' }}>
                      CGPA: {Number(m.cgpa).toFixed(2)}
                    </span>
                  )}
                  {m.total_arrears > 0 && (
                    <span style={{ fontSize: '0.72rem', background: 'var(--tone-danger-bg)', color: 'var(--tone-danger-fg)', padding: '1px 6px', borderRadius: '4px', fontWeight: 700 }}>
                      {m.total_arrears} Arrear{m.total_arrears !== 1 ? 's' : ''}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '0.4rem', flexShrink: 0 }}>
                  <button
                    className="btn btn-sm btn-secondary"
                    style={{ fontSize: '0.72rem', padding: '0.25rem 0.6rem' }}
                    onClick={() => onViewStudent(m.student_id)}
                    title="View full student details"
                  >
                    <Eye size={12} /> Details
                  </button>
                  <button
                    className="btn btn-sm"
                    style={{ fontSize: '0.72rem', padding: '0.25rem 0.6rem', background: 'var(--tone-danger-bg)', color: 'var(--tone-danger-fg)', border: '1px solid var(--tone-danger-border)' }}
                    onClick={() => setRemoveTarget(m)}
                    title="Remove assignment (data preserved)"
                    disabled={!!removeTarget && removeTarget.student_id !== m.student_id}
                  >
                    <Trash2 size={11} /> Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: '0.875rem 1.5rem', borderTop: '1px solid #E2E8F0', background: 'var(--color-slate-50)', borderRadius: '0 0 16px 16px', display: 'flex', justifyContent: 'flex-end' }}>
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

