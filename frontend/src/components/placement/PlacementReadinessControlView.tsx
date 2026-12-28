import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  ApiError,
  type PlacementControlMetaResponse,
  type PlacementControlSummary,
  type PlacementControlTask,
  type PlacementControlTaskInput,
  type PlacementEvidenceType,
  type PlacementTaskAcademicYear,
  type PlacementUrlRule,
  type PlacementVerificationListResponse,
  type PlacementVerificationSubmissionItem,
} from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { PageHeader } from '../common/PageHeader';
import { Modal } from '../common/Modal';
import { EmptyState } from '../common/EmptyState';
import { DashboardSkeleton } from '../common/SkeletonLoader';
import {
  PlacementEvidencePreviewModal,
  type PlacementEvidenceInspectTarget,
  verificationStatusChipClass,
  verificationStatusIcon,
} from './PlacementEvidencePreviewModal';
import {
  Plus,
  Search,
  RefreshCw,
  Pencil,
  Trash2,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
  Clock,
  Layers,
  Power,
  PauseCircle,
  AlertTriangle,
  Lock,
  Archive,
  ShieldCheck,
  FileCheck,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
} from 'lucide-react';

const CUSTOM_CATEGORY_VALUE = '__CUSTOM__';

interface TaskFormState {
  title: string;
  description: string;
  academicYear: PlacementTaskAcademicYear;
  departmentScope: 'ALL' | 'DEPARTMENT';
  departmentId: string;
  category: string;
  customCategory: string;
  evidenceType: PlacementEvidenceType;
  urlValidationRule: PlacementUrlRule;
  evidenceInstructions: string;
  isRequired: boolean;
  isActive: boolean;
  displayOrder: string;
}

const EMPTY_SUMMARY: PlacementControlSummary = {
  totalTasks: 0,
  activeTasks: 0,
  inactiveTasks: 0,
  archivedTasks: 0,
  requiredTasks: 0,
  optionalTasks: 0,
  completedTasks: 0,
  pendingTasks: 0,
  pendingVerificationSubmissions: 0,
  verifiedSubmissions: 0,
  rejectedSubmissions: 0,
  scopedStudents: 0,
};

