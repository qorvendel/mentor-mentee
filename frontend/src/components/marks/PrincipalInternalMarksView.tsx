import React, { useEffect, useState, useMemo } from 'react';
import { ClipboardList, Search, Lock, RefreshCw, Filter } from 'lucide-react';
import { api } from '../../api/client';
import { PageHeader } from '../common/PageHeader';

export const PrincipalInternalMarksView: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [marks, setMarks] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSemester, setSelectedSemester] = useState<string>('ALL');

  const loadMarks = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.marks.getInstitutionalOverview();
      if (res.success && res.data?.marks) {
        setMarks(res.data.marks);
      } else {
        setMarks([]);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load institutional internal marks.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMarks();
  }, []);

  const filteredMarks = useMemo(() => {
    return marks.filter((m) => {
      if (selectedSemester !== 'ALL' && String(m.semester_number) !== selectedSemester) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const nameMatch = (m.student_name || '').toLowerCase().includes(q);
        const regMatch = (m.register_number || '').toLowerCase().includes(q);
        const subjMatch = (m.subject_code || '').toLowerCase().includes(q) || (m.subject_name || '').toLowerCase().includes(q);
        const deptMatch = (m.department_code || '').toLowerCase().includes(q) || (m.department_name || '').toLowerCase().includes(q);
        return nameMatch || regMatch || subjMatch || deptMatch;
      }
      return true;
    });
  }, [marks, searchQuery, selectedSemester]);

  return (
    <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <PageHeader
        eyebrow="Institutional Academic Oversight"
        title="Institutional Internal Assessment Marks"
        subtitle="Institution-wide view-only inspection of IA1, IA2, and End-Semester marks across all academic departments."
        actions={
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={loadMarks}
            disabled={loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        }
      />

      {/* View-Only Policy Banner */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.75rem',
          padding: '0.85rem 1.15rem',
          backgroundColor: 'var(--surface-subtle)',
          border: '1px solid var(--border-color)',
          borderRadius: '8px',
          color: 'var(--text-secondary)',
          fontSize: '0.85rem',
        }}
      >
        <Lock size={18} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
        <div>
          <strong>View-Only Oversight Mode:</strong> Mark entry, updates, and bulk uploads are exclusively authorized for the Head of Department (HOD). This institutional view is strictly read-only.
        </div>
      </div>

      {/* Filters Card */}
      <div className="card" style={{ padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center', flex: 1 }}>
            <div style={{ position: 'relative', minWidth: 'min(260px, 100%)', flex: 1 }}>
              <Search size={15} style={{ position: 'absolute', left: '11px', top: '11px', color: 'var(--text-tertiary)' }} />
              <input
                type="text"
                className="form-control"
                style={{ paddingLeft: '2.1rem', fontSize: '0.85rem' }}
                placeholder="Search by student, register no, subject, dept..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Filter size={15} style={{ color: 'var(--text-tertiary)' }} />
              <select
                className="form-control"
                style={{ fontSize: '0.85rem', minWidth: '150px' }}
                value={selectedSemester}
                onChange={(e) => setSelectedSemester(e.target.value)}
              >
                <option value="ALL">All Semesters</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <option key={s} value={String(s)}>Semester {s}</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ fontSize: '0.82rem', color: 'var(--text-tertiary)', fontWeight: 600 }}>
            Showing {filteredMarks.length} records
          </div>
        </div>
      </div>

      {/* Marks Table */}
      {error && (
        <div className="card" style={{ padding: '1rem', backgroundColor: 'var(--tone-danger-bg)', border: '1px solid var(--tone-danger-border)', color: 'var(--tone-danger-fg)' }}>
          {error}
        </div>
      )}

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-responsive">
          <table className="table" style={{ margin: 0 }}>
            <thead>
              <tr>
                <th>Student</th>
                <th>Dept</th>
                <th>Sem</th>
                <th>Subject</th>
                <th style={{ textAlign: 'center' }}>IA1</th>
                <th style={{ textAlign: 'center' }}>IA2</th>
                <th style={{ textAlign: 'center' }}>End Sem</th>
                <th style={{ textAlign: 'center' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-tertiary)' }}>
                    Loading institutional internal marks overview...
                  </td>
                </tr>
              ) : filteredMarks.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-tertiary)' }}>
                    No internal assessment marks found matching criteria.
                  </td>
                </tr>
              ) : (
                filteredMarks.map((m) => {
                  const ia1Passed = m.ia1 != null ? m.ia1 >= 25 : null;
                  const ia2Passed = m.ia2 != null ? m.ia2 >= 25 : null;
                  const hasArrear = (ia1Passed === false) || (ia2Passed === false);
                  return (
                    <tr key={m.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{m.student_name || '—'}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>{m.register_number}</div>
                      </td>
                      <td>
                        <span className="badge badge-info">{m.department_code || m.department_name || '—'}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>Sem {m.semester_number}</td>
                      <td>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{m.subject_code}</div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>{m.subject_name}</div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {m.ia1 != null ? (
                          <span className={`badge ${m.ia1 >= 25 ? 'badge-success' : 'badge-danger'}`} style={{ fontWeight: 700 }}>
                            {m.ia1}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-tertiary)' }}>—</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {m.ia2 != null ? (
                          <span className={`badge ${m.ia2 >= 25 ? 'badge-success' : 'badge-danger'}`} style={{ fontWeight: 700 }}>
                            {m.ia2}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-tertiary)' }}>—</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {m.end_sem != null ? (
                          <span style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>{m.end_sem}</span>
                        ) : (
                          <span style={{ color: 'var(--text-tertiary)' }}>—</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        {hasArrear ? (
                          <span className="badge badge-danger">Needs Review</span>
                        ) : (m.ia1 != null || m.ia2 != null) ? (
                          <span className="badge badge-success">Good Standing</span>
                        ) : (
                          <span className="badge badge-neutral">Pending</span>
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
  );
};
