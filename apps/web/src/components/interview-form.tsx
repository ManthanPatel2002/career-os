'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { INTERVIEW_STAGE_LABELS, INTERVIEW_TYPES } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';

const TYPE: Record<string, string> = { hr: 'HR', system_design: 'System design' };
export const typeLabel = (t: string) => TYPE[t] ?? t.charAt(0).toUpperCase() + t.slice(1).replace(/_/g, ' ');
/** A saved time as the date-time field wants it, in this computer's time zone. */
const local = (d?: string | null) => (d ? new Date(+new Date(d) - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');

export function InterviewForm({ interview, applicationId, onClose }: { interview?: any; applicationId?: string; onClose: () => void }) {
  const apps = useApi<any>(['apps', 'interview-select'], interview ? null : '/applications?limit=100');
  const [f, setF] = useState({ applicationId: applicationId ?? '', company: interview?.company ?? '', title: interview?.title ?? '', type: interview?.type ?? 'technical', stage: interview?.stage ?? '', scheduledAt: local(interview?.scheduledAt), durationMinutes: interview?.durationMinutes ?? 60, location: interview?.location ?? '', meetingUrl: interview?.meetingUrl ?? '', interviewers: interview?.interviewers ?? '', notes: interview?.notes ?? '' });
  const save = useAction(
    () => {
      const { applicationId: a, ...b } = f;
      return api(interview ? `/interviews/${interview._id}` : '/interviews', { method: interview ? 'PATCH' : 'POST', body: { ...b, ...(interview ? {} : { applicationId: a || null }), ...(a && !interview ? { company: undefined, title: undefined } : {}), stage: f.stage || null, scheduledAt: f.scheduledAt ? new Date(f.scheduledAt).toISOString() : null, meetingUrl: f.meetingUrl || null } });
    },
    { success: interview ? 'Interview saved' : 'Interview scheduled', invalidate: [['interviews'], ['interview'], ['dashboard'], ['app-board']], onSuccess: onClose },
  );
  const text = (k: 'company' | 'title' | 'location' | 'meetingUrl' | 'interviewers', label: string) => <Field label={label}><Input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <Modal open onClose={onClose} title={interview ? 'Edit interview' : 'Schedule interview'}>
      <div className="space-y-3">
        {!interview && <Field label="Application"><Select value={f.applicationId} onChange={(e) => setF({ ...f, applicationId: e.target.value })}><option value="">Not in my applications</option>{apps.data?.items?.map((a: any) => <option key={a._id} value={a._id}>{a.title} @ {a.company}</option>)}</Select></Field>}
        {!f.applicationId && <div className="grid gap-3 sm:grid-cols-2">{text('company', 'Company')}{text('title', 'Role')}</div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{INTERVIEW_TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}</Select></Field>
          <Field label="Stage"><Select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}><option value="">Not set</option>{Object.entries(INTERVIEW_STAGE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="When" hint="this computer’s time"><Input type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} /></Field>
          <Field label="Duration (min)"><Input type="number" min={5} value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: Number(e.target.value) })} /></Field>
          {text('location', 'Place')}
          {text('meetingUrl', 'Meeting link')}
        </div>
        {text('interviewers', 'Interviewers')}
        <Field label="Notes"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="flex justify-end"><Button variant="primary" disabled={!f.scheduledAt} onClick={() => save.mutate(undefined)} loading={save.isPending}>Save</Button></div>
      </div>
    </Modal>
  );
}
