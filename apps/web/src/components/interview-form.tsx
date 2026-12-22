'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { INTERVIEW_STAGE_LABELS, INTERVIEW_TYPES, interviewLabel, fromTimeInput, timeInput, timeZone } from '@/lib/constants';
import { useAction, useApi } from '@/lib/hooks';
import { Button, Field, Input, Modal, Select, Textarea } from './ui';


export function InterviewForm({ interview, applicationId, onClose, onSaved }: { interview?: any; applicationId?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const apps = useApi<any>(['apps', 'interview-select'], interview ? null : '/applications?limit=100');
  const [f, setF] = useState({ applicationId: applicationId ?? '', company: interview?.company ?? '', title: interview?.title ?? '', type: interview?.type ?? 'technical', stage: interview?.stage ?? '', scheduledAt: timeInput(interview?.scheduledAt), durationMinutes: interview?.durationMinutes ?? 60, rounds: interview?.rounds ?? '', location: interview?.location ?? '', meetingUrl: interview?.meetingUrl ?? '', interviewers: interview?.interviewers ?? '', notes: interview?.notes ?? '' });
  const save = useAction(
    () => {
      const { applicationId: a, ...b } = f;
      return api<any>(interview ? `/interviews/${interview._id}` : '/interviews', { method: interview ? 'PATCH' : 'POST', body: { ...b, ...(interview ? {} : { applicationId: a || null }), ...(a && !interview ? { company: undefined, title: undefined } : {}), stage: f.stage || null, rounds: f.rounds ? Number(f.rounds) : null, scheduledAt: f.scheduledAt ? fromTimeInput(f.scheduledAt) : null, meetingUrl: f.meetingUrl || null } });
    },
    { success: interview ? 'Interview saved' : 'Interview logged', invalidate: [['interviews'], ['interview'], ['dashboard'], ['app-board']], onSuccess: (r: any) => { onClose(); if (!interview) onSaved?.(r._id); } },
  );
  const text = (k: 'company' | 'title' | 'location' | 'meetingUrl' | 'interviewers', label: string) => <Field label={label}><Input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  return (
    <Modal open onClose={onClose} title={interview ? 'Edit interview' : 'Log an interview'}>
      <div className="space-y-3">
        {!interview && <Field label="Application"><Select value={f.applicationId} onChange={(e) => setF({ ...f, applicationId: e.target.value })}><option value="">Not in my applications</option>{apps.data?.items?.map((a: any) => <option key={a._id} value={a._id}>{a.title} @ {a.company}</option>)}</Select></Field>}
        {!f.applicationId && <div className="grid gap-3 sm:grid-cols-2">{text('company', 'Company')}{text('title', 'Role')}</div>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{INTERVIEW_TYPES.map((t) => <option key={t} value={t}>{interviewLabel(t)}</option>)}</Select></Field>
          <Field label="Stage"><Select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}><option value="">Not set</option>{Object.entries(INTERVIEW_STAGE_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="When" hint={timeZone().replace(/_/g, ' ')}><Input type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} /></Field>
          <Field label="Duration (min)"><Input type="number" min={5} value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: Number(e.target.value) })} /></Field>
          {text('location', 'Place')}
          {text('meetingUrl', 'Meeting link')}
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">{text('interviewers', 'Interviewers')}<Field label="Rounds in total" hint="if they said"><Input type="number" min={1} max={20} value={f.rounds} onChange={(e) => setF({ ...f, rounds: e.target.value })} /></Field></div>
        <Field label="Notes"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
        <div className="flex justify-end"><Button variant="primary" disabled={!f.scheduledAt} onClick={() => save.mutate(undefined)} loading={save.isPending}>Save</Button></div>
      </div>
    </Modal>
  );
}