export const PlacementReadinessControlView: React.FC = () => {
  const toast = useToast();
  const { user } = useAuth();

  const [activeSection, setActiveSection] = useState<'TASKS' | 'VERIFICATION'>('TASKS');

  const [meta, setMeta] = useState<PlacementControlMetaResponse | null>(null);
  const [summary, setSummary] = useState<PlacementControlSummary>(EMPTY_SUMMARY);
  const [tasks, setTasks] = useState<PlacementControlTask[]>([]);
  const [availableCategories, setAvailableCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Task Catalogue Filters
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [yearFilter, setYearFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  // Verification Queue State
  const [verData, setVerData] = useState<PlacementVerificationListResponse | null>(null);
  const [verLoading, setVerLoading] = useState(false);
  const [verError, setVerError] = useState<string | null>(null);
  const [verSearchInput, setVerSearchInput] = useState('');
  const [verSearch, setVerSearch] = useState('');
  const [verStatusFilter, setVerStatusFilter] = useState<string>('ALL');
  const [verYearFilter, setVerYearFilter] = useState<string>('ALL');
  const [verDeptFilter, setVerDeptFilter] = useState<string>('ALL');
  const [verTaskFilter, setVerTaskFilter] = useState<string>('ALL');
  const [verPage, setVerPage] = useState<number>(1);
  const [inspectSubmission, setInspectSubmission] = useState<PlacementEvidenceInspectTarget | null>(
    null
  );

  // Modals & action states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<PlacementControlTask | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<PlacementControlTask | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);

  const fetchSeq = useRef(0);
  const verFetchSeq = useRef(0);

  const [form, setForm] = useState<TaskFormState>({
    title: '',
    description: '',
    academicYear: 'ALL_YEARS',
    departmentScope: 'ALL',
    departmentId: '',
    category: 'Resume & Portfolio',
    customCategory: '',
    evidenceType: 'PDF_OR_URL',
    urlValidationRule: 'ANY_URL',
    evidenceInstructions: '',
    isRequired: true,
    isActive: true,
    displayOrder: '1',
  });

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setVerSearch(verSearchInput.trim());
      setVerPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [verSearchInput]);

  const loadData = useCallback(async () => {
    const seq = ++fetchSeq.current;
    setLoading(true);
    setError(null);
    try {
      const [metaRes, listRes] = await Promise.all([
        meta ? Promise.resolve({ data: meta }) : api.placementReadiness.controlMeta(),
        api.placementReadiness.listControlTasks({
          academicYear: yearFilter !== 'ALL' ? yearFilter : undefined,
          departmentId: deptFilter || undefined,
          category: categoryFilter !== 'ALL' ? categoryFilter : undefined,
          status: statusFilter,
          search: search || undefined,
          includeArchived: statusFilter === 'ARCHIVED',
        }),
      ]);
      if (seq !== fetchSeq.current) return;
      setMeta(metaRes.data);
      setSummary(listRes.data.summary);
      setTasks(listRes.data.tasks);
      setAvailableCategories(listRes.data.categories);
    } catch (err: any) {
      if (seq !== fetchSeq.current) return;
      const msg =
        err instanceof ApiError
          ? err.message
          : 'Failed to load Placement Readiness Control data.';
      setError(msg);
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  }, [meta, yearFilter, deptFilter, categoryFilter, statusFilter, search]);

  const loadVerificationData = useCallback(async () => {
    const seq = ++verFetchSeq.current;
    setVerLoading(true);
    setVerError(null);
    try {
      const res = await api.placementReadiness.listVerificationSubmissions({
        status: verStatusFilter,
        academicYear: verYearFilter,
        departmentId: verDeptFilter,
        taskId: verTaskFilter,
        search: verSearch || undefined,
        page: verPage,
        limit: 25,
      });
      if (seq !== verFetchSeq.current) return;
      setVerData(res.data);
    } catch (err: any) {
      if (seq !== verFetchSeq.current) return;
      setVerError(
        err instanceof ApiError ? err.message : 'Failed to load verification submissions.'
      );
    } finally {
      if (seq === verFetchSeq.current) setVerLoading(false);
    }
  }, [verStatusFilter, verYearFilter, verDeptFilter, verTaskFilter, verSearch, verPage]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (activeSection === 'VERIFICATION') {
      void loadVerificationData();
    }
  }, [activeSection, loadVerificationData]);

  const categoryChoices = useMemo(() => {
    const set = new Set<string>([...(meta?.categories || []), ...availableCategories]);
    return Array.from(set).sort();
  }, [meta?.categories, availableCategories]);

  const isReadOnlyRole = meta?.capabilities?.isReadOnly ?? user?.role === 'PRINCIPAL';
  const canManageTasks = meta?.capabilities?.canManageTasks ?? !isReadOnlyRole;
  const canVerifySubmissions = meta?.capabilities?.canVerifySubmissions ?? !isReadOnlyRole;
  const canManageAllDepts =
    meta?.capabilities?.canManageAllDepartments ??
    (user?.role === 'ADMIN' || user?.role === 'DIRECTOR');
  const defaultHodDeptId = meta?.departments?.[0]?.id || '';

  const openCreateModal = () => {
    setEditingTask(null);
    setFormError(null);
    const maxOrder = tasks.reduce((acc, t) => Math.max(acc, Number(t.displayOrder || 0)), 0);
    const firstCat = categoryChoices[0] || 'Resume & Portfolio';
    setForm({
      title: '',
      description: '',
      academicYear: 'ALL_YEARS',
      departmentScope: canManageAllDepts ? 'ALL' : 'DEPARTMENT',
      departmentId: canManageAllDepts ? '' : defaultHodDeptId,
      category: firstCat,
      customCategory: '',
      evidenceType: 'PDF_OR_URL',
      urlValidationRule: 'ANY_URL',
      evidenceInstructions: '',
      isRequired: true,
      isActive: true,
      displayOrder: String(maxOrder + 1),
    });
    setIsFormOpen(true);
  };

  const openEditModal = (task: PlacementControlTask) => {
    setEditingTask(task);
    setFormError(null);
    const knownCategory = categoryChoices.includes(task.category);
    setForm({
      title: task.title,
      description: task.description,
      academicYear: task.academicYear,
      departmentScope: task.departmentScope,
      departmentId: task.departmentId || defaultHodDeptId,
      category: knownCategory ? task.category : CUSTOM_CATEGORY_VALUE,
      customCategory: knownCategory ? '' : task.category,
      evidenceType: task.evidenceType || 'PDF_OR_URL',
      urlValidationRule: task.urlValidationRule || 'ANY_URL',
      evidenceInstructions: task.evidenceInstructions || '',
      isRequired: task.isRequired,
      isActive: task.isActive,
      displayOrder: String(task.displayOrder),
    });
    setIsFormOpen(true);
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const title = form.title.trim().replace(/\s+/g, ' ');
    const description = form.description.trim();
    const resolvedCategory =
      form.category === CUSTOM_CATEGORY_VALUE ? form.customCategory.trim() : form.category.trim();
    const orderNum = Number(form.displayOrder);

    if (title.length < 2 || title.length > 120) {
      setFormError('Task Title must be between 2 and 120 characters.');
      return;
    }
    if (description.length < 3 || description.length > 1000) {
      setFormError('Task Description must be between 3 and 1000 characters.');
      return;
    }
    if (resolvedCategory.length < 2 || resolvedCategory.length > 60) {
      setFormError('Task Category must be between 2 and 60 characters.');
      return;
    }
    if (!Number.isInteger(orderNum) || orderNum < 1 || orderNum > 10000) {
      setFormError('Display Order must be a whole number between 1 and 10000.');
      return;
    }
    if (form.departmentScope === 'DEPARTMENT' && !form.departmentId) {
      setFormError('Please select a specific department.');
      return;
    }

    const payload: PlacementControlTaskInput = {
      title,
      description,
      academicYear: form.academicYear,
      departmentScope: canManageAllDepts ? form.departmentScope : 'DEPARTMENT',
      departmentId:
        (canManageAllDepts ? form.departmentScope : 'DEPARTMENT') === 'DEPARTMENT'
          ? form.departmentId
          : null,
      category: resolvedCategory,
      evidenceType: form.evidenceType,
      urlValidationRule:
        form.evidenceType === 'PDF_UPLOAD' ? 'ANY_URL' : form.urlValidationRule,
      evidenceInstructions: form.evidenceInstructions.trim(),
      isRequired: form.isRequired,
      isActive: form.isActive,
      displayOrder: orderNum,
    };

    setSaving(true);
    try {
      if (editingTask) {
        const res = await api.placementReadiness.updateControlTask(editingTask.id, payload);
        toast.success(res.message || 'Placement readiness task updated.');
      } else {
        const res = await api.placementReadiness.createControlTask(payload);
        toast.success(res.message || 'Placement readiness task created.');
      }
      setIsFormOpen(false);
      await loadData();
    } catch (err: any) {
      const msg = err instanceof ApiError ? err.message : 'Unable to save placement readiness task.';
      setFormError(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (task: PlacementControlTask) => {
    if (!task.canManage || task.isArchived || togglingId) return;
    setTogglingId(task.id);
    try {
      const res = await api.placementReadiness.toggleControlTaskStatus(task.id, !task.isActive);
      toast.success(res.message || (task.isActive ? 'Task deactivated.' : 'Task activated.'));
      await loadData();
    } catch (err: any) {
      toast.error(err instanceof ApiError ? err.message : 'Failed to update task status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleMove = async (task: PlacementControlTask, direction: 'up' | 'down') => {
    if (reordering || !task.canManage || task.isArchived) return;
    const manageable = tasks.filter((t) => !t.isArchived && t.canManage);
    const pos = manageable.findIndex((t) => t.id === task.id);
    if (pos < 0) return;
    const swapPos = direction === 'up' ? pos - 1 : pos + 1;
    if (swapPos < 0 || swapPos >= manageable.length) return;

    const current = manageable[pos];
    const neighbor = manageable[swapPos];

    const firstOrder =
      current.displayOrder === neighbor.displayOrder
        ? direction === 'up'
          ? Math.max(1, neighbor.displayOrder)
          : neighbor.displayOrder + 1
        : neighbor.displayOrder;
    const secondOrder =
      current.displayOrder === neighbor.displayOrder
        ? direction === 'up'
          ? firstOrder + 1
          : Math.max(1, current.displayOrder)
        : current.displayOrder;

    setReordering(true);
    try {
      await api.placementReadiness.reorderControlTasks([
        { taskId: current.id, displayOrder: firstOrder },
        { taskId: neighbor.id, displayOrder: secondOrder },
      ]);
      toast.success('Task order updated.');
      await loadData();
    } catch (err: any) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to reorder tasks.');
    } finally {
      setReordering(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await api.placementReadiness.deleteControlTask(deleteTarget.id);
      toast.success(
        res.message ||
          (res.data?.archived
            ? 'Task archived and historical student completions preserved.'
            : 'Task deleted.')
      );
      setDeleteTarget(null);
      await loadData();
    } catch (err: any) {
      toast.error(err instanceof ApiError ? err.message : 'Unable to delete task.');
    } finally {
      setDeleting(false);
    }
  };

  const manageableIds = useMemo(
    () => tasks.filter((t) => !t.isArchived && t.canManage).map((t) => t.id),
    [tasks]
  );

  const toInspectTarget = (sub: PlacementVerificationSubmissionItem): PlacementEvidenceInspectTarget => ({
    studentId: sub.studentId,
    taskId: sub.taskId,
    studentName: sub.student.fullName,
    registerNumber: sub.student.registerNumber,
    departmentName: sub.student.departmentName,
    yearLabel: sub.student.yearLabel,
    taskTitle: sub.task.title,
    evidenceTypeLabel: sub.task.evidenceTypeLabel,
    verificationStatus: sub.verificationStatus,
    verificationStatusLabel: sub.verificationStatusLabel,
    submissionStatusLabel: sub.submissionStatusLabel,
    submittedAt: sub.submittedAt,
    verifiedAt: sub.verifiedAt,
    verifiedByName: sub.verifiedByName,
    verifiedByRole: sub.verifiedByRole,
    rejectedAt: sub.rejectedAt,
    rejectedByName: sub.rejectedByName,
    reviewerRemarks: sub.reviewerRemarks,
    studentRemarks: sub.studentRemarks,
    evidenceItems: sub.evidenceItems,
    submissionHistory: sub.submissionHistory,
  });

  return (
    <div className="dashboard prc-page">
      <PageHeader
        eyebrow={
          canManageAllDepts
            ? 'Institutional Placement Readiness Management'
            : 'Department Placement Readiness Management'
        }
        title="Placement Readiness Control"
        subtitle={
          canManageAllDepts
            ? 'Configure institution-wide and department placement tasks with evidence rules, and verify student evidence submissions.'
            : 'Configure authorized department placement tasks with evidence requirements and verify your department’s student submissions.'
        }
        actions={
          <div className="prc-header-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                void (activeSection === 'TASKS' ? loadData() : Promise.all([loadData(), loadVerificationData()]))
              }
              disabled={loading || verLoading}
            >
              <RefreshCw
                size={14}
                className={loading || verLoading ? 'spin' : ''}
                aria-hidden="true"
              />
              Refresh
            </button>
            {canManageTasks && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={openCreateModal}
                disabled={!canManageAllDepts && (!meta || meta.departments.length === 0)}
              >
                <Plus size={15} aria-hidden="true" />
                Add New Task
              </button>
            )}
          </div>
        }
      />

      {/* ── Top Workspace Switcher: Tasks Catalogue vs Verification Queue ─── */}
      <div className="prc-section-switcher" role="tablist" aria-label="Placement Readiness Control sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'TASKS'}
          className={`prc-tab-btn${activeSection === 'TASKS' ? ' active' : ''}`}
          onClick={() => setActiveSection('TASKS')}
        >
          <SlidersHorizontal size={14} aria-hidden="true" /> Task Catalogue ({summary.totalTasks})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeSection === 'VERIFICATION'}
          className={`prc-tab-btn${activeSection === 'VERIFICATION' ? ' active' : ''}`}
          onClick={() => setActiveSection('VERIFICATION')}
        >
          <ShieldCheck size={14} aria-hidden="true" /> Placement Readiness Verification
          {summary.pendingVerificationSubmissions > 0 && (
            <span className="prc-tab-count">{summary.pendingVerificationSubmissions} pending</span>
          )}
        </button>
      </div>

      {/* ── 5 KPI Summary Cards ───────────────────────────────────────────── */}
      <section className="prc-summary-grid" aria-label="Placement readiness control summary">
        <div className="pr-tile pr-tile--total">
          <span className="pr-tile-icon" aria-hidden="true">
            <Layers size={15} />
          </span>
          <span className="pr-tile-value">{summary.totalTasks}</span>
          <span className="pr-tile-label">Total Tasks</span>
          <span className="pr-tile-foot">
            {summary.requiredTasks} required · {summary.optionalTasks} optional
          </span>
        </div>

        <div className="pr-tile pr-tile--done">
          <span className="pr-tile-icon" aria-hidden="true">
            <Power size={15} />
          </span>
          <span className="pr-tile-value">{summary.activeTasks}</span>
          <span className="pr-tile-label">Active Tasks</span>
          <span className="pr-tile-foot">Visible to applicable students</span>
        </div>

        <div className="pr-tile pr-tile--neutral">
          <span className="pr-tile-icon" aria-hidden="true">
            <PauseCircle size={15} />
          </span>
          <span className="pr-tile-value">{summary.inactiveTasks}</span>
          <span className="pr-tile-label">Inactive Tasks</span>
          <span className="pr-tile-foot">
            {summary.archivedTasks > 0
              ? `${summary.archivedTasks} archived with history`
              : 'Paused from student view'}
          </span>
        </div>

        <div className="pr-tile pr-tile--done">
          <span className="pr-tile-icon" aria-hidden="true">
            <CheckCircle2 size={15} />
          </span>
          <span className="pr-tile-value">{summary.completedTasks}</span>
          <span className="pr-tile-label">Completed Tasks</span>
          <span className="pr-tile-foot">
            Verified across {summary.scopedStudents} student(s)
          </span>
        </div>

        <div className="pr-tile pr-tile--progress">
          <span className="pr-tile-icon" aria-hidden="true">
            <Clock size={15} />
          </span>
          <span className="pr-tile-value">{summary.pendingVerificationSubmissions}</span>
          <span className="pr-tile-label">Pending Verification</span>
          <span className="pr-tile-foot">
            {summary.rejectedSubmissions > 0
              ? `${summary.rejectedSubmissions} rejected awaiting resubmit`
              : `${summary.pendingTasks} remaining student slots`}
          </span>
        </div>
      </section>

      {activeSection === 'TASKS' && (
        <>
      {/* ── Filters Toolbar ────────────────────────────────────────────────── */}
      <section className="card prc-filters-card" aria-label="Task filters">
        <div className="prc-filters-row">
          <label className="ew-search prc-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              className="ew-input"
              placeholder="Search task title, description, or category…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Search placement readiness tasks"
            />
          </label>

          <select
            className="ew-select"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            aria-label="Filter by academic year"
          >
            <option value="ALL">All Academic Year Scopes</option>
            {(meta?.academicYears || []).map((y) => (
              <option key={y.value} value={y.value}>
                {y.label}
              </option>
            ))}
          </select>

          <select
            className="ew-select"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            aria-label="Filter by department"
          >
            <option value="">All Visible Scopes</option>
            <option value="ALL">All Departments (Global)</option>
            {(meta?.departments || []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.code ? `${d.code} — ${d.name}` : d.name}
              </option>
            ))}
          </select>

          <select
            className="ew-select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="ALL">All Categories</option>
            {categoryChoices.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            className="ew-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by task status"
          >
            <option value="ALL">Active & Inactive</option>
            <option value="ACTIVE">Active Only</option>
            <option value="INACTIVE">Inactive Only</option>
            <option value="ARCHIVED">Archived History</option>
          </select>
        </div>
      </section>

      {error && (
        <div className="ew-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void loadData()}>
            Retry
          </button>
        </div>
      )}

      {loading && tasks.length === 0 && !error && <DashboardSkeleton />}

      {!loading && !error && tasks.length === 0 && (
        <EmptyState
          icon={<Layers size={28} />}
          title="No placement readiness tasks match these filters"
          description="Adjust the active filters or add a new placement readiness task."
          action={
            <button type="button" className="btn btn-primary btn-sm" onClick={openCreateModal}>
              <Plus size={14} /> Add New Task
            </button>
          }
        />
      )}

      {/* ── Task Management Table ─────────────────────────────────────────── */}
      {!error && tasks.length > 0 && (
        <div className="card prc-table-card">
          <div className="table-responsive">
            <table className="table prc-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Task Details</th>
                  <th>Category</th>
                  <th>Evidence Requirement</th>
                  <th>Academic Year</th>
                  <th>Department</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>Verified Students</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => {
                  const manageIdx = manageableIds.indexOf(task.id);
                  const canMoveUp = task.canManage && !task.isArchived && manageIdx > 0;
                  const canMoveDown =
                    task.canManage && !task.isArchived && manageIdx >= 0 && manageIdx < manageableIds.length - 1;

                  return (
                    <tr key={task.id} className={task.isArchived ? 'prc-row-archived' : undefined}>
                      <td className="prc-col-order">
                        <div className="prc-order-cell">
                          <span className="prc-order-badge">{task.displayOrder}</span>
                          {task.canManage && !task.isArchived && (
                            <div className="prc-order-arrows">
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                disabled={!canMoveUp || reordering}
                                onClick={() => void handleMove(task, 'up')}
                                aria-label={`Move ${task.title} up`}
                                title="Move up"
                              >
                                <ArrowUp size={13} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                disabled={!canMoveDown || reordering}
                                onClick={() => void handleMove(task, 'down')}
                                aria-label={`Move ${task.title} down`}
                                title="Move down"
                              >
                                <ArrowDown size={13} />
                              </button>
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="prc-col-title">
                        <div className="prc-title-block">
                          <div className="prc-title-line">
                            <strong>{task.title}</strong>
                            {task.isArchived && (
                              <span className="pr-chip ew-chip-neutral">
                                <Archive size={11} aria-hidden="true" /> Archived
                              </span>
                            )}
                            {!task.canManage && !task.isArchived && (
                              <span
                                className="pr-chip ew-chip-neutral"
                                title="Institution-wide task managed by Admin / Principal"
                              >
                                <Lock size={11} aria-hidden="true" /> Institutional
                              </span>
                            )}
                          </div>
                          {task.description && <p className="prc-task-desc">{task.description}</p>}
                        </div>
                      </td>

                      <td>
                        <span className="prc-cat-pill">{task.category}</span>
                      </td>

                      <td>
                        <div className="prc-completion-cell">
                          <span className="pr-chip ew-chip-neutral">{task.evidenceTypeLabel}</span>
                          {task.urlValidationRule &&
                            task.urlValidationRule !== 'ANY_URL' &&
                            task.evidenceType !== 'PDF_UPLOAD' && (
                              <span className="prc-completion-sub">
                                {task.urlValidationRuleLabel}
                              </span>
                            )}
                        </div>
                      </td>

                      <td>
                        <span className="pr-chip ew-status-progress">{task.academicYearLabel}</span>
                      </td>

                      <td>
                        <span className="prc-dept-label">
                          {task.departmentScope === 'ALL'
                            ? 'All Departments'
                            : task.departmentCode
                              ? `${task.departmentCode} — ${task.departmentName}`
                              : task.departmentName}
                        </span>
                      </td>

                      <td>
                        <span
                          className={`pr-chip ${
                            task.isRequired ? 'ew-status-open' : 'ew-chip-neutral'
                          }`}
                        >
                          {task.isRequired ? 'Required' : 'Optional'}
                        </span>
                      </td>

                      <td>
                        {task.isArchived ? (
                          <span className="pr-chip ew-chip-neutral">Archived</span>
                        ) : task.canManage ? (
                          <button
                            type="button"
                            className={`prc-status-toggle ${
                              task.isActive ? 'prc-status-toggle--active' : 'prc-status-toggle--inactive'
                            }`}
                            onClick={() => void handleToggleStatus(task)}
                            disabled={togglingId === task.id}
                            aria-label={`Toggle status for ${task.title}`}
                            title={task.isActive ? 'Click to deactivate' : 'Click to activate'}
                          >
                            {togglingId === task.id
                              ? 'Updating…'
                              : task.isActive
                                ? 'Active'
                                : 'Inactive'}
                          </button>
                        ) : (
                          <span
                            className={`pr-chip ${
                              task.isActive ? 'ew-status-resolved' : 'ew-chip-neutral'
                            }`}
                          >
                            {task.isActive ? 'Active' : 'Inactive'}
                          </span>
                        )}
                      </td>

                      <td>
                        <div className="prc-completion-cell">
                          <strong>
                            {task.completionStats.completedCount}
                            {task.isArchived
                              ? ' historical'
                              : ` / ${task.completionStats.applicableStudents}`}
                          </strong>
                          {!task.isArchived && task.completionStats.pendingVerificationCount > 0 && (
                            <span className="prc-completion-sub">
                              {task.completionStats.pendingVerificationCount} pending review
                            </span>
                          )}
                          {!task.isArchived &&
                            task.completionStats.pendingVerificationCount === 0 &&
                            task.completionStats.applicableStudents > 0 && (
                              <span className="prc-completion-sub">
                                {task.completionStats.pendingCount} remaining
                              </span>
                            )}
                        </div>
                      </td>

                      <td>
                        {task.canManage && !task.isArchived ? (
                          <div className="prc-row-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              onClick={() => openEditModal(task)}
                              aria-label={`Edit ${task.title}`}
                            >
                              <Pencil size={13} aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-xs"
                              onClick={() => setDeleteTarget(task)}
                              aria-label={`Delete ${task.title}`}
                            >
                              <Trash2 size={13} aria-hidden="true" />
                              Delete
                            </button>
                          </div>
                        ) : (
                          <span className="prc-readonly-note">
                            {task.isArchived ? 'Archived' : 'Read-only'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* ── Placement Readiness Verification Section (ADMIN, PRINCIPAL, HOD) ── */}
      {activeSection === 'VERIFICATION' && (
        <section className="prc-verification-section" aria-label="Placement Readiness Verification Queue">
          <div className="prc-ver-toolbar card prc-filters-card">
            <div className="prc-status-tabs" role="tablist" aria-label="Filter submissions by verification status">
              {(
                [
                  ['ALL', `All (${verData?.summary.totalSubmissions ?? 0})`],
                  ['PENDING_VERIFICATION', `Pending Verification (${verData?.summary.pendingVerification ?? 0})`],
                  ['VERIFIED', `Verified (${verData?.summary.verified ?? 0})`],
                  ['REJECTED', `Rejected (${verData?.summary.rejected ?? 0})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={verStatusFilter === key}
                  className={`prc-tab-btn${verStatusFilter === key ? ' active' : ''}`}
                  onClick={() => {
                    setVerStatusFilter(key);
                    setVerPage(1);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="prc-filters-row" style={{ marginTop: '0.75rem' }}>
              <label className="ew-search prc-search">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  className="ew-input"
                  placeholder="Search student name, register number, or task…"
                  value={verSearchInput}
                  onChange={(e) => setVerSearchInput(e.target.value)}
                  aria-label="Search verification submissions"
                />
              </label>

              <select
                className="ew-select"
                value={verYearFilter}
                onChange={(e) => {
                  setVerYearFilter(e.target.value);
                  setVerPage(1);
                }}
                aria-label="Filter submissions by academic year"
              >
                <option value="ALL">All Academic Years</option>
                {(verData?.filters.academicYears || []).map((y) => (
                  <option key={y.value} value={y.value}>
                    {y.label}
                  </option>
                ))}
              </select>

              <select
                className="ew-select"
                value={verDeptFilter}
                onChange={(e) => {
                  setVerDeptFilter(e.target.value);
                  setVerPage(1);
                }}
                aria-label="Filter submissions by department"
              >
                <option value="ALL">
                  {canManageAllDepts ? 'All Departments' : 'Authorized Department(s)'}
                </option>
                {(verData?.filters.departments || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code ? `${d.code} — ${d.name}` : d.name}
                  </option>
                ))}
              </select>

              <select
                className="ew-select"
                value={verTaskFilter}
                onChange={(e) => {
                  setVerTaskFilter(e.target.value);
                  setVerPage(1);
                }}
                aria-label="Filter submissions by task"
              >
                <option value="ALL">All Tasks</option>
                {(verData?.filters.tasks || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {verError && (
            <div className="ew-error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{verError}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadVerificationData()}
              >
                Retry
              </button>
            </div>
          )}

          {verLoading && !verData && !verError && <DashboardSkeleton />}

          {!verLoading && !verError && (verData?.submissions.length ?? 0) === 0 && (
            <EmptyState
              icon={<FileCheck size={28} />}
              title="No placement evidence submissions match these filters"
              description="Student PDF and URL evidence submissions for review will appear here once submitted."
            />
          )}

          {!verError && verData && verData.submissions.length > 0 && (
            <>
              <div className="card prc-table-card">
                <div className="table-responsive">
                  <table className="table prc-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Task & Evidence Type</th>
                        <th>Submission</th>
                        <th>Verification Status</th>
                        <th>Reviewer Remarks</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {verData.submissions.map((sub) => (
                        <tr key={sub.submissionKey}>
                          <td>
                            <div className="prc-title-block">
                              <strong>{sub.student.fullName}</strong>
                              <span className="prc-completion-sub">
                                {sub.student.registerNumber}
                                {sub.student.departmentCode ? ` · ${sub.student.departmentCode}` : ''}
                                {sub.student.yearLabel ? ` · ${sub.student.yearLabel}` : ''}
                                {sub.student.section ? ` (${sub.student.section})` : ''}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div className="prc-title-block">
                              <strong>{sub.task.title}</strong>
                              <div className="prc-title-line">
                                <span className="pr-chip ew-chip-neutral">
                                  {sub.task.evidenceTypeLabel}
                                </span>
                                <span className="prc-completion-sub">
                                  {sub.evidenceItems.length} item(s)
                                </span>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div className="prc-completion-cell">
                              <span>{sub.submissionStatusLabel}</span>
                              {sub.submittedAt && (
                                <span className="prc-completion-sub">
                                  {new Date(sub.submittedAt).toLocaleString()}
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <div className="prc-completion-cell">
                              <span
                                className={`pr-chip ${verificationStatusChipClass(
                                  sub.verificationStatus
                                )}`}
                              >
                                {verificationStatusIcon(sub.verificationStatus)}{' '}
                                {sub.verificationStatusLabel}
                              </span>
                              {sub.verifiedByName && sub.verificationStatus === 'VERIFIED' && (
                                <span className="prc-completion-sub">
                                  by {sub.verifiedByName}
                                </span>
                              )}
                              {sub.rejectedByName && sub.verificationStatus === 'REJECTED' && (
                                <span className="prc-completion-sub">
                                  by {sub.rejectedByName}
                                </span>
                              )}
                            </div>
                          </td>
                          <td>
                            <span className="prc-completion-sub">
                              {sub.reviewerRemarks || '—'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`btn btn-xs ${
                                sub.verificationStatus === 'PENDING_VERIFICATION'
                                  ? 'btn-primary'
                                  : 'btn-secondary'
                              }`}
                              onClick={() => setInspectSubmission(toInspectTarget(sub))}
                            >
                              {canVerifySubmissions &&
                              sub.verificationStatus === 'PENDING_VERIFICATION'
                                ? 'Inspect & Verify'
                                : 'View Evidence'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {verData.pagination.pages > 1 && (
                <div className="ew-pagination">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={verData.pagination.page <= 1}
                    onClick={() => setVerPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft size={14} /> Prev
                  </button>
                  <span>
                    Page {verData.pagination.page} of {verData.pagination.pages} ·{' '}
                    {verData.pagination.total} submission(s)
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!verData.pagination.hasMore}
                    onClick={() => setVerPage((p) => p + 1)}
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* ── Add / Edit Task Modal ─────────────────────────────────────────── */}
      <Modal
        isOpen={isFormOpen}
        onClose={() => !saving && setIsFormOpen(false)}
        title={editingTask ? 'Edit Placement Readiness Task' : 'Add Placement Readiness Task'}
        maxWidth="660px"
        onSubmit={handleSaveTask}
        footer={
          <div className="prc-modal-footer">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setIsFormOpen(false)}
              disabled={saving}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? 'Saving…' : editingTask ? 'Save Changes' : 'Create Task'}
            </button>
          </div>
        }
      >
        <div className="prc-form-grid">
          {formError && (
            <div className="ew-error prc-form-alert" role="alert">
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <label className="prc-form-field prc-form-field--full">
            <span>Task Title *</span>
            <input
              type="text"
              className="form-control"
              required
              maxLength={120}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Resume / CV Preparation"
            />
          </label>

          <label className="prc-form-field prc-form-field--full">
            <span>Task Description *</span>
            <textarea
              className="form-control"
              required
              rows={3}
              maxLength={1000}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Describe what students should complete and any expected evidence or review…"
            />
          </label>

          <label className="prc-form-field">
            <span>Academic Year *</span>
            <select
              className="form-control"
              value={form.academicYear}
              onChange={(e) =>
                setForm((f) => ({ ...f, academicYear: e.target.value as PlacementTaskAcademicYear }))
              }
            >
              {(meta?.academicYears || [
                { value: 'ALL_YEARS', label: 'All Years' },
                { value: 'FIRST_YEAR', label: 'First Year' },
                { value: 'SECOND_YEAR', label: 'Second Year' },
                { value: 'THIRD_YEAR', label: 'Third Year' },
                { value: 'FINAL_YEAR', label: 'Final Year' },
              ]).map((y) => (
                <option key={y.value} value={y.value}>
                  {y.label}
                </option>
              ))}
            </select>
          </label>

          <label className="prc-form-field">
            <span>Department Scope *</span>
            {canManageAllDepts ? (
              <select
                className="form-control"
                value={form.departmentScope === 'ALL' ? 'ALL' : form.departmentId}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === 'ALL') {
                    setForm((f) => ({ ...f, departmentScope: 'ALL', departmentId: '' }));
                  } else {
                    setForm((f) => ({ ...f, departmentScope: 'DEPARTMENT', departmentId: val }));
                  }
                }}
              >
                <option value="ALL">All Departments</option>
                {(meta?.departments || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code ? `${d.code} — ${d.name}` : d.name}
                  </option>
                ))}
              </select>
            ) : (
              <select
                className="form-control"
                value={form.departmentId}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    departmentScope: 'DEPARTMENT',
                    departmentId: e.target.value,
                  }))
                }
              >
                {(meta?.departments || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code ? `${d.code} — ${d.name}` : d.name}
                  </option>
                ))}
              </select>
            )}
          </label>

          <label className="prc-form-field">
            <span>Task Category *</span>
            <select
              className="form-control"
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
            >
              {categoryChoices.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value={CUSTOM_CATEGORY_VALUE}>+ Custom Category…</option>
            </select>
          </label>

          {form.category === CUSTOM_CATEGORY_VALUE && (
            <label className="prc-form-field">
              <span>Custom Category Name *</span>
              <input
                type="text"
                className="form-control"
                required
                maxLength={60}
                value={form.customCategory}
                onChange={(e) => setForm((f) => ({ ...f, customCategory: e.target.value }))}
                placeholder="e.g. Cloud & DevOps"
              />
            </label>
          )}

          <label className="prc-form-field">
            <span>Evidence Type *</span>
            <select
              className="form-control"
              value={form.evidenceType}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  evidenceType: e.target.value as PlacementEvidenceType,
                }))
              }
            >
              {(meta?.evidenceTypes || [
                { value: 'PDF_UPLOAD', label: 'PDF Upload' },
                { value: 'EXTERNAL_URL', label: 'External URL' },
                { value: 'PDF_OR_URL', label: 'PDF Upload OR External URL' },
                { value: 'MULTIPLE', label: 'Multiple Evidence Items' },
              ]).map((et) => (
                <option key={et.value} value={et.value}>
                  {et.label}
                </option>
              ))}
            </select>
          </label>

          {form.evidenceType !== 'PDF_UPLOAD' && (
            <label className="prc-form-field">
              <span>URL Validation Rule</span>
              <select
                className="form-control"
                value={form.urlValidationRule}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    urlValidationRule: e.target.value as PlacementUrlRule,
                  }))
                }
              >
                {(meta?.urlValidationRules || [
                  { value: 'ANY_URL', label: 'Any Valid HTTP/HTTPS URL' },
                  { value: 'LINKEDIN', label: 'LinkedIn Domain (linkedin.com)' },
                  { value: 'GOOGLE_DRIVE', label: 'Google Drive Domain (drive.google.com)' },
                  { value: 'GITHUB', label: 'GitHub Domain (github.com)' },
                ]).map((rule) => (
                  <option key={rule.value} value={rule.value}>
                    {rule.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="prc-form-field prc-form-field--full">
            <span>Evidence Submission Instructions (Optional)</span>
            <input
              type="text"
              className="form-control"
              maxLength={400}
              value={form.evidenceInstructions}
              onChange={(e) => setForm((f) => ({ ...f, evidenceInstructions: e.target.value }))}
              placeholder="e.g. Upload your PDF certificate or submit your public Google Drive link"
            />
          </label>

          <label className="prc-form-field">
            <span>Requirement Type</span>
            <select
              className="form-control"
              value={form.isRequired ? 'REQUIRED' : 'OPTIONAL'}
              onChange={(e) =>
                setForm((f) => ({ ...f, isRequired: e.target.value === 'REQUIRED' }))
              }
            >
              <option value="REQUIRED">Required</option>
              <option value="OPTIONAL">Optional</option>
            </select>
          </label>

          <label className="prc-form-field">
            <span>Status</span>
            <select
              className="form-control"
              value={form.isActive ? 'ACTIVE' : 'INACTIVE'}
              onChange={(e) =>
                setForm((f) => ({ ...f, isActive: e.target.value === 'ACTIVE' }))
              }
            >
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </label>

          <label className="prc-form-field">
            <span>Display Order *</span>
            <input
              type="number"
              min={1}
              max={10000}
              required
              className="form-control"
              value={form.displayOrder}
              onChange={(e) => setForm((f) => ({ ...f, displayOrder: e.target.value }))}
            />
          </label>
        </div>
      </Modal>

      {/* ── Delete / Archive Confirmation Modal ───────────────────────────── */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        title={
          deleteTarget &&
          deleteTarget.completionStats.completedCount +
            deleteTarget.completionStats.pendingVerificationCount +
            deleteTarget.completionStats.rejectedCount >
            0
            ? 'Archive Placement Readiness Task'
            : 'Delete Placement Readiness Task'
        }
        maxWidth="480px"
        footer={
          <div className="prc-modal-footer">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => void handleConfirmDelete()}
              disabled={deleting}
            >
              {deleting
                ? 'Processing…'
                : deleteTarget &&
                    deleteTarget.completionStats.completedCount +
                      deleteTarget.completionStats.pendingVerificationCount +
                      deleteTarget.completionStats.rejectedCount >
                      0
                  ? 'Archive Task & Keep History'
                  : 'Confirm Delete'}
            </button>
          </div>
        }
      >
        {deleteTarget && (
          <div className="prc-delete-confirm">
            <p>
              Are you sure you want to remove <strong>{deleteTarget.title}</strong>?
            </p>
            {deleteTarget.completionStats.completedCount +
              deleteTarget.completionStats.pendingVerificationCount +
              deleteTarget.completionStats.rejectedCount >
            0 ? (
              <p className="prc-archive-note">
                This task already has student submission/verification records. It will be
                soft-archived so historical student evidence and verification records remain intact.
              </p>
            ) : (
              <p className="prc-archive-note">
                No historical student completion records depend on this task. It will be removed
                immediately from the catalogue.
              </p>
            )}
          </div>
        )}
      </Modal>

      {/* ── Evidence Inspection & Verification Decision Modal ─────────────── */}
      <PlacementEvidencePreviewModal
        target={inspectSubmission}
        onClose={() => setInspectSubmission(null)}
        canReview={canVerifySubmissions}
        onReviewed={async () => {
          await Promise.all([loadData(), loadVerificationData()]);
        }}
        onError={(m) => toast.error(m)}
        onSuccess={(m) => toast.success(m)}
      />
    </div>
  );
};

export default PlacementReadinessControlView;
