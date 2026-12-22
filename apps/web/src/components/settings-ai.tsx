'use client';

import { Cpu, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAction, useApi } from '@/lib/hooks';
import { Badge, Button, Card, Field, Input, Modal, Notice, Select } from './ui';

const KIND_DEFAULTS: Record<string, { baseUrl: string; model: string }> = {
  ollama: { baseUrl: 'http://127.0.0.1:11434', model: 'qwen2.5:7b-instruct' },
  openai_compatible: { baseUrl: 'https://api.openai.com/v1', model: '' },
  anthropic: { baseUrl: '', model: '' },
};

export function ProviderModal({ p, onClose }: { p?: any; onClose: () => void }) {
  const [f, setF] = useState({
    id: p?.id ?? '', kind: p?.kind ?? 'ollama', label: p?.label ?? 'Local Ollama', baseUrl: p?.baseUrl ?? KIND_DEFAULTS.ollama.baseUrl, model: p?.model ?? KIND_DEFAULTS.ollama.model,
    embeddingModel: p?.embeddingModel ?? '', apiKey: '', enabled: p?.enabled ?? true, allowPersonalData: p?.allowPersonalData ?? false, inputCostPerMTok: p?.inputCostPerMTok ?? 0, outputCostPerMTok: p?.outputCostPerMTok ?? 0,
  });
  const hosted = f.kind !== 'ollama';
  const body: any = { kind: f.kind, label: f.label, baseUrl: f.baseUrl || null, model: f.model, embeddingModel: f.embeddingModel || null, enabled: f.enabled, allowPersonalData: f.allowPersonalData, inputCostPerMTok: Number(f.inputCostPerMTok), outputCostPerMTok: Number(f.outputCostPerMTok) };
  if (f.apiKey) body.apiKey = f.apiKey;
  const save = useAction(() => (p ? api(`/settings/ai/providers/${p.id}`, { method: 'PUT', body }) : api('/settings/ai/providers', { body: { ...body, id: f.id } })), { success: 'Provider saved', invalidate: [['settings']], onSuccess: onClose });
  return (
    <Modal open onClose={onClose} title={p ? `Edit ${p.label}` : 'Add AI provider'}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Id" hint="lowercase letters, digits, dashes"><Input value={f.id} disabled={!!p} onChange={(e) => setF({ ...f, id: e.target.value.toLowerCase() })} placeholder="local-ollama" /></Field>
          <Field label="Kind">
            <Select value={f.kind} disabled={!!p} onChange={(e) => setF({ ...f, kind: e.target.value, ...KIND_DEFAULTS[e.target.value], allowPersonalData: e.target.value === 'ollama' ? f.allowPersonalData : false })}>
              <option value="ollama">Ollama (local)</option><option value="openai_compatible">OpenAI-compatible (OpenAI, Groq, OpenRouter, LM Studio, vLLM…)</option><option value="anthropic">Anthropic</option>
            </Select>
          </Field>
        </div>
        <Field label="Label"><Input value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
        {f.kind !== 'anthropic' && <Field label="Base URL"><Input value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} /></Field>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Chat model"><Input value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} placeholder="model name exactly as the provider lists it" /></Field>
          <Field label="Embedding model (optional)"><Input value={f.embeddingModel} onChange={(e) => setF({ ...f, embeddingModel: e.target.value })} placeholder={f.kind === 'ollama' ? 'nomic-embed-text' : ''} /></Field>
        </div>
        {hosted && <Field label="API key" hint={p?.hasApiKey ? `Saved: ${p.apiKeyMasked} (leave empty to keep)` : 'Encrypted at rest; never returned to the browser.'}><Input type="password" autoComplete="off" value={f.apiKey} onChange={(e) => setF({ ...f, apiKey: e.target.value })} /></Field>}
        {hosted && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Input cost $/M tokens"><Input type="number" min={0} step="0.01" value={f.inputCostPerMTok} onChange={(e) => setF({ ...f, inputCostPerMTok: Number(e.target.value) })} /></Field>
            <Field label="Output cost $/M tokens"><Input type="number" min={0} step="0.01" value={f.outputCostPerMTok} onChange={(e) => setF({ ...f, outputCostPerMTok: Number(e.target.value) })} /></Field>
          </div>
        )}
        <label className="flex items-start gap-2 rounded-lg border border-line p-3 text-sm">
          <input type="checkbox" className="mt-1" checked={f.allowPersonalData} onChange={(e) => setF({ ...f, allowPersonalData: e.target.checked })} />
          <span><b>Allow personal data</b> (resume, profile, applications) to be sent to this provider.{hosted ? <span className="block text-xs text-warn">This is a hosted service: your data leaves your machine and is handled under the provider’s terms. Without this consent, CareerOS only sends non-personal tasks to it.</span> : <span className="block text-xs text-muted">Local provider: data stays on this machine.</span>}</span>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Enabled</label>
        <div className="flex justify-end gap-2"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!f.id || !f.model} loading={save.isPending} onClick={() => save.mutate(undefined)}>Save</Button></div>
      </div>
    </Modal>
  );
}

