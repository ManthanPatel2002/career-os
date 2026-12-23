'use client';

import { CircleAlert, Download, LoaderCircle } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { api, download, fetchFile } from '@/lib/api';
import { EXPORT_DAYS, EXPORT_FORMATS, ZIP_CONTENTS, fmtDateTime, plural, type ExportFormat, type ZipContents } from '@/lib/constants';
import { useApi } from '@/lib/hooks';
import { Button, ErrorBox, Loading, Select } from '@/components/ui';

export interface ExportRow { id: string; number: number | null; format: ExportFormat; options: { page?: number; of?: ZipContents }; fileName: string | null; size: number | null; state: 'waiting' | 'making' | 'done' | 'failed' | 'gone'; error: string | null; usedFor: string; downloads: number; at: string; downloadedAt: string | null; kept: boolean; keptUntil: string | null }
const BUSY = ['waiting', 'making'];
const size = (n: number | null) => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const what = (r: ExportRow) => (r.format === 'zip' && r.options.of ? `ZIP: ${ZIP_CONTENTS[r.options.of]}` : `${EXPORT_FORMATS[r.format]}${r.options.page ? `, page ${r.options.page}` : ''}`);
const LINK = 'text-[13px] font-semibold text-brand-2 hover:underline disabled:opacity-60';

