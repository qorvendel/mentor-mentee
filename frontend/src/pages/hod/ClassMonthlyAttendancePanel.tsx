import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle,
  Download,
  Filter,
  Loader2,
  RefreshCw,
  Search,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { api, type MonthlyAttendanceRecord, type ClassAttendanceRecordsResponse } from '../../api/client';
import type { ClassInfo } from './ClassManagementClassCard';
import { BulkAttendanceUploadModal } from './BulkAttendanceUploadModal';
import { useToast } from '../../context/ToastContext';
import { ExportDropdown } from '../../components/common/ExportDropdown';

interface ClassMonthlyAttendancePanelProps {
  selectedClass: ClassInfo;
}

export const ClassMonthlyAttendancePanel: React.FC<ClassMonthlyAttendancePanelProps> = ({
  selectedClass,
}) => {
  const toast = useToast();

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<ClassAttendanceRecordsResponse | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [availableMonths, setAvailableMonths] = useState<string[]>([]);
  const [filterLowOnly, setFilterLowOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [uploadModalOpen, setUploadModalOpen] = useState(false);

  // Load available months
  const loadMonths = useCallback(async () => {
    try {
      const res = await api.hod.attendance.getMonths({
        year: selectedClass.year,
        section: selectedClass.section,
      });
      const months = res.data || [];
      setAvailableMonths(months);
      if (months.length > 0 && !selectedMonth) {
        setSelectedMonth(months[0]);
      }
    } catch (err: any) {
      console.error('Failed to load attendance months:', err);
    }
  }, [selectedClass.year, selectedClass.section, selectedMonth]);

  // Load records for selected month
  const loadRecords = useCallback(async (monthToLoad?: string) => {
    setLoading(true);
    try {
      const res = await api.hod.attendance.getRecords({
        year: selectedClass.year,
        section: selectedClass.section,
        academicYear: selectedClass.academicYear || undefined,
        month: monthToLoad || selectedMonth || undefined,
      });
      setData(res.data);
      if (res.data?.month && !selectedMonth) {
        setSelectedMonth(res.data.month);
      }
      if (res.data?.availableMonths) {
        setAvailableMonths(res.data.availableMonths);
      }
    } catch (err: any) {
      console.error('Failed to load class attendance records:', err);
      toast.error('Failed to load attendance records: ' + (err.message || 'Unknown error'));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [selectedClass.year, selectedClass.section, selectedClass.academicYear, selectedMonth, toast]);

  useEffect(() => {
    loadMonths();
  }, [loadMonths]);

  useEffect(() => {
    loadRecords(selectedMonth);
  }, [selectedMonth, loadRecords]);

  const handleExportAttendance = async (format: 'xlsx' | 'csv' | 'pdf') => {
    try {
      await api.hod.attendance.exportClassAttendance({
        year: selectedClass.year,
        section: selectedClass.section,
        academicYear: selectedClass.academicYear,
        month: selectedMonth || undefined,
        format,
      });
      toast.success(`Attendance export (${format.toUpperCase()}) downloaded.`);
    } catch (err: any) {
      toast.error('Failed to export attendance: ' + (err.message || 'Unknown error'));
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      await api.hod.attendance.downloadTemplate({
        year: selectedClass.year,
        section: selectedClass.section,
        academicYear: selectedClass.academicYear,
        month: selectedMonth,
      });
      toast.success('Attendance template downloaded.');
    } catch (err: any) {
      toast.error('Failed to download template: ' + (err.message || 'Unknown error'));
    }
  };

  const handleMonthChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newMonth = e.target.value;
    setSelectedMonth(newMonth);
  };

  const filteredRecords = useMemo(() => {
    if (!data?.records) return [];
    let list = data.records;

    if (filterLowOnly) {
      list = list.filter((r) => r.isLowAttendance === true);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (r) =>
          (r.registerNumber && r.registerNumber.toLowerCase().includes(q)) ||
          (r.studentName && r.studentName.toLowerCase().includes(q))
      );
    }

    return list;
  }, [data, filterLowOnly, searchQuery]);

  const totalRecorded = data?.recordedStudents ?? 0;
  const avgPercentage = data?.averagePercentage ?? 0;
  const lowCount = data?.lowAttendanceCount ?? 0;
  const normalCount = data?.normalAttendanceCount ?? 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      {/* Top Header Card */}
      <div className="card" style={{ padding: '1.25rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: 'var(--color-navy-900)' }}>
              Monthly Attendance — Year {selectedClass.year} Section {selectedClass.section}
            </h3>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.85rem', color: 'var(--color-slate-600)' }}>
              Excel-based monthly attendance management with automatic calculation and &lt;80% low attendance tracking.
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <ExportDropdown
              onExport={handleExportAttendance}
              label="Export Attendance"
            />
            <button
              className="btn btn-secondary"
              onClick={handleDownloadTemplate}
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
            >
              <Download size={15} /> Download Template
            </button>
            <button
              className="btn btn-gold"
              onClick={() => setUploadModalOpen(true)}
              style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem' }}
            >
              <Upload size={15} /> Upload Attendance (Bulk)
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => {
                loadMonths();
                loadRecords(selectedMonth);
              }}
              title="Refresh attendance records"
              style={{ padding: '0.5rem', display: 'flex', alignItems: 'center' }}
            >
              <RefreshCw size={15} className={loading ? 'spin' : ''} />
            </button>
          </div>
        </div>

        {/* Month Selector Bar */}
        <div
          style={{
            marginTop: '1.25rem',
            paddingTop: '1rem',
            borderTop: '1px solid var(--color-slate-200)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--color-slate-700)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <Calendar size={16} /> Attendance Period:
            </span>
            {availableMonths.length > 0 ? (
              <select
                className="form-control"
                style={{ width: 'auto', minWidth: '180px', fontWeight: 600, fontSize: '0.85rem' }}
                value={selectedMonth}
                onChange={handleMonthChange}
                disabled={loading}
              >
                {availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {m} {m === availableMonths[0] ? '(Latest)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <span className="badge badge-warning" style={{ fontSize: '0.8rem' }}>
                No attendance uploaded yet
              </span>
            )}
          </div>

          {availableMonths.length > 0 && (
            <div style={{ fontSize: '0.8rem', color: 'var(--color-slate-500)' }}>
              Showing {availableMonths.length} recorded month{availableMonths.length === 1 ? '' : 's'} on file
            </div>
          )}
        </div>
      </div>

      {/* KPI Stat Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: '1rem' }}>
        <div
          className="card"
          style={{
            padding: '1.15rem',
            borderLeft: '4px solid var(--color-navy-600)',
            background: 'var(--surface)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-slate-600)' }}>
              Total Students
            </span>
            <Users size={18} style={{ color: 'var(--color-navy-600)' }} />
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--color-navy-900)', marginTop: '0.35rem' }}>
            {totalRecorded}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)', marginTop: '0.2rem' }}>
            Cohort: {selectedClass.studentCount} students
          </div>
        </div>

        <div
          className="card"
          style={{
            padding: '1.15rem',
            borderLeft: `4px solid ${avgPercentage >= 80 ? '#059669' : '#D97706'}`,
            background: 'var(--surface)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-slate-600)' }}>
              Average Attendance
            </span>
            <CheckCircle size={18} style={{ color: avgPercentage >= 80 ? '#059669' : '#D97706' }} />
          </div>
          <div
            style={{
              fontSize: '1.65rem',
              fontWeight: 800,
              color: avgPercentage >= 80 ? '#059669' : '#D97706',
              marginTop: '0.35rem',
            }}
          >
            {avgPercentage.toFixed(1)}%
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)', marginTop: '0.2rem' }}>
            Target: ≥ 80% Institutional floor
          </div>
        </div>

        <div
          className="card"
          style={{
            padding: '1.15rem',
            borderLeft: '4px solid #DC2626',
            background: lowCount > 0 ? '#FEF2F2' : 'var(--surface)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#991B1B' }}>
              Low Attendance (&lt; 80%)
            </span>
            <AlertTriangle size={18} style={{ color: '#DC2626' }} />
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#DC2626', marginTop: '0.35rem' }}>
            {lowCount}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#B91C1C', marginTop: '0.2rem' }}>
            {totalRecorded > 0 ? `${((lowCount / totalRecorded) * 100).toFixed(1)}% of class` : '0% of class'}
          </div>
        </div>

        <div
          className="card"
          style={{
            padding: '1.15rem',
            borderLeft: '4px solid #059669',
            background: 'var(--surface)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#065F46' }}>
              Normal Attendance (≥ 80%)
            </span>
            <UserCheck size={18} style={{ color: '#059669' }} />
          </div>
          <div style={{ fontSize: '1.65rem', fontWeight: 800, color: '#059669', marginTop: '0.35rem' }}>
            {normalCount}
          </div>
          <div style={{ fontSize: '0.75rem', color: 'var(--color-slate-500)', marginTop: '0.2rem' }}>
            {totalRecorded > 0 ? `${((normalCount / totalRecorded) * 100).toFixed(1)}% compliant` : '0% compliant'}
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="card" style={{ padding: '1rem' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              className={`btn btn-sm ${!filterLowOnly ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setFilterLowOnly(false)}
            >
              All Students ({totalRecorded})
            </button>
            <button
              className={`btn btn-sm ${filterLowOnly ? 'btn-danger' : 'btn-secondary'}`}
              onClick={() => setFilterLowOnly(true)}
              style={filterLowOnly ? { backgroundColor: '#DC2626', color: '#FFF' } : {}}
            >
              Low Attendance Only (&lt; 80%) ({lowCount})
            </button>
          </div>

          <div style={{ position: 'relative', minWidth: '220px', maxWidth: '320px', flex: 1 }}>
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
              placeholder="Search by student name or register no..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ paddingLeft: '32px', fontSize: '0.85rem' }}
            />
          </div>
        </div>

        {/* Table of Records */}
        {loading ? (
          <div style={{ textAlign: 'center', padding: '3rem' }}>
            <Loader2 size={32} className="spin" style={{ color: 'var(--color-navy-600)', margin: '0 auto 0.75rem' }} />
            <div style={{ fontSize: '0.9rem', color: 'var(--color-slate-600)' }}>Loading class attendance records...</div>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '3rem 1.5rem', background: 'var(--surface-raised, #F8FAFC)', borderRadius: '8px', marginTop: '1rem' }}>
            {availableMonths.length === 0 ? (
              <>
                <Calendar size={40} style={{ color: 'var(--color-slate-400)', margin: '0 auto 0.75rem' }} />
                <h4 style={{ margin: '0 0 0.4rem', color: 'var(--text-primary)', fontWeight: 600 }}>No Attendance Records Yet</h4>
                <p style={{ margin: '0 0 1.25rem', color: 'var(--color-slate-500)', fontSize: '0.85rem' }}>
                  No monthly attendance records have been uploaded for Year {selectedClass.year} Section {selectedClass.section}.
                </p>
                <button className="btn btn-gold" onClick={() => setUploadModalOpen(true)}>
                  <Upload size={16} /> Upload First Month Attendance
                </button>
              </>
            ) : filterLowOnly ? (
              <>
                <CheckCircle size={40} style={{ color: '#059669', margin: '0 auto 0.75rem' }} />
                <h4 style={{ margin: '0 0 0.4rem', color: '#065F46', fontWeight: 600 }}>No Low Attendance Students</h4>
                <p style={{ margin: 0, color: 'var(--color-slate-500)', fontSize: '0.85rem' }}>
                  All {totalRecorded} recorded students maintain 80% or above attendance in {selectedMonth}.
                </p>
              </>
            ) : (
              <>
                <Search size={36} style={{ color: 'var(--color-slate-400)', margin: '0 auto 0.75rem' }} />
                <h4 style={{ margin: '0 0 0.4rem', color: 'var(--text-primary)', fontWeight: 600 }}>No Matching Students</h4>
                <p style={{ margin: 0, color: 'var(--color-slate-500)', fontSize: '0.85rem' }}>
                  No students matched your search query "{searchQuery}".
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="table-responsive" style={{ marginTop: '1rem' }}>
            <table className="table" style={{ fontSize: '0.85rem' }}>
              <thead>
                <tr>
                  <th style={{ width: '45px' }}>#</th>
                  <th>Register Number</th>
                  <th>Student Name</th>
                  <th style={{ textAlign: 'center' }}>Month</th>
                  <th style={{ textAlign: 'right' }}>Working Days</th>
                  <th style={{ textAlign: 'right' }}>Present Days</th>
                  <th style={{ textAlign: 'right' }}>Absent Days</th>
                  <th style={{ width: '180px' }}>Attendance %</th>
                  <th style={{ textAlign: 'center' }}>Category</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.map((r, idx) => (
                  <tr
                    key={r._id || idx}
                    style={{
                      backgroundColor: r.isLowAttendance ? '#FEF2F2' : undefined,
                    }}
                  >
                    <td style={{ color: 'var(--color-slate-500)', fontWeight: 500 }}>{idx + 1}</td>
                    <td style={{ fontWeight: 700, color: 'var(--color-navy-900)' }}>{r.registerNumber}</td>
                    <td style={{ fontWeight: 500 }}>{r.studentName || '—'}</td>
                    <td style={{ textAlign: 'center', color: 'var(--color-slate-600)', fontSize: '0.8rem' }}>{r.month}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>{r.workingDays}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600, color: '#047857' }}>{r.presentDays}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600, color: r.absentDays && r.absentDays > 4 ? '#B91C1C' : 'var(--text-primary)' }}>
                      {r.absentDays}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <div
                          style={{
                            flex: 1,
                            height: '7px',
                            background: 'var(--color-slate-200)',
                            borderRadius: '4px',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: `${Math.min(100, r.attendancePercentage)}%`,
                              height: '100%',
                              backgroundColor: r.isLowAttendance ? '#DC2626' : '#059669',
                              borderRadius: '4px',
                            }}
                          />
                        </div>
                        <span
                          style={{
                            fontWeight: 700,
                            minWidth: '46px',
                            textAlign: 'right',
                            color: r.isLowAttendance ? '#DC2626' : '#047857',
                          }}
                        >
                          {r.attendancePercentage.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {r.isLowAttendance ? (
                        <span
                          className="badge badge-danger"
                          style={{
                            backgroundColor: '#FEE2E2',
                            color: '#991B1B',
                            border: '1px solid #FCA5A5',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                          }}
                        >
                          <AlertTriangle size={12} /> Low Attendance (&lt; 80%)
                        </span>
                      ) : (
                        <span
                          className="badge badge-success"
                          style={{
                            backgroundColor: '#ECFDF5',
                            color: '#065F46',
                            border: '1px solid #A7F3D0',
                            fontWeight: 600,
                          }}
                        >
                          Normal (≥ 80%)
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Bulk Attendance Upload Modal */}
      <BulkAttendanceUploadModal
        isOpen={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        context={{
          year: selectedClass.year,
          section: selectedClass.section,
          academicYear: selectedClass.academicYear,
        }}
        onImported={() => {
          loadMonths();
          loadRecords();
        }}
      />
    </div>
  );
};

export default ClassMonthlyAttendancePanel;
