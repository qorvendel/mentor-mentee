import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users,
  GraduationCap,
  UserCheck,
  AlertTriangle,
  Award,
  Search,
  Building2,
  ArrowRightLeft,
  Plus,
  Edit2,
  Trash2,
  Eye,
  RefreshCw,
  Layers,
  CheckCircle2,
  XCircle,
  Clock,
  Shuffle,
  ShieldCheck,
  HelpCircle,
} from 'lucide-react';
import {
  api,
  type SnhDashboardData,
  type SnhMentorRow,
  type SnhRecordRow,
  type SnhStudentRow,
} from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { PageHeader } from '../common/PageHeader';
import { EmptyState } from '../common/EmptyState';
import { SnhAllocateModal } from './SnhAllocateModal';
import { SnhViewMenteesModal } from './SnhViewMenteesModal';
import { SnhRecordModal } from './SnhRecordModal';

interface SnhDashboardProps {
  role: 'ADMIN' | 'PRINCIPAL' | 'HOD' | 'DIRECTOR';
}

type TabKey = 'overview' | 'mentors' | 'students' | 'records';

export const SnhDashboard: React.FC<SnhDashboardProps> = ({ role }) => {
  const toast = useToast();
  const { user } = useAuth();
  const effectiveRole = user?.role || role;
  // Directors hold the same SNH allocation/record capabilities as Admin.
  const isAdmin = effectiveRole === 'ADMIN' || effectiveRole === 'DIRECTOR';

  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Data states
  const [dashboardData, setDashboardData] = useState<SnhDashboardData | null>(null);
  const [mentors, setMentors] = useState<SnhMentorRow[]>([]);
  const [students, setStudents] = useState<SnhStudentRow[]>([]);
  const [records, setRecords] = useState<SnhRecordRow[]>([]);

  // Search & Filter states
  const [mentorSearch, setMentorSearch] = useState('');
  const [mentorDeptFilter, setMentorDeptFilter] = useState('');
  const [mentorCapacityFilter, setMentorCapacityFilter] = useState<'all' | 'available' | 'full'>('all');

  const [studentSearch, setStudentSearch] = useState('');
  const [studentDeptFilter, setStudentDeptFilter] = useState('');
  const [studentStatusFilter, setStudentStatusFilter] = useState<'all' | 'assigned' | 'unassigned'>('all');

  const [recordSearch, setRecordSearch] = useState('');
  const [recordStatusFilter, setRecordStatusFilter] = useState('');

  // Modal states
  const [allocateMentorTarget, setAllocateMentorTarget] = useState<SnhMentorRow | null>(null);
  const [viewMenteesTarget, setViewMenteesTarget] = useState<SnhMentorRow | null>(null);
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [recordModalMode, setRecordModalMode] = useState<'create' | 'edit'>('create');
  const [editingRecord, setEditingRecord] = useState<SnhRecordRow | null>(null);
  const [deleteRecordTarget, setDeleteRecordTarget] = useState<SnhRecordRow | null>(null);
  const [deletingRecord, setDeletingRecord] = useState(false);

  // Load all dashboard data
  const loadDashboard = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    else setRefreshing(true);

    try {
      const [dashRes, mentorsRes, studentsRes, recordsRes] = await Promise.all([
        api.snh.getDashboard(),
        api.snh.getMentors(),
        api.snh.getStudents({ limit: '100' }),
        api.snh.getRecords({ limit: '100' }),
      ]);

      if (dashRes.success && dashRes.data) {
        setDashboardData(dashRes.data);
      }
      if (mentorsRes.success && mentorsRes.data) {
        setMentors(mentorsRes.data.mentors || []);
      }
      if (studentsRes.success && studentsRes.data) {
        setStudents(studentsRes.data.students || []);
      }
      if (recordsRes.success && recordsRes.data) {
        setRecords(recordsRes.data.records || []);
      }
    } catch (err: any) {
      console.error('Failed to load SNH dashboard data:', err);
      toast.error('Failed to load SNH dashboard data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Mentors filtered
  const filteredMentors = useMemo(() => {
    let list = [...mentors];
    if (mentorSearch.trim()) {
      const q = mentorSearch.trim().toLowerCase();
      list = list.filter(
        (m) =>
          (m.full_name ?? '').toLowerCase().includes(q) ||
          (m.employee_id ?? '').toLowerCase().includes(q) ||
          (m.department_code ?? '').toLowerCase().includes(q) ||
          (m.designation ?? '').toLowerCase().includes(q)
      );
    }
    if (mentorDeptFilter) {
      list = list.filter((m) => m.department_code === mentorDeptFilter);
    }
    if (mentorCapacityFilter === 'available') {
      list = list.filter((m) => !m.is_at_capacity);
    } else if (mentorCapacityFilter === 'full') {
      list = list.filter((m) => m.is_at_capacity);
    }
    return list;
  }, [mentors, mentorSearch, mentorDeptFilter, mentorCapacityFilter]);

  // Students filtered
  const filteredStudents = useMemo(() => {
    let list = [...students];
    if (studentSearch.trim()) {
      const q = studentSearch.trim().toLowerCase();
      list = list.filter(
        (s) =>
          (s.full_name ?? '').toLowerCase().includes(q) ||
          s.register_number.toLowerCase().includes(q) ||
          (s.department_code ?? '').toLowerCase().includes(q) ||
          (s.snh_mentor_name ?? '').toLowerCase().includes(q)
      );
    }
    if (studentDeptFilter) {
      list = list.filter((s) => s.department_code === studentDeptFilter);
    }
    if (studentStatusFilter === 'assigned') {
      list = list.filter((s) => s.has_snh_mentor);
    } else if (studentStatusFilter === 'unassigned') {
      list = list.filter((s) => !s.has_snh_mentor);
    }
    return list;
  }, [students, studentSearch, studentDeptFilter, studentStatusFilter]);

  // Records filtered
  const filteredRecords = useMemo(() => {
    let list = [...records];
    if (recordSearch.trim()) {
      const q = recordSearch.trim().toLowerCase();
      list = list.filter(
        (r) =>
          r.student_name.toLowerCase().includes(q) ||
          (r.register_number ?? '').toLowerCase().includes(q) ||
          r.mentor_name.toLowerCase().includes(q) ||
          (r.mentor_employee_id ?? '').toLowerCase().includes(q) ||
          (r.student_department_code ?? '').toLowerCase().includes(q) ||
          (r.mentor_department_code ?? '').toLowerCase().includes(q)
      );
    }
    if (recordStatusFilter) {
      list = list.filter((r) => r.status === recordStatusFilter);
    }
    return list;
  }, [records, recordSearch, recordStatusFilter]);

  // Delete record handler
  const handleDeleteRecord = async () => {
    if (!deleteRecordTarget) return;
    setDeletingRecord(true);
    try {
      const res = await api.snh.deleteRecord(deleteRecordTarget.id);
      if (res.success) {
        toast.success('SNH allocation record deleted successfully.');
        setDeleteRecordTarget(null);
        loadDashboard(true);
      } else {
        toast.error(res.message || 'Failed to delete record.');
      }
    } catch (err: any) {
      toast.error(err.message || 'Error deleting record.');
    } finally {
      setDeletingRecord(false);
    }
  };

  const summary = dashboardData?.summary;
  const deptList = Array.from(new Set(mentors.map((m) => m.department_code).filter(Boolean))).sort();

  // Institutional totals across all departments
  const deptTotals = useMemo(() => {
    const depts = dashboardData?.departments || [];
    const totalStudents = depts.reduce((acc, d) => acc + (d.firstYearStudents || 0), 0);
    const totalAssigned = depts.reduce((acc, d) => acc + (d.assignedCount || 0), 0);
    const totalUnassigned = depts.reduce((acc, d) => acc + (d.unassignedCount || 0), 0);
    const totalFaculty = depts.reduce((acc, d) => acc + (d.facultyCount || 0), 0);
    const totalHosted = depts.reduce((acc, d) => acc + (d.menteesHostedByFaculty || 0), 0);
    const overallCov = totalStudents > 0 ? Math.round((totalAssigned / totalStudents) * 100) : 0;
    return { totalStudents, totalAssigned, totalUnassigned, totalFaculty, totalHosted, overallCov };
  }, [dashboardData?.departments]);

  return (
    <div className="snh-dashboard-container">
      {/* Page Header */}
      <PageHeader
        eyebrow="Science & Humanities • Cross-Department Mentorship"
        title="SNH Mentor–Mentee Management Desk"
        subtitle="Institutional management and cross-department mentor allocation for first-year engineering students across all departments."
        actions={
          <div className="snh-header-actions">
            <button
              type="button"
              className="snh-refresh-btn"
              onClick={() => loadDashboard(true)}
              disabled={refreshing}
              title="Refresh SNH Data"
              aria-label="Refresh SNH Data"
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
              <span>{refreshing ? 'Updating...' : 'Refresh Data'}</span>
            </button>
            {isAdmin && (
              <>
                <button
                  type="button"
                  className="btn btn-gold btn-sm snh-btn-allocate"
                  onClick={() => {
                    const availableMentor = mentors.find((m) => !m.is_at_capacity) || mentors[0];
                    if (availableMentor) {
                      setAllocateMentorTarget(availableMentor);
                    } else {
                      toast.warning('No active mentors found.');
                    }
                  }}
                >
                  <ArrowRightLeft size={15} /> Allocate Mentees
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm snh-btn-new-record"
                  onClick={() => {
                    setRecordModalMode('create');
                    setEditingRecord(null);
                    setRecordModalOpen(true);
                  }}
                >
                  <Plus size={15} /> New Record
                </button>
              </>
            )}
          </div>
        }
      />

      {/* Cross-Department Rule Notice Banner — ADMIN ONLY, Clean Light-Blue, Absolutely No Yellow Highlighting */}
      {isAdmin && (
        <div className="snh-admin-info-banner" role="region" aria-label="SNH Cross-Department Allocation Rules">
          <div className="snh-banner-content">
            <div className="snh-banner-header">
              <div className="snh-banner-title-box">
                <div className="snh-banner-icon-badge">
                  <Shuffle size={20} />
                </div>
                <div>
                  <div className="snh-banner-eyebrow">ADMINISTRATOR DIRECTIVE • 1ST-YEAR SNH</div>
                  <h2 className="snh-banner-title">Cross-Department Mentoring Program Rules</h2>
                </div>
              </div>
              <div className="snh-banner-badges">
                <span className="snh-banner-badge-cap">
                  <ShieldCheck size={14} /> Limit: Max 20 Mentees / Mentor
                </span>
                <span className="snh-banner-badge-rule">
                  <CheckCircle2 size={14} /> Cross-Department Allocation Active
                </span>
              </div>
            </div>

            <p className="snh-banner-desc">
              First-year students from <strong>all engineering disciplines</strong> are eligible for cross-department mentor allocation. Faculty mentors from any department can guide students regardless of department matching (e.g., IT student → ECE mentor, CSE student → Mechanical mentor).
            </p>

            <div className="snh-banner-rules-grid">
              <div className="snh-rule-card">
                <span className="snh-rule-num">1</span>
                <div className="snh-rule-text">
                  <strong>Zero Department Restriction:</strong> Student branch and mentor branch do not need to match.
                </div>
              </div>
              <div className="snh-rule-card">
                <span className="snh-rule-num">2</span>
                <div className="snh-rule-text">
                  <strong>Strict 20-Mentee Capacity:</strong> Up to 20 SNH mentees per faculty mentor. The 21st allocation is rejected.
                </div>
              </div>
              <div className="snh-rule-card">
                <span className="snh-rule-num">3</span>
                <div className="snh-rule-text">
                  <strong>No Automatic Rollover:</strong> Excess students remain unassigned until manually allocated by an Admin.
                </div>
              </div>
              <div className="snh-rule-card">
                <span className="snh-rule-num">4</span>
                <div className="snh-rule-text">
                  <strong>Data Separation:</strong> SNH metrics are strictly decoupled from normal mentor dashboard statistics.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KPI Cards Grid */}
      <div className="snh-kpi-grid">
        {/* Card 1: 1st Year Students */}
        <div className="snh-kpi-card snh-kpi-card--primary">
          <div>
            <div className="snh-kpi-header">
              <div className="snh-kpi-label">1st-Year Students</div>
              <div className="snh-kpi-icon-box" style={{ backgroundColor: 'var(--primary-lighter)', color: 'var(--primary)' }}>
                <GraduationCap size={20} />
              </div>
            </div>
            <div className="snh-kpi-value">{loading ? '—' : summary?.totalFirstYearStudents ?? 0}</div>
          </div>
          <div className="snh-kpi-footer">
            <Layers size={13} />
            <span>Across all engineering departments</span>
          </div>
        </div>

        {/* Card 2: Allocated SNH Mentees */}
        <div className="snh-kpi-card snh-kpi-card--success">
          <div>
            <div className="snh-kpi-header">
              <div className="snh-kpi-label">Allocated SNH Mentees</div>
              <div className="snh-kpi-icon-box" style={{ backgroundColor: 'var(--tone-success-bg)', color: 'var(--tone-success-fg)' }}>
                <UserCheck size={20} />
              </div>
            </div>
            <div className="snh-kpi-value" style={{ color: 'var(--tone-success-fg)' }}>
              {loading ? '—' : summary?.totalAssigned ?? 0}
            </div>
          </div>
          <div className="snh-kpi-footer" style={{ color: 'var(--tone-success-fg)', fontWeight: 600 }}>
            <CheckCircle2 size={13} />
            <span>{summary?.coveragePercent ?? 0}% SNH coverage achieved</span>
          </div>
        </div>

        {/* Card 3: Unassigned Students */}
        <div className="snh-kpi-card snh-kpi-card--warning">
          <div>
            <div className="snh-kpi-header">
              <div className="snh-kpi-label">Unassigned Students</div>
              <div className="snh-kpi-icon-box" style={{ backgroundColor: 'var(--tone-warning-bg)', color: 'var(--tone-warning-fg)' }}>
                <AlertTriangle size={20} />
              </div>
            </div>
            <div
              className="snh-kpi-value"
              style={{ color: (summary?.totalUnassigned ?? 0) > 0 ? 'var(--tone-warning-fg)' : 'var(--tone-success-fg)' }}
            >
              {loading ? '—' : summary?.totalUnassigned ?? 0}
            </div>
          </div>
          <div className="snh-kpi-footer">
            <Clock size={13} />
            <span>Awaiting manual admin allocation</span>
          </div>
        </div>

        {/* Card 4: SNH Mentors */}
        <div className="snh-kpi-card snh-kpi-card--indigo">
          <div>
            <div className="snh-kpi-header">
              <div className="snh-kpi-label">Active SNH Mentors</div>
              <div className="snh-kpi-icon-box" style={{ backgroundColor: 'var(--tone-violet-bg)', color: 'var(--tone-violet-fg)' }}>
                <Users size={20} />
              </div>
            </div>
            <div className="snh-kpi-value">{loading ? '—' : summary?.activeMentorsCount ?? 0}</div>
          </div>
          <div className="snh-kpi-footer">
            <Award size={13} />
            <span>{summary?.fullMentorsCount ?? 0} mentor(s) at capacity (20/20)</span>
          </div>
        </div>

        {/* Card 5: Available Capacity */}
        <div className="snh-kpi-card snh-kpi-card--blue">
          <div>
            <div className="snh-kpi-header">
              <div className="snh-kpi-label">Available Capacity</div>
              <div className="snh-kpi-icon-box" style={{ backgroundColor: 'var(--tone-info-bg)', color: 'var(--tone-info-fg)' }}>
                <ShieldCheck size={20} />
              </div>
            </div>
            <div className="snh-kpi-value" style={{ color: 'var(--tone-info-fg)' }}>
              {loading ? '—' : summary?.availableSlots ?? 0}
            </div>
          </div>
          <div className="snh-kpi-footer">
            <ShieldCheck size={13} />
            <span>Cap: 20 mentees per mentor</span>
          </div>
        </div>
      </div>

      {/* Tabs Navigation */}
      <div className="snh-tabs-container" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          onClick={() => setActiveTab('overview')}
          className={`snh-tab-item ${activeTab === 'overview' ? 'active' : ''}`}
        >
          <Layers size={16} /> Overview & Analytics
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'mentors'}
          onClick={() => setActiveTab('mentors')}
          className={`snh-tab-item ${activeTab === 'mentors' ? 'active' : ''}`}
        >
          <Users size={16} /> Faculty Roster <span className="snh-tab-pill">{mentors.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'students'}
          onClick={() => setActiveTab('students')}
          className={`snh-tab-item ${activeTab === 'students' ? 'active' : ''}`}
        >
          <GraduationCap size={16} /> 1st-Year Students <span className="snh-tab-pill">{students.length}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'records'}
          onClick={() => setActiveTab('records')}
          className={`snh-tab-item ${activeTab === 'records' ? 'active' : ''}`}
        >
          <ArrowRightLeft size={16} /> Allocation Ledger <span className="snh-tab-pill">{records.length}</span>
        </button>
      </div>

      {/* ======================= TAB 1: OVERVIEW & ANALYTICS ======================= */}
      {activeTab === 'overview' && (
        <div>
          {/* Department Distribution Table */}
          <div className="snh-card" style={{ marginBottom: '1.5rem' }}>
            <div className="snh-card-header">
              <div>
                <div className="snh-card-title">
                  Department-wise SNH Ingestion & Allocation
                </div>
                <div className="snh-card-subtitle">
                  First-year student distribution & cross-department mentor hosting per academic department
                </div>
              </div>
              <span className="badge badge-info" style={{ fontWeight: 600 }}>
                Cross-Department Enabled
              </span>
            </div>
            <div className="table-responsive">
              <table className="table snh-dept-table" style={{ fontSize: '0.88rem', margin: 0 }}>
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>1st-Year Students</th>
                    <th>Allocated SNH</th>
                    <th>Unassigned</th>
                    <th>Allocation Coverage</th>
                    <th>Faculty Mentors</th>
                    <th>SNH Mentees Hosted</th>
                  </tr>
                </thead>
                <tbody>
                  {(dashboardData?.departments || []).length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        No department data available.
                      </td>
                    </tr>
                  ) : (
                    (dashboardData?.departments || []).map((d) => {
                      const cov = d.firstYearStudents > 0 ? Math.round((d.assignedCount / d.firstYearStudents) * 100) : 0;
                      return (
                        <tr key={d.departmentId}>
                          <td style={{ fontWeight: 600 }}>
                            <span style={{ color: 'var(--heading, #0B2545)' }}>{d.name}</span>{' '}
                            <span className="badge badge-info" style={{ fontSize: '0.72rem', marginLeft: '4px' }}>
                              {d.code}
                            </span>
                          </td>
                          <td style={{ fontWeight: 700, color: 'var(--heading, #0B2545)' }}>
                            {d.firstYearStudents}
                          </td>
                          <td>
                            <span className="badge badge-success">{d.assignedCount}</span>
                          </td>
                          <td>
                            <span className={`badge ${d.unassignedCount > 0 ? 'badge-warning' : 'badge-secondary'}`}>
                              {d.unassignedCount}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <div
                                style={{
                                  flex: 1,
                                  maxWidth: '80px',
                                  height: '8px',
                                  background: 'var(--border-color)',
                                  borderRadius: '4px',
                                  overflow: 'hidden',
                                }}
                              >
                                <div
                                  style={{
                                    width: `${cov}%`,
                                    height: '100%',
                                    background: cov === 100 ? 'var(--tone-success-fg)' : 'var(--tone-info-fg)',
                                    borderRadius: '4px',
                                  }}
                                />
                              </div>
                              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: cov === 100 ? 'var(--tone-success-fg)' : 'var(--tone-info-fg)' }}>
                                {cov}%
                              </span>
                            </div>
                          </td>
                          <td>{d.facultyCount}</td>
                          <td>
                            <span className="badge badge-primary" style={{ fontWeight: 700 }}>
                              {d.menteesHostedByFaculty}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {(dashboardData?.departments || []).length > 0 && (
                  <tfoot>
                    <tr className="snh-dept-total-row">
                      <td>Institutional Total ({dashboardData?.departments?.length || 0} Departments)</td>
                      <td>{deptTotals.totalStudents}</td>
                      <td>
                        <span className="badge badge-success">{deptTotals.totalAssigned}</span>
                      </td>
                      <td>
                        <span className={`badge ${deptTotals.totalUnassigned > 0 ? 'badge-warning' : 'badge-secondary'}`}>
                          {deptTotals.totalUnassigned}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div
                            style={{
                              flex: 1,
                              maxWidth: '80px',
                              height: '8px',
                              background: 'var(--border-color)',
                              borderRadius: '4px',
                              overflow: 'hidden',
                            }}
                          >
                            <div
                              style={{
                                width: `${deptTotals.overallCov}%`,
                                height: '100%',
                                background: deptTotals.overallCov === 100 ? 'var(--tone-success-fg)' : 'var(--primary)',
                                borderRadius: '4px',
                              }}
                            />
                          </div>
                          <span style={{ fontSize: '0.8rem', fontWeight: 800 }}>
                            {deptTotals.overallCov}%
                          </span>
                        </div>
                      </td>
                      <td>{deptTotals.totalFaculty}</td>
                      <td>
                        <span className="badge badge-primary" style={{ fontWeight: 800 }}>
                          {deptTotals.totalHosted}
                        </span>
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Cross-Department Flow Matrix & Recent Allocations */}
          <div className="snh-flow-grid">
            {/* Cross-Department Flow Cards */}
            <div className="snh-card" style={{ padding: '1.25rem' }}>
              <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--heading, #0B2545)', marginBottom: '0.35rem' }}>
                Cross-Department Allocation Pairs
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--color-slate-500)', marginBottom: '1rem' }}>
                Active student department → mentor department pairings.
              </div>

              {(dashboardData?.crossDepartmentFlows || []).length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                  No cross-department flows yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {(dashboardData?.crossDepartmentFlows || []).map((f, i) => (
                    <div key={i} className="snh-flow-row">
                      <div className="snh-flow-dept-pair">
                        <span className="badge badge-info">{f.fromDept}</span>
                        <span className="snh-flow-arrow">→</span>
                        <span className="badge badge-success">{f.toDept}</span>
                      </div>
                      <span className="snh-flow-count">
                        {f.count} student{f.count === 1 ? '' : 's'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent 10 Allocations */}
            <div className="snh-card" style={{ padding: '1.25rem' }}>
              <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--heading, #0B2545)', marginBottom: '0.35rem' }}>
                Latest SNH Allocations
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--color-slate-500)', marginBottom: '1rem' }}>
                Most recent cross-department mentor-mentee records.
              </div>

              {(dashboardData?.recentAllocations || []).length === 0 ? (
                <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                  No recent allocations recorded.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  {(dashboardData?.recentAllocations || []).map((r) => (
                    <div key={r.id} className="snh-flow-row">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontWeight: 700, color: 'var(--heading, #0B2545)', fontSize: '0.86rem' }}>
                            {r.studentName}
                          </span>
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-tertiary)' }}>
                            ({r.registerNumber})
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem' }}>
                          <span className="badge badge-info">{r.studentDepartment}</span>
                          <span style={{ color: 'var(--text-tertiary)' }}>mentored by</span>
                          <strong style={{ color: 'var(--heading, #0B2545)' }}>{r.mentorName}</strong>
                          <span className="badge badge-success">{r.mentorDepartment}</span>
                        </div>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
                        {r.assignedFrom ? new Date(r.assignedFrom).toLocaleDateString() : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ======================= TAB 2: FACULTY MENTORS ROSTER ======================= */}
      {activeTab === 'mentors' && (
        <div>
          {/* Filter Bar */}
          <div className="snh-card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: '240px', position: 'relative' }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--color-slate-400)',
                  }}
                />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2.1rem', fontSize: '0.88rem' }}
                  placeholder="Search mentors by name, employee ID, designation, or department..."
                  value={mentorSearch}
                  onChange={(e) => setMentorSearch(e.target.value)}
                />
              </div>

              <select
                className="form-control"
                style={{ width: '170px', fontSize: '0.88rem' }}
                value={mentorDeptFilter}
                onChange={(e) => setMentorDeptFilter(e.target.value)}
              >
                <option value="">All Departments</option>
                {deptList.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <select
                className="form-control"
                style={{ width: '180px', fontSize: '0.88rem' }}
                value={mentorCapacityFilter}
                onChange={(e) => setMentorCapacityFilter(e.target.value as any)}
              >
                <option value="all">All Capacities</option>
                <option value="available">Available (&lt; 20 Mentees)</option>
                <option value="full">Full (20/20 Mentees)</option>
              </select>
            </div>
          </div>

          {/* Mentors Table */}
          <div className="snh-card">
            <div className="table-responsive">
              <table className="table" style={{ fontSize: '0.88rem' }}>
                <thead>
                  <tr>
                    <th>Faculty Name</th>
                    <th>Employee ID</th>
                    <th>Department</th>
                    <th>Designation</th>
                    <th>SNH Mentees (Cap: 20)</th>
                    <th>Available Slots</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMentors.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        No mentors match the criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredMentors.map((m) => {
                      const count = m.current_mentees || 0;
                      const isFull = count >= 20;

                      return (
                        <tr key={m.id || m.mentor_id}>
                          <td style={{ fontWeight: 600 }}>{m.full_name}</td>
                          <td style={{ fontWeight: 700, color: 'var(--heading)' }}>{m.employee_id}</td>
                          <td>
                            <span className="badge badge-info">{m.department_code}</span>
                          </td>
                          <td>{m.designation}</td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <span
                                className={`snh-capacity-pill ${
                                  isFull ? 'snh-capacity-full' : count > 0 ? 'snh-capacity-available' : 'badge-warning'
                                }`}
                              >
                                {isFull ? <AlertTriangle size={12} /> : <CheckCircle2 size={12} />}
                                {count} / 20 Students
                              </span>
                              {isFull && (
                                <span
                                  style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    color: 'var(--tone-danger-fg)',
                                    backgroundColor: 'var(--tone-danger-bg)',
                                    padding: '2px 6px',
                                    borderRadius: '4px',
                                  }}
                                >
                                  FULL
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <span
                              style={{
                                fontWeight: 700,
                                color: isFull ? 'var(--tone-danger-fg)' : 'var(--tone-success-fg)',
                              }}
                            >
                              {m.available_capacity ?? Math.max(0, 20 - count)} slots
                            </span>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '0.5rem' }}>
                              {isAdmin && (
                                <button
                                  type="button"
                                  className="btn btn-gold btn-sm"
                                  disabled={isFull}
                                  onClick={() => setAllocateMentorTarget(m)}
                                  title={isFull ? 'Mentor reached 20-mentee capacity' : 'Allocate mentees'}
                                  style={{
                                    fontSize: '0.78rem',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                  }}
                                >
                                  <ArrowRightLeft size={13} /> Allocate
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setViewMenteesTarget(m)}
                                title="View assigned SNH mentees"
                                style={{
                                  fontSize: '0.78rem',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                <Eye size={13} /> View ({count})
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
          </div>
        </div>
      )}

      {/* ======================= TAB 3: FIRST-YEAR STUDENTS DIRECTORY ======================= */}
      {activeTab === 'students' && (
        <div>
          {/* Filter Bar */}
          <div className="snh-card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: '240px', position: 'relative' }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--color-slate-400)',
                  }}
                />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2.1rem', fontSize: '0.88rem' }}
                  placeholder="Search students by name, register number, or assigned mentor..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                />
              </div>

              <select
                className="form-control"
                style={{ width: '180px', fontSize: '0.88rem' }}
                value={studentDeptFilter}
                onChange={(e) => setStudentDeptFilter(e.target.value)}
              >
                <option value="">All Departments</option>
                {deptList.map((d) => (
                  <option key={d} value={d}>
                    Dept: {d}
                  </option>
                ))}
              </select>

              <select
                className="form-control"
                style={{ width: '180px', fontSize: '0.88rem' }}
                value={studentStatusFilter}
                onChange={(e) => setStudentStatusFilter(e.target.value as any)}
              >
                <option value="all">All SNH Statuses</option>
                <option value="unassigned">Unassigned (Needs Mentor)</option>
                <option value="assigned">Assigned SNH Mentor</option>
              </select>
            </div>
          </div>

          {/* Students Table */}
          <div className="snh-card">
            <div className="table-responsive">
              <table className="table" style={{ fontSize: '0.88rem' }}>
                <thead>
                  <tr>
                    <th>Register No.</th>
                    <th>Student Name</th>
                    <th>Student Dept</th>
                    <th>Year</th>
                    <th>SNH Mentor Status</th>
                    <th>Assigned Faculty Mentor</th>
                    <th>Mentor Dept</th>
                    {isAdmin && <th style={{ textAlign: 'right' }}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredStudents.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 8 : 7} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        No first-year students match the criteria.
                      </td>
                    </tr>
                  ) : (
                    filteredStudents.map((s) => (
                      <tr key={s.student_id}>
                        <td style={{ fontWeight: 700, color: 'var(--heading)' }}>{s.register_number}</td>
                        <td style={{ fontWeight: 600 }}>{s.full_name}</td>
                        <td>
                          <span className="badge badge-info">{s.department_code || 'General'}</span>
                        </td>
                        <td>Year {s.year || 1}</td>
                        <td>
                          {s.has_snh_mentor ? (
                            <span className="badge badge-success">Assigned</span>
                          ) : (
                            <span className="badge badge-warning">Unassigned</span>
                          )}
                        </td>
                        <td>
                          {s.snh_mentor_name ? (
                            <span style={{ fontWeight: 600 }}>{s.snh_mentor_name}</span>
                          ) : (
                            <span style={{ color: 'var(--text-tertiary)' }}>—</span>
                          )}
                        </td>
                        <td>
                          {s.snh_mentor_department ? (
                            s.is_cross_department ? (
                              <span className="snh-cross-badge">
                                <Shuffle size={12} /> {s.snh_mentor_department} (Cross)
                              </span>
                            ) : (
                              <span className="snh-same-badge">
                                {s.snh_mentor_department}
                              </span>
                            )
                          ) : (
                            <span style={{ color: 'var(--text-tertiary)' }}>—</span>
                          )}
                        </td>
                        {isAdmin && (
                          <td style={{ textAlign: 'right' }}>
                            {!s.has_snh_mentor ? (
                              <button
                                type="button"
                                className="btn btn-outline-primary btn-sm"
                                onClick={() => {
                                  const available = mentors.find((m) => !m.is_at_capacity) || mentors[0];
                                  if (available) setAllocateMentorTarget(available);
                                }}
                                style={{ padding: '3px 8px', fontSize: '0.78rem' }}
                              >
                                Allocate
                              </button>
                            ) : (
                              <span style={{ fontSize: '0.75rem', color: '#059669', fontWeight: 600 }}>
                                Active
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================= TAB 4: ALLOCATION RECORDS LEDGER ======================= */}
      {activeTab === 'records' && (
        <div>
          {/* Filter Bar */}
          <div className="snh-card" style={{ padding: '1rem', marginBottom: '1.25rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center' }}>
              <div style={{ flex: 1, minWidth: '240px', position: 'relative' }}>
                <Search
                  size={15}
                  style={{
                    position: 'absolute',
                    left: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    color: 'var(--color-slate-400)',
                  }}
                />
                <input
                  type="text"
                  className="form-control"
                  style={{ paddingLeft: '2.1rem', fontSize: '0.88rem' }}
                  placeholder="Search ledger by student, mentor, or department..."
                  value={recordSearch}
                  onChange={(e) => setRecordSearch(e.target.value)}
                />
              </div>

              <select
                className="form-control"
                style={{ width: '160px', fontSize: '0.88rem' }}
                value={recordStatusFilter}
                onChange={(e) => setRecordStatusFilter(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>

              {isAdmin && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setRecordModalMode('create');
                    setEditingRecord(null);
                    setRecordModalOpen(true);
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <Plus size={14} /> New Allocation
                </button>
              )}
            </div>
          </div>

          {/* Delete Record Confirmation banner */}
          {deleteRecordTarget && (
            <div
              className="card"
              style={{
                padding: '1rem 1.25rem',
                marginBottom: '1.25rem',
                backgroundColor: 'var(--tone-danger-bg)',
                border: '1px solid var(--tone-danger-border)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '1rem',
              }}
            >
              <div>
                <strong style={{ color: 'var(--tone-danger-fg)' }}>Confirm Record Deletion:</strong>
                <div style={{ fontSize: '0.84rem', color: 'var(--tone-danger-fg)', marginTop: '2px' }}>
                  Are you sure you want to delete SNH assignment for student{' '}
                  <strong>{deleteRecordTarget.student_name}</strong> ({deleteRecordTarget.register_number})?
                  The student will return to the unassigned pool and mentor capacity will be freed.
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setDeleteRecordTarget(null)}
                  disabled={deletingRecord}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={handleDeleteRecord}
                  disabled={deletingRecord}
                >
                  {deletingRecord ? 'Deleting...' : 'Confirm Delete'}
                </button>
              </div>
            </div>
          )}

          {/* Records Table */}
          <div className="snh-card">
            <div className="table-responsive">
              <table className="table" style={{ fontSize: '0.88rem' }}>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Student Dept</th>
                    <th>Mentor</th>
                    <th>Mentor Dept</th>
                    <th>Cross-Dept?</th>
                    <th>Assigned Date</th>
                    <th>Status</th>
                    <th>Assigned By</th>
                    {isAdmin && <th style={{ textAlign: 'right' }}>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 9 : 8} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--color-slate-500)' }}>
                        No allocation records found.
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{r.student_name}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                            {r.register_number}
                          </div>
                        </td>
                        <td>
                          <span className="badge badge-info">{r.student_department_code}</span>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{r.mentor_name}</div>
                          <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                            {r.mentor_employee_id}
                          </div>
                        </td>
                        <td>
                          <span className="badge badge-success">{r.mentor_department_code}</span>
                        </td>
                        <td>
                          {r.is_cross_department ? (
                            <span className="snh-cross-badge">
                              <Shuffle size={12} /> Cross-Dept
                            </span>
                          ) : (
                            <span className="snh-same-badge">
                              Same
                            </span>
                          )}
                        </td>
                        <td style={{ fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
                          {r.assigned_from ? new Date(r.assigned_from).toLocaleDateString() : '—'}
                        </td>
                        <td>
                          <span
                            className={`badge ${
                              r.status === 'ACTIVE'
                                ? 'badge-success'
                                : r.status === 'COMPLETED'
                                ? 'badge-secondary'
                                : 'badge-danger'
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                        <td style={{ fontSize: '0.82rem', color: 'var(--color-slate-500)' }}>
                          {r.assigned_by_name}
                        </td>
                        {isAdmin && (
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', gap: '0.4rem' }}>
                              <button
                                type="button"
                                className="btn btn-outline-secondary btn-sm"
                                onClick={() => {
                                  setEditingRecord(r);
                                  setRecordModalMode('edit');
                                  setRecordModalOpen(true);
                                }}
                                title="Edit record"
                                style={{ padding: '3px 8px' }}
                              >
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline-danger btn-sm"
                                onClick={() => setDeleteRecordTarget(r)}
                                title="Delete record"
                                style={{ padding: '3px 8px' }}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Allocate Modal */}
      {allocateMentorTarget && (
        <SnhAllocateModal
          mentor={allocateMentorTarget}
          isOpen={true}
          onClose={() => setAllocateMentorTarget(null)}
          onAllocated={() => {
            loadDashboard(true);
          }}
        />
      )}

      {/* View Mentees Modal */}
      {viewMenteesTarget && (
        <SnhViewMenteesModal
          mentor={viewMenteesTarget}
          isAdmin={isAdmin}
          isOpen={true}
          onClose={() => setViewMenteesTarget(null)}
          onCountChanged={() => {
            loadDashboard(true);
          }}
        />
      )}

      {/* Create / Edit Record Modal */}
      {recordModalOpen && (
        <SnhRecordModal
          isOpen={recordModalOpen}
          mode={recordModalMode}
          record={editingRecord}
          onClose={() => setRecordModalOpen(false)}
          onSaved={() => {
            loadDashboard(true);
          }}
        />
      )}
    </div>
  );
};

export default SnhDashboard;
