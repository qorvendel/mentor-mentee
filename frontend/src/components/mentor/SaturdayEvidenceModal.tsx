import React, { useEffect, useState } from 'react';
import { Users, Loader2, Check, CalendarCheck2, Award } from 'lucide-react';
import { api } from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { Modal } from '../common/Modal';
import { CounsellingCategorySelect } from './CounsellingCategorySelect';
import { DiscussionWithSelect, type DiscussionParticipant } from './DiscussionWithSelect';
import { EvidenceUploader } from './EvidenceUploader';
import {
  NOT_REQUESTED_LOCATION,
  type EvidenceLocationState,
  type PreparedEvidencePhoto,
} from '../../utils/evidence';

interface SaturdayEvidenceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
  /** Optional student to preselect, e.g. the mentee whose profile was opened. */
  presetStudentId?: string;
}

interface MenteeOption {
  id: string;
  name: string;
  registerNumber?: string;
  year?: string | number;
  section?: string;
}

export const SaturdayEvidenceModal: React.FC<SaturdayEvidenceModalProps> = ({
  isOpen,
  onClose,
  onSaved,
  presetStudentId,
}) => {
  const toast = useToast();
  const { user } = useAuth();
  const [mentees, setMentees] = useState<MenteeOption[]>([]);
  const [loadingMentees, setLoadingMentees] = useState(false);
  const [attendanceStatusMap, setAttendanceStatusMap] = useState<Record<string, 'PRESENT' | 'ABSENT'>>({});
  const [form, setForm] = useState({
    meetingDate: new Date().toISOString().split('T')[0],
    categories: ['Academic Development'] as string[],
    discussionWith: ['student'] as DiscussionParticipant[],
    discussionObservation: '',
    actionPlan: '',
    mentorRemarks: '',
  });
  const [photos, setPhotos] = useState<PreparedEvidencePhoto[]>([]);
  const [evidenceLocation, setEvidenceLocation] = useState<EvidenceLocationState>(NOT_REQUESTED_LOCATION);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setMentees([]);
    setAttendanceStatusMap({});
    setForm({
      meetingDate: new Date().toISOString().split('T')[0],
      categories: ['Academic Development'],
      discussionWith: ['student'],
      discussionObservation: '',
      actionPlan: '',
      mentorRemarks: '',
    });
    setPhotos([]);
    setEvidenceLocation(NOT_REQUESTED_LOCATION);
    setErrors({});

    setLoadingMentees(true);
    api.students
      .list({ mentorId: user?.facultyId || '' })
      .then((res: any) => {
        const list: any[] = Array.isArray(res?.data?.students)
          ? res.data.students
          : Array.isArray(res?.data)
            ? res.data
            : [];
        const mapped = list.map((s) => ({
          id: String(s._id || s.id),
          name: s.fullName || s.full_name || s.name || 'Unnamed student',
          registerNumber: s.registerNumber || s.register_number,
          year: s.year,
          section: s.section,
        }));
        setMentees(mapped);

        // Initialize attendance: all present by default
        const initStatus: Record<string, 'PRESENT' | 'ABSENT'> = {};
        mapped.forEach((m) => {
          initStatus[m.id] = 'PRESENT';
        });
        setAttendanceStatusMap(initStatus);
      })
      .catch(() => {
        setMentees([]);
        toast.error('Could not load your mentees. Reopen this screen to try again.');
      })
      .finally(() => setLoadingMentees(false));
  }, [isOpen, presetStudentId, user?.facultyId]);

  const setStudentStatus = (studentId: string, status: 'PRESENT' | 'ABSENT') => {
    setAttendanceStatusMap((prev) => ({
      ...prev,
      [studentId]: status,
    }));
  };

  const markAllPresent = () => {
    const updated: Record<string, 'PRESENT' | 'ABSENT'> = {};
    mentees.forEach((m) => {
      updated[m.id] = 'PRESENT';
    });
    setAttendanceStatusMap(updated);
  };

  const markAllAbsent = () => {
    const updated: Record<string, 'PRESENT' | 'ABSENT'> = {};
    mentees.forEach((m) => {
      updated[m.id] = 'ABSENT';
    });
    setAttendanceStatusMap(updated);
  };

  const presentCount = Object.values(attendanceStatusMap).filter((s) => s === 'PRESENT').length;
  const absentCount = Object.values(attendanceStatusMap).filter((s) => s === 'ABSENT').length;

  const validate = () => {
    const next: Record<string, string> = {};
    if (!form.meetingDate) next.meetingDate = 'Meeting Date is required.';
    if (mentees.length === 0) next.studentIds = 'No assigned mentees available.';
    if (form.categories.length === 0) next.categories = 'Select at least one Mentoring Category.';
    if (form.discussionWith.length === 0) next.discussionWith = 'Select who the discussion was held with.';
    if (!form.discussionObservation.trim()) next.discussionObservation = 'Discussion / Observation is required.';
    if (!form.actionPlan.trim()) next.actionPlan = 'Action Plan is required.';
    if (photos.length === 0) next.photos = 'Attach at least one photo for the Saturday meeting.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    try {
      const attendanceList = mentees.map((m) => ({
        studentId: m.id,
        attendanceStatus: attendanceStatusMap[m.id] || 'PRESENT',
      }));

      const presentStudentIds = attendanceList
        .filter((a) => a.attendanceStatus === 'PRESENT')
        .map((a) => a.studentId);

      const targetStudentsForEvidence = presentStudentIds.length > 0 ? presentStudentIds : mentees.map((m) => m.id);

      // 1. Upload common photo evidence
      let evidenceIds: string[] = [];
      let evidenceGroupId: string | undefined = undefined;

      if (photos.length > 0) {
        const evidenceRes: any = await api.counselling.saveSaturdayEvidence(
          {
            meetingDate: form.meetingDate,
            categories: form.categories,
            discussionWith: form.discussionWith,
            discussionObservation: form.discussionObservation.trim(),
            actionPlan: form.actionPlan.trim(),
            correctiveAction: form.actionPlan.trim(),
            mentorRemarks: form.mentorRemarks.trim(),
            studentIds: targetStudentsForEvidence,
            evidenceLocation,
          },
          photos
        );

        const evidenceData: any = evidenceRes?.data ?? evidenceRes;
        evidenceIds = Array.isArray(evidenceData?.evidenceIds) ? evidenceData.evidenceIds : [];
        evidenceGroupId = evidenceData?.evidenceGroupId;
      }

      // 2. Log Saturday common meeting record & idempotent points
      const meetingRes: any = await api.meetings.createSaturdayCommon({
        meetingDate: form.meetingDate,
        challengesDiscussed: form.discussionObservation.trim(),
        correctiveAction: form.actionPlan.trim(),
        mentorRemarks: form.mentorRemarks.trim(),
        attendanceList,
        evidenceIds,
        evidenceGroupId,
      });

      const resData: any = meetingRes?.data ?? meetingRes;

      toast.success(
        `Saturday meeting logged successfully. ${presentCount} marked Present (+2 achievement pts each), ${absentCount} marked Absent.`
      );

      setPhotos([]);
      onClose();
      await onSaved();
    } catch (err: any) {
      toast.error('Failed to save the Saturday meeting: ' + (err?.message || 'Unknown error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={submitting ? () => {} : onClose} title="Log Saturday Common Meeting & Attendance">
      <form onSubmit={handleSubmit}>
        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginBottom: '1rem', lineHeight: 1.5 }}>
          Log one common Saturday meeting session for your assigned mentees. Present students will be credited with
          <strong> +2 achievement points</strong> and added to their Student Mentoring Log. Absent students remain in your Saturday pending list.
        </div>

        <div className="form-group" style={{ marginBottom: '1.15rem' }}>
          <label className="form-label" style={{ fontWeight: 700, fontSize: '0.85rem' }}>
            Meeting Date <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
          </label>
          <input
            type="date"
            className="form-control"
            value={form.meetingDate}
            onChange={(e) => setForm((p) => ({ ...p, meetingDate: e.target.value }))}
            style={{ fontSize: '0.88rem', minHeight: '42px' }}
          />
          {errors.meetingDate && (
            <div style={{ fontSize: '0.78rem', color: 'var(--tone-danger-fg)', marginTop: '0.3rem', fontWeight: 600 }}>
              {errors.meetingDate}
            </div>
          )}
        </div>

        {/* Assigned Mentees Attendance Roster */}
        <div className="form-group" style={{ marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <label className="form-label" style={{ fontWeight: 700, fontSize: '0.85rem', margin: 0 }}>
              Mentee Attendance List ({mentees.length} Assigned) <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
            </label>
            <div style={{ display: 'flex', gap: '0.35rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem' }}
                onClick={markAllPresent}
              >
                Mark All Present
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: '0.72rem', padding: '0.2rem 0.55rem' }}
                onClick={markAllAbsent}
              >
                Mark All Absent
              </button>
            </div>
          </div>

          {loadingMentees ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.82rem', color: 'var(--text-tertiary)' }}>
              <Loader2 size={14} className="spin" /> Loading your assigned mentees...
            </div>
          ) : mentees.length === 0 ? (
            <div style={{ fontSize: '0.8rem', color: 'var(--tone-danger-fg)', fontWeight: 600 }}>
              No mentees are assigned to you.
            </div>
          ) : (
            <>
              <div
                style={{
                  maxHeight: '230px',
                  overflowY: 'auto',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  padding: '0.4rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                  backgroundColor: 'var(--surface-subtle)',
                }}
              >
                {mentees.map((m) => {
                  const status = attendanceStatusMap[m.id] || 'PRESENT';
                  return (
                    <div
                      key={m.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '0.5rem 0.65rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-color)',
                        backgroundColor: status === 'PRESENT' ? 'var(--tone-success-bg)' : 'var(--tone-danger-bg)',
                        transition: 'background-color 0.15s',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0, paddingRight: '0.5rem' }}>
                        <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          {m.name}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-tertiary)', marginTop: 1 }}>
                          {[m.registerNumber, m.year ? `Year ${m.year}` : '', m.section ? `Sec ${m.section}` : ''].filter(Boolean).join(' • ')}
                        </div>
                      </div>

                      {/* Mutually exclusive attendance options */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexShrink: 0 }}>
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            color: status === 'PRESENT' ? 'var(--tone-success-fg)' : 'var(--text-tertiary)',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="radio"
                            name={`att_${m.id}`}
                            value="PRESENT"
                            checked={status === 'PRESENT'}
                            onChange={() => setStudentStatus(m.id, 'PRESENT')}
                          />
                          Present <span style={{ fontSize: '0.68rem', color: 'var(--tone-success-fg)' }}>(+2 pts)</span>
                        </label>

                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            color: status === 'ABSENT' ? 'var(--tone-danger-fg)' : 'var(--text-tertiary)',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="radio"
                            name={`att_${m.id}`}
                            value="ABSENT"
                            checked={status === 'ABSENT'}
                            onChange={() => setStudentStatus(m.id, 'ABSENT')}
                          />
                          Absent <span style={{ fontSize: '0.68rem', color: 'var(--tone-danger-fg)' }}>(0 pts)</span>
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Attendance Summary Badges */}
              <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', marginTop: '0.45rem', flexWrap: 'wrap' }}>
                <span className="badge badge-success" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Award size={12} /> {presentCount} Present (+{presentCount * 2} pts total awarded)
                </span>
                <span className="badge badge-danger">
                  {absentCount} Absent (Remains in Saturday Pending List)
                </span>
              </div>
            </>
          )}
        </div>

        {/* Mentoring Category */}
        <CounsellingCategorySelect
          selectedCategories={form.categories}
          onChange={(next) => {
            setForm((p) => ({ ...p, categories: next }));
            if (errors.categories && next.length > 0) setErrors((p) => ({ ...p, categories: '' }));
          }}
          required
          error={errors.categories}
        />

        {/* Discussion With */}
        <DiscussionWithSelect
          selected={form.discussionWith}
          onChange={(next) => {
            setForm((p) => ({ ...p, discussionWith: next }));
            if (errors.discussionWith && next.length > 0) setErrors((p) => ({ ...p, discussionWith: '' }));
          }}
          required
          error={errors.discussionWith}
        />

        <div className="form-group" style={{ marginBottom: '1.15rem' }}>
          <label className="form-label" style={{ fontWeight: 700, fontSize: '0.85rem' }}>
            Meeting Discussion / Observations <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
          </label>
          <textarea
            className="form-control"
            rows={3}
            value={form.discussionObservation}
            onChange={(e) => setForm((p) => ({ ...p, discussionObservation: e.target.value }))}
            placeholder="Academic, skill, or general progress discussed during the Saturday session..."
          />
          {errors.discussionObservation && (
            <div style={{ fontSize: '0.78rem', color: 'var(--tone-danger-fg)', marginTop: '0.3rem', fontWeight: 600 }}>
              {errors.discussionObservation}
            </div>
          )}
        </div>

        <div className="form-group" style={{ marginBottom: '1.15rem' }}>
          <label className="form-label" style={{ fontWeight: 700, fontSize: '0.85rem' }}>
            Action Plan / Corrective Action <span style={{ color: 'var(--tone-danger-fg)' }}>*</span>
          </label>
          <textarea
            className="form-control"
            rows={3}
            value={form.actionPlan}
            onChange={(e) => setForm((p) => ({ ...p, actionPlan: e.target.value }))}
            placeholder="Follow-up tasks, study routines, or improvement actions agreed upon..."
          />
          {errors.actionPlan && (
            <div style={{ fontSize: '0.78rem', color: 'var(--tone-danger-fg)', marginTop: '0.3rem', fontWeight: 600 }}>
              {errors.actionPlan}
            </div>
          )}
        </div>

        <div className="form-group" style={{ marginBottom: '1.15rem' }}>
          <label className="form-label" style={{ fontWeight: 700, fontSize: '0.85rem' }}>
            Mentor Remarks
          </label>
          <textarea
            className="form-control"
            rows={2}
            value={form.mentorRemarks}
            onChange={(e) => setForm((p) => ({ ...p, mentorRemarks: e.target.value }))}
            placeholder="Optional mentor remarks or recommendations..."
          />
        </div>

        {/* Evidence Photo Upload */}
        <EvidenceUploader
          photos={photos}
          onPhotosChange={setPhotos}
          location={evidenceLocation}
          onLocationChange={setEvidenceLocation}
          removedExistingIds={[]}
          onRemovedExistingIdsChange={() => {}}
          onRemoveExisting={() => {}}
          disabled={submitting}
          hint="Photo captured once, compressed to <= 200 KB, with upload timestamp stamped."
        />
        {errors.photos && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              fontSize: '0.78rem',
              color: 'var(--tone-danger-fg)',
              marginTop: '-0.6rem',
              marginBottom: '1rem',
              fontWeight: 600,
            }}
          >
            {errors.photos}
          </div>
        )}

        <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn btn-secondary"
          >
            Cancel
          </button>
          <button type="submit" disabled={submitting} className="btn btn-gold">
            {submitting ? (
              <>
                <Loader2 size={14} className="spin" /> Saving Saturday meeting...
              </>
            ) : (
              <>
                <CalendarCheck2 size={14} /> Submit Saturday Meeting Roster
              </>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
};
