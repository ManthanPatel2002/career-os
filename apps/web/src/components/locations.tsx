'use client';

import { api } from '@/lib/api';
import { useDraft } from '@/lib/draft';
import { useAction, useApi, type LocationSettings } from '@/lib/hooks';
import { Badge, Button, Card, ErrorBox, Field, Input, Loading, Notice, Select } from './ui';

const csv = (a?: string[]) => (a ?? []).join(', ');
const fromCsv = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

/**
 * Where you want to work and which field you work in. Tiers 1-3 are your priority areas, 4-5 your home country.
 * Saving re-classifies every stored job and marks matches for re-scoring.
 */
export function LocationsCard() {
  const q = useApi<LocationSettings>(['location-settings'], '/jobs/location-settings');
  const [f, setF, savedPlaces] = useDraft(q.data, (d) => d.preferences);
  const [chosen, setFields, savedFields] = useDraft(q.data, (d) => d.careerFields);
  const fields = chosen ?? [];
  const save = useAction((locations: LocationSettings['preferences']) => api<any>('/jobs/location-settings', { method: 'PUT', body: { locations, careerFields: fields } }), {
    success: (r) => `Locations saved · ${r.reclassified} jobs re-classified. Recompute matches to refresh scores.`,
    invalidate: [['location-settings'], ['jobs'], ['matches'], ['dashboard'], ['profile']],
    // Empty rows are left out when places are stored: take over what was kept.
    onSuccess: () => { if (f) savedPlaces(f); savedFields(fields); },
  });
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (q.isLoading || !f) return <Loading rows={3} />;
  const setArea = (i: number, v: { label: string; terms: string[] }) => setF({ ...f, areas: f.areas.map((a, j) => (j === i ? v : a)) });
  return (
    <Card title="Locations and career field" actions={!q.data?.saved && <Badge tone="amber">using defaults</Badge>}>
      <div className="space-y-3" data-testid="locations-card">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Home country">
            <Select
              aria-label="Home country"
              value={f.homeCountry.code}
              onChange={(e) => {
                const p = q.data!.presets.find((x) => x.code === e.target.value);
                if (p) setF({ ...f, homeCountry: structuredClone(p) });
              }}
            >
              {q.data!.presets.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
              {!q.data!.presets.some((p) => p.code === f.homeCountry.code) && <option value={f.homeCountry.code}>{f.homeCountry.name}</option>}
            </Select>
          </Field>
          <Field label="Country and city names" hint="comma separated; used to recognise jobs in your country">
            <Input value={csv(f.homeCountry.terms)} onChange={(e) => setF({ ...f, homeCountry: { ...f.homeCountry, terms: fromCsv(e.target.value) } })} />
          </Field>
          <Field label="Region names for remote" hint="e.g. APAC, EMEA">
            <Input value={csv(f.homeCountry.regionTerms)} onChange={(e) => setF({ ...f, homeCountry: { ...f.homeCountry, regionTerms: fromCsv(e.target.value) } })} />
          </Field>
        </div>
        <div className="text-xs text-muted">Priority areas (tiers 1–3): the places you most want to work, most preferred first. Leave a row empty to skip it.</div>
        {[0, 1, 2].map((i) => {
          const a = f.areas[i] ?? { label: '', terms: [] };
          return (
            <div key={i} className="grid gap-3 sm:grid-cols-3">
              <Field label={`Area ${i + 1} name`}>
                <Input
                  aria-label={`Area ${i + 1} name`}
                  value={a.label}
                  placeholder={i === 0 ? 'e.g. your city' : i === 1 ? 'e.g. a nearby city' : 'e.g. your state or region'}
                  onChange={(e) => (f.areas[i] ? setArea(i, { ...a, label: e.target.value }) : setF({ ...f, areas: [...f.areas, { label: e.target.value, terms: [] }] }))}
                />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Place names that count" hint="comma separated; the name itself always counts">
                  <Input aria-label={`Area ${i + 1} places`} value={csv(a.terms)} disabled={!f.areas[i]} onChange={(e) => setArea(i, { ...a, terms: fromCsv(e.target.value) })} />
                </Field>
              </div>
            </div>
          );
        })}
        <Field label="Career field" hint="Optional. Your target job titles already imply a field; choose more if you also want related roles counted as yours.">
          <div className="flex flex-wrap gap-1.5">
            {q.data!.fieldChoices.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setFields(fields.includes(c.key) ? fields.filter((x) => x !== c.key) : [...fields, c.key].slice(0, 5))}
                className={`rounded-md border px-2 py-1 text-xs ${fields.includes(c.key) ? 'border-brand/50 bg-brand/15 text-brand-2' : 'border-line text-muted'}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </Field>
        <Notice>Saving re-classifies your stored jobs with these places. Nothing is sent outside CareerOS.</Notice>
        <div className="flex justify-end">
          <Button
            variant="primary"
            loading={save.isPending}
            onClick={() => {
              const cleaned = { ...f, areas: f.areas.filter((a) => a.label.trim().length >= 2) };
              setF(cleaned);
              save.mutate(cleaned);
            }}
          >
            Save locations
          </Button>
        </div>
      </div>
    </Card>
  );
}
