'use client';

import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { fetchFile, qs } from '@/lib/api';
import type { ResumeDocument } from '@/lib/constants';
import { ResumeText } from '@/components/resume-text';
import { Button, ErrorBox, Loading, Notice, Select, cn } from '@/components/ui';

const ZOOM = [['fit', 'Whole width'], ['75', '75%'], ['100', '100%'], ['125', '125%'], ['150', '150%']] as const;
/** Width of an A4 page on screen at 100%. */
const FULL = 794;

/** The real pages of the PDF, one at a time. Nothing here is drawn by the browser: what you see is what is in the file. */
export function ResumePages({ id, stamp, query = {}, doc, className }: { id: string; /** Changes when the resume was saved. */ stamp: number | string; query?: { number?: number; state?: string; template?: string }; /** For reading as text. */ doc?: ResumeDocument; className?: string }) {
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState<(typeof ZOOM)[number][0]>('fit');
  const [text, setText] = useState(false);
  const [shown, setShown] = useState<{ url: string; page: number; pages: number; missing: string } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(true);
  const [again, setAgain] = useState(0);
  const old = useRef<string | null>(null);
  const key = JSON.stringify(query);
  useEffect(() => {
    let live = true;
    setBusy(true);
    fetchFile(`/resumes/${id}/page.png${qs({ ...JSON.parse(key), page, width: zoom === '125' || zoom === '150' ? 1600 : 1240, v: stamp })}`)
      .then(({ blob, headers }) => {
        if (!live) return;
        const pages = Number(headers.get('x-pages')) || 1;
        const url = URL.createObjectURL(blob);
        if (old.current) URL.revokeObjectURL(old.current);
        old.current = url;
        setShown({ url, page: Math.min(page, pages), pages, missing: decodeURIComponent(headers.get('x-missing-signs') ?? '') });
        if (page > pages) setPage(pages);
        setError(null);
      })
      .catch((e) => live && setError(e))
      .finally(() => live && setBusy(false));
    return () => { live = false; };
  }, [id, stamp, key, page, zoom, again]);
  useEffect(() => () => { if (old.current) URL.revokeObjectURL(old.current); }, []);
  const go = (n: number) => setPage(n);
  return (
    <div className={cn('min-w-0 space-y-3', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" aria-label="Page before" disabled={page <= 1} onClick={() => go(page - 1)}><ChevronLeft className="size-4" /></Button>
        <span className="text-[13px] tabular-nums text-soft" aria-live="polite">{shown ? `Page ${shown.page} of ${shown.pages}` : 'Page 1'}</span>
        <Button size="sm" aria-label="Next page" disabled={!shown || page >= shown.pages} onClick={() => go(page + 1)}><ChevronRight className="size-4" /></Button>
        <Select aria-label="Zoom" value={zoom} onChange={(e) => setZoom(e.target.value as typeof zoom)} className="h-8.5 w-32 text-[13px]">{ZOOM.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        <span className="ml-auto flex items-center gap-3 text-[13px] font-semibold text-brand-2">
          {doc && <button type="button" aria-pressed={text} className="hover:underline" onClick={() => setText(!text)}>{text ? 'Show the page' : 'Read as text'}</button>}
          <a className="inline-flex items-center gap-1 hover:underline" href={`/api/v1/resumes/${id}/preview.pdf${qs({ ...query, v: stamp })}`} target="_blank" rel="noopener noreferrer">Open the PDF <ExternalLink aria-hidden className="size-3.5" /></a>
        </span>
      </div>
      {shown?.missing && <Notice tone="amber">No font here has these signs: {shown.missing}. They are left out of the file. Write them another way.</Notice>}
      {text && doc ? <ResumeText doc={doc} /> : error ? <ErrorBox error={error} retry={() => setAgain((n) => n + 1)} /> : !shown ? <Loading rows={6} /> : (
        <div tabIndex={0} role="group" aria-label="Preview" aria-busy={busy} className="max-h-[calc(100vh-13rem)] overflow-auto rounded-xl border border-line bg-panel-2 p-3 max-lg:max-h-none max-sm:p-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shown.url} alt={`Page ${shown.page} of ${shown.pages} of the PDF`} className={cn('mx-auto block bg-white shadow-md transition-opacity', busy && 'opacity-60')} style={{ width: zoom === 'fit' ? '100%' : (FULL * Number(zoom)) / 100, maxWidth: zoom === 'fit' ? 900 : 'none' }} />
        </div>
      )}
    </div>
  );
}
