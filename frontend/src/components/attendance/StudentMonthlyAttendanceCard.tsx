import React, { useEffect, useState, useCallback } from 'react';
import { AlertTriangle, Calendar, CheckCircle2, Clock, Info, Loader2, RefreshCw } from 'lucide-react';
import { api, type MonthlyAttendanceRecord } from '../../api/client';

interface StudentMonthlyAttendanceCardProps {
  studentId: string;
  isStudentView?: boolean;
}

export const StudentMonthlyAttendanceCard: React.FC<StudentMonthlyAttendanceCardProps> = ({
  studentId,
  isStudentView = false,
}) => {
  const [records, setRecords] = useState<MonthlyAttendanceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAttendance = useCallback(async () => {
    if (!studentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.students.getMonthlyAttendance(studentId);
      setRecords(res.data?.records || []);
    } catch (err: any) {
      console.error('Failed to load student monthly attendance:', err);
      setError(err?.message || 'Failed to load attendance records.');
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => {
    loadAttendance();
  }, [loadAttendance]);

  const latest = records.length > 0 ? records[0] : null;

  return (
    <div
      className="card"
      style={{
        padding: '1.25rem',
        backgroundColor: 'var(--surface)',
        border: '1px solid var(--color-slate-200)',
        borderLeft: '5px solid var(--color-navy-600)',
        borderRadius: '10px',
        marginBottom: '1.5rem',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}
      >
        <div>
          <h3
            style={{
              fontSize: '1.05rem',
              fontWeight: 800,
              color: 'var(--heading, var(--color-navy-900))',
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
            }}
          >
            <Calendar size={18} style={{ color: 'var(--color-navy-600)' }} />
            Monthly Attendance History
          </h3>
          <p style={{ fontSize: '0.8rem', color: 'var(--color-slate-500)', margin: '4px 0 0 0' }}>
            {isStudentView
              ? 'Your month-wise attendance percentages recorded by the department. Floor requirement is 80%.'
              : 'Verified monthly attendance records and low attendance tracking for this mentee.'}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={loadAttendance}
          disabled={loading}
          style={{ display: 'flex', alignItems: 'center', gap: '5px' }}
        >
          <RefreshCw size={13} className={loading ? 'spin' : ''} /> Refresh
        </button>
      </div>

      {/* Error state */}
      {error && (
        <div className="alert alert-danger" style={{ fontSize: '0.8rem', padding: '0.75rem 1rem', marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {/* Loading state */}
      {loading && records.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '2rem' }}>
          <Loader2 size={24} className="spin" style={{ color: 'var(--color-navy-600)', margin: '0 auto 0.5rem' }} />
          <div style={{ fontSize: '0.85rem', color: 'var(--color-slate-500)' }}>Loading monthly attendance...</div>
        </div>
      ) : records.length === 0 ? (
        /* Empty state */
        <div
          style={{
            padding: '2rem 1.5rem',
            textAlign: 'center',
            background: 'var(--surface-raised, #F8FAFC)',
            borderRadius: '8px',
          }}
        >
          <Clock size={32} style={{ color: 'var(--color-slate-400)', margin: '0 auto 0.5rem' }} />
          <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9rem' }}>
            No Monthly Attendance Published Yet
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--color-slate-500)', marginTop: '0.25rem' }}>
            {isStudentView
              ? 'Your department has not uploaded monthly attendance records for the current session yet.'
              : 'No monthly attendance has been uploaded by the department for this student yet.'}
          </div>
        </div>
      ) : (
        /* Data View */
        <div>
          {/* Latest Month Quick Summary Banner */}
          {latest && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '1rem',
                padding: '0.85rem 1rem',
                backgroundColor: latest.isLowAttendance ? '#FEF2F2' : '#F0FDF4',
                border: `1px solid ${latest.isLowAttendance ? '#FECACA' : '#BBF7D0'}`,
                borderRadius: '8px',
                marginBottom: '1rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                {latest.isLowAttendance ? (
                  <AlertTriangle size={24} style={{ color: '#DC2626', flexShrink: 0 }} />
                ) : (
                  <CheckCircle2 size={24} style={{ color: '#059669', flexShrink: 0 }} />
                )}
                <div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--color-slate-600)' }}>
                    Latest Recorded Period: <strong>{latest.month}</strong>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: latest.isLowAttendance ? '#991B1B' : '#065F46', marginTop: '2px' }}>
                    {latest.isLowAttendance
                      ? 'Attendance is below the mandatory 80% institutional threshold.'
                      : 'Attendance meets institutional requirements (≥ 80%).'}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                {!isStudentView && latest.workingDays !== undefined && (
                  <div style={{ fontSize: '0.8rem', color: 'var(--color-slate-600)', textAlign: 'right' }}>
                    <div>Present: <strong>{latest.presentDays}</strong> / {latest.workingDays} days</div>
                    <div style={{ color: latest.absentDays && latest.absentDays > 4 ? '#B91C1C' : undefined }}>
                      Absent: {latest.absentDays} days
                    </div>
                  </div>
                )}
                <div style={{ textAlign: 'right' }}>
                  <div
                    style={{
                      fontSize: '1.4rem',
                      fontWeight: 800,
                      color: latest.isLowAttendance ? '#DC2626' : '#059669',
                    }}
                  >
                    {latest.attendancePercentage.toFixed(1)}%
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Month-wise Breakdown Table */}
          <div className="table-responsive">
            <table className="table" style={{ fontSize: '0.85rem', margin: 0 }}>
              <thead>
                <tr>
                  <th style={{ width: '45px' }}>#</th>
                  <th>Month</th>
                  <th>Academic Session</th>
                  {!isStudentView && <th style={{ textAlign: 'right' }}>Working Days</th>}
                  {!isStudentView && <th style={{ textAlign: 'right' }}>Present Days</th>}
                  {!isStudentView && <th style={{ textAlign: 'right' }}>Absent Days</th>}
                  <th style={{ width: '180px' }}>Attendance %</th>
                  <th style={{ textAlign: 'center' }}>Category</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r, idx) => (
                  <tr
                    key={r._id || idx}
                    style={{
                      backgroundColor: r.isLowAttendance ? '#FEF2F2' : undefined,
                    }}
                  >
                    <td style={{ color: 'var(--color-slate-500)', fontWeight: 500 }}>{idx + 1}</td>
                    <td style={{ fontWeight: 700, color: 'var(--color-navy-900)' }}>{r.month}</td>
                    <td style={{ color: 'var(--color-slate-600)' }}>{r.academicYear || '—'}</td>
                    {!isStudentView && <td style={{ textAlign: 'right', fontWeight: 600 }}>{r.workingDays}</td>}
                    {!isStudentView && <td style={{ textAlign: 'right', fontWeight: 600, color: '#047857' }}>{r.presentDays}</td>}
                    {!isStudentView && (
                      <td
                        style={{
                          textAlign: 'right',
                          fontWeight: 600,
                          color: r.absentDays && r.absentDays > 4 ? '#B91C1C' : undefined,
                        }}
                      >
                        {r.absentDays}
                      </td>
                    )}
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
        </div>
      )}
    </div>
  );
};

export default StudentMonthlyAttendanceCard;