/** Every download of one resume or letter: what, which version, when, how large, and in which state. */
export function DownloadHistory({ query, onMade }: { query: string; onMade?: (r: ExportRow) => void }) {
  const qc = useQueryClient();
  const q = useApi<ExportRow[]>(['resume-exports', query], `/resume-exports?${query}`, { refetchInterval: (x) => (x.state.data?.some((r) => BUSY.includes(r.state)) ? 800 : false) });
  const [all, setAll] = useState(false);
  const reread = () => void qc.invalidateQueries({ queryKey: ['resume-exports'] });
  if (q.isError) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (!q.data) return <Loading rows={2} />;
  if (!q.data.length) return <p className="text-[13px] text-muted">Nothing was downloaded yet.</p>;
  const again = async (r: ExportRow) => {
    try {
      if (r.kept) await download(`/resume-exports/${r.id}/file`, r.fileName ?? 'resume');
      else onMade?.(await api<ExportRow>(`/resume-exports/${r.id}/retry`, { method: 'POST' }));
    } catch (e) { toast.error((e as Error).message); }
    reread();
  };
  const rows = all ? q.data : q.data.slice(0, 6);
  return (
    <>
      <ul className="divide-y divide-line-soft" aria-label="Downloads">
        {rows.map((r) => (
          <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-[13px]">
            <div className="min-w-0">
              <div className="break-words font-medium">{what(r)}{r.number ? `, version ${r.number}` : ''}{r.usedFor !== 'download' ? ` · for ${r.usedFor === 'email' ? 'an email' : 'an application'}` : ''}</div>
              <div className="text-xs text-muted">
                {fmtDateTime(r.at)}{r.size != null && ` · ${size(r.size)}`}
                {r.state === 'failed' ? <span className="font-semibold text-accent"> · <CircleAlert aria-hidden className="inline size-3" /> {r.error ?? 'Failed'}</span> : BUSY.includes(r.state) ? ' · being made' : r.state === 'gone' ? ' · file cleaned up' : ''}
              </div>
            </div>
            {onMade && !BUSY.includes(r.state) && <button type="button" className={LINK} onClick={() => void again(r)} aria-label={`${r.kept ? 'Download again' : r.state === 'failed' ? 'Try again' : 'Make again'}: ${what(r)}`}>{r.kept ? 'Download again' : r.state === 'failed' ? 'Try again' : 'Make again'}</button>}
          </li>
        ))}
      </ul>
      {q.data.length > 6 && <button type="button" className={`${LINK} mt-1`} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${q.data.length}`}</button>}
    </>
  );
}

/** Downloads of a resume. The files are made in the background, so you can go on working. */
export function Downloads({ id, note, before }: { id: string; note?: string; /** For the editor: saves what is typed first. */ before?: () => Promise<boolean> }) {
  const qc = useQueryClient();
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState('all');
  const [busy, setBusy] = useState('');
  const [wait, setWait] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  useEffect(() => { fetchFile(`/resumes/${id}/page.png?page=1&width=120`).then(({ headers }) => live.current && setPages(Number(headers.get('x-pages')) || 1)).catch(() => undefined); }, [id]);
  const reread = () => { void qc.invalidateQueries({ queryKey: ['resume-exports'] }); void qc.invalidateQueries({ queryKey: ['resume-versions'] }); };

  /** Waits for the file and saves it. */
  const collect = async (r: ExportRow) => {
    reread();
    for (let i = 0; BUSY.includes(r.state) && live.current; i++) {
      if (i === 4) setWait(`${what(r)} is being made. You can go on, it will be in the list.`);
      await new Promise((ok) => setTimeout(ok, Math.min(250 + i * 100, 1500)));
      r = await api<ExportRow>(`/resume-exports/${r.id}`);
    }
    if (!live.current) return;
    if (r.state !== 'done') throw new Error(r.error ?? 'This file could not be made.');
    await download(`/resume-exports/${r.id}/file`, r.fileName ?? `resume.${r.format}`);
  };
  const run = async (key: string, start: () => Promise<ExportRow>) => {
    setBusy(key);
    try { await collect(await start()); } catch (e) { toast.error((e as Error).message); } finally { if (live.current) { setBusy(''); setWait(null); } reread(); }
  };
  const make = (format: ExportFormat, of?: ZipContents) =>
    void run(of ?? format, async () => {
      if (before && !(await before())) throw new Error('Save your changes first.');
      const picture = format === 'png' || format === 'jpg';
      const zip = picture && page === 'all' && pages > 1;
      return api<ExportRow>(`/resumes/${id}/exports`, { body: zip ? { format: 'zip', of: format } : { format, ...(of ? { of } : {}), ...(picture ? { page: page === 'all' ? 1 : Math.min(Number(page), pages) } : {}) } });
    });
  const B = ({ f, of, children }: { f: ExportFormat; of?: ZipContents; children: string }) => <Button loading={busy === (of ?? f)} disabled={!!busy} onClick={() => make(f, of)}>{children}</Button>;
  return (
    <div className="space-y-5">
      <div>
        {note && <p className="mb-3 text-[13px] text-soft">{note}</p>}
        <div className="flex flex-wrap gap-2"><B f="pdf">PDF</B><B f="docx">Word (DOCX)</B><B f="txt">Plain text for portals</B><B f="zip" of="all">All three as ZIP</B></div>
      </div>
      <section aria-label="Pictures">
        <h3 className="mb-1 text-sm font-bold">Pictures</h3>
        <p className="mb-2.5 text-[13px] text-soft">For showing it to a person. Do not upload pictures to job portals: no program can read the text in them.</p>
        <div className="flex flex-wrap items-center gap-2">
          {pages > 1 && <Select aria-label="Which pages" className="w-52!" value={page} onChange={(e) => setPage(e.target.value)}><option value="all">All {pages} pages, as ZIP</option>{Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>Only page {i + 1}</option>)}</Select>}
          <B f="png">PNG</B><B f="jpg">JPG</B>
        </div>
      </section>
      <p role="status" className="text-[13px] text-soft empty:hidden">{wait && <><LoaderCircle aria-hidden className="mr-1.5 inline size-3.5 animate-spin" />{wait}</>}</p>
      <section aria-label="Download history">
        <h3 className="mb-1 flex items-center gap-1.5 text-sm font-bold"><Download aria-hidden className="size-4" /> Download history</h3>
        <DownloadHistory query={`resumeId=${id}`} onMade={(r) => void run('again', async () => r)} />
        <p className="mt-2 text-xs text-muted">Files are deleted {plural(EXPORT_DAYS, 'day')} after the last download. The entry stays, and the file can be made again.</p>
      </section>
    </div>
  );
}