/** Every AI service with its test, order, use and cost. */
export function AiServices({ s }: { s: any }) {
  const [edit, setEdit] = useState<any>(null);
  const hw = useApi<any>(['hardware'], '/settings/ai/hardware');
  const usage = useApi<any[]>(['ai-usage'], '/settings/ai/usage');
  const remove = useAction((id: string) => api(`/settings/ai/providers/${id}`, { method: 'DELETE' }), { success: 'Removed', invalidate: [['settings']] });
  const test = useAction((id: string) => api<any>(`/settings/ai/providers/${id}/test`, { method: 'POST' }), { invalidate: [['ai-usage']], onSuccess: (r) => (r.ok ? toast.success(`OK${r.sample ? `: “${r.sample}”` : ''}`) : toast.error(r.detail ?? 'Unreachable')) });
  const setDefault = useAction((v: { defaultProviderId?: string | null; fallbackProviderIds?: string[] }) => api('/settings/ai', { method: 'PUT', body: v }), { success: 'Saved', invalidate: [['settings']] });
  const providers: any[] = s.ai.providers;
  return (
    <div className="space-y-4">
      <Card title="Providers" actions={<Button size="sm" variant="primary" onClick={() => setEdit({})}><Plus className="size-4" /> Add</Button>}>
        {!providers.length ? <Notice>No AI provider configured. Matching, parsing and drafting still work with deterministic templates. Add a local Ollama for private AI features.</Notice> : (
          <ul className="divide-y divide-line">
            {providers.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{p.label} {s.ai.defaultProviderId === p.id && <Badge tone="brand">default</Badge>} {!p.enabled && <Badge>disabled</Badge>}</div>
                  <div className="text-xs text-muted">{p.kind} · {p.model}{p.baseUrl ? ` · ${p.baseUrl}` : ''} · {p.allowPersonalData ? <span className="text-warn">personal data allowed</span> : 'no personal data'}</div>
                </div>
                <Button size="sm" onClick={() => test.mutate(p.id)} loading={test.isPending && test.variables === p.id}>Test</Button>
                {s.ai.defaultProviderId !== p.id && <Button size="sm" variant="ghost" onClick={() => setDefault.mutate({ defaultProviderId: p.id })}>Make default</Button>}
                <Button size="sm" variant="ghost" onClick={() => setEdit(p)}>Edit</Button>
                <Button size="sm" variant="ghost" aria-label="Remove" onClick={() => confirm(`Remove ${p.label}?`) && remove.mutate(p.id)}><Trash2 className="size-3.5" /></Button>
              </li>
            ))}
          </ul>
        )}
        {providers.length > 1 && (
          <div className="mt-3 text-sm">
            <Field label="Fallback order (if the default fails)" group>
              <div className="flex flex-wrap gap-3">{providers.filter((p) => p.id !== s.ai.defaultProviderId).map((p) => (
                <label key={p.id} className="flex items-center gap-1.5"><input type="checkbox" checked={s.ai.fallbackProviderIds.includes(p.id)} onChange={(e) => setDefault.mutate({ fallbackProviderIds: e.target.checked ? [...s.ai.fallbackProviderIds, p.id] : s.ai.fallbackProviderIds.filter((x: string) => x !== p.id) })} />{p.label}</label>
              ))}</div>
            </Field>
          </div>
        )}
      </Card>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><Cpu className="size-4" /> This server’s hardware</span>}>
          {hw.data && (
            <div className="space-y-2 text-sm">
              <div className="text-xs text-muted">{hw.data.cpu} · {hw.data.cores} cores · {hw.data.ramGb} GB RAM ({hw.data.freeGb} GB free) · disk free {hw.data.diskFreeGb ?? '?'} GB</div>
              <Notice>{hw.data.recommendation.reason}{hw.data.recommendation.model && <> Suggested: <code>ollama pull {hw.data.recommendation.model}</code> and <code>ollama pull {hw.data.recommendation.embeddingModel}</code>.</>}</Notice>
              <p className="text-xs text-muted">{hw.data.gpu}</p>
            </div>
          )}
        </Card>
        <Card title="Usage, last 30 days">
          {!usage.data?.length ? <p className="text-sm text-muted">No provider calls yet.</p> : (
            <table className="w-full text-xs"><thead className="text-left text-muted"><tr><th>Provider</th><th>Task</th><th>Calls</th><th>Fail</th><th>Tokens in/out</th><th>Cost</th></tr></thead>
              <tbody>{usage.data.map((r, i) => <tr key={i} className="border-t border-line"><td className="py-1">{r.providerId}</td><td>{r.task}</td><td>{r.calls}</td><td>{r.failures}</td><td>{r.inputTokens ?? 0}/{r.outputTokens ?? 0}</td><td>${(r.costUsd ?? 0).toFixed(4)}</td></tr>)}</tbody></table>
          )}
        </Card>
      </div>
      {edit && <ProviderModal p={edit.id ? edit : undefined} onClose={() => setEdit(null)} />}
    </div>
  );
}
