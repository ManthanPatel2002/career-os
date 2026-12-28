'use client';

import clsx from 'clsx';
import { AlertTriangle, Inbox, Loader2, X } from 'lucide-react';
import Link from 'next/link';
import { type AnchorHTMLAttributes, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, forwardRef, useEffect, useRef, useState, useId } from 'react';

import { ApiError } from '@/lib/api';
import { useShowsError } from '@/lib/shown-errors';

export const cn = clsx;

/** A box that scrolls sideways when it is too narrow. Then the keyboard can reach it as well. */
function SideScroll({ className, children }: { className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new ResizeObserver(() => setScrolls(el.scrollWidth > el.clientWidth));
    seen.observe(el);
    if (el.firstElementChild) seen.observe(el.firstElementChild);
    return () => seen.disconnect();
  }, []);
  return <div ref={box} tabIndex={scrolls ? 0 : undefined} className={cn('relative overflow-x-auto', className)}>{children}</div>;
}

export function Card({ className, children, title, actions, flush }: { className?: string; children: ReactNode; title?: ReactNode; actions?: ReactNode; /** No padding: for tables that reach the edge. */ flush?: boolean }) {
  return (
    <section className={cn('rounded-card border border-line bg-panel', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-4.5">
          <h2 className="text-[17px] font-bold leading-snug text-text">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </header>
      )}
      {flush ? <SideScroll className={cn((title || actions) && 'mt-3')}>{children}</SideScroll> : <div className={cn('px-5 pb-5', title || actions ? 'pt-3' : 'pt-5')}>{children}</div>}
    </section>
  );
}

const btn = (variant: 'primary' | 'secondary' | 'ghost' | 'danger', size: 'sm' | 'md') =>
  cn(
    'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-btn font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
    size === 'sm' ? 'h-8.5 px-3 text-[13px]' : 'h-10 px-4 text-sm',
    variant === 'primary' && 'border border-brand bg-brand text-white hover:border-brand-hover hover:bg-brand-hover',
    variant === 'secondary' && 'border border-line-strong bg-panel text-text hover:bg-panel-2',
    variant === 'ghost' && 'text-brand-2 hover:bg-panel-2',
    variant === 'danger' && 'border border-accent/40 bg-panel text-accent hover:bg-accent-soft',
  );
/** A link that looks like a button. Do not nest a button in a link. */
export function LinkButton({ href, variant = 'secondary', size = 'md', className, children, external, ...rest }: { href: string; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md'; className?: string; children: ReactNode; external?: boolean } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  if (external) return <a href={href} target="_blank" rel="noopener noreferrer" className={cn(btn(variant, size), className)} {...rest}>{children}</a>;
  return <Link href={href} className={cn(btn(variant, size), className)} {...rest}>{children}</Link>;
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md'; loading?: boolean };
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = 'secondary', size = 'md', loading, className, children, disabled, onClick, ...rest }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(btn(variant, size), className)}
      {...rest}
      // A double click runs an action once: the second click comes before the button can turn itself off.
      onClick={(e) => { if (loading !== undefined && e.detail > 1) e.preventDefault(); else onClick?.(e); }}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
});

const field = 'rounded-btn border border-line-strong bg-panel px-3 py-2 text-sm text-text placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';
/** Full width unless the caller sets a width: two width classes on one element do not override each other reliably. */
const width = (className?: string) => (/(^|\s)w-/.test(className ?? '') ? '' : 'w-full');
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(field, width(className), 'h-10', className)} {...p} />;
});
/**
 * A checkbox that saves at once: it shows the new state while the server answers, and goes back when saving failed.
 * `busy` is true from the click until the answer. An onChange that returns false takes the click back.
 */
export function Tick({ checked, busy = false, disabled, onChange, ...p }: { checked: boolean; busy?: boolean; disabled?: boolean; onChange: (on: boolean) => unknown } & Omit<InputHTMLAttributes<HTMLInputElement>, 'checked' | 'onChange' | 'type' | 'disabled'>) {
  const [on, setOn] = useState(checked);
  useEffect(() => { if (!busy) setOn(checked); }, [checked, busy]);
  return <input type="checkbox" {...p} checked={on} disabled={disabled || busy} onChange={(e) => { const v = e.target.checked; setOn(v); if (onChange(v) === false) setOn(!v); }} />;
}
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(field, width(className), !/(^|\s)min-h-/.test(className ?? '') && 'min-h-24', className)} {...p} />;
});
export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(field, width(className), 'h-10 py-0 font-medium', className)} {...p}>
      {children}
    </select>
  );
}
/** A choice with its name in front of it, for a filter row. The name is not around the list: a name should not contain every option. */
export function Pick({ label, children, ...p }: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return <div className="flex items-center gap-2 text-[13px] text-soft"><label htmlFor={id}>{label}</label><Select id={id} {...p}>{children}</Select></div>;
}
export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <label className="mb-1 block text-xs font-semibold text-muted">
      {children}
      {hint && <span className="ml-1 font-normal text-muted">— {hint}</span>}
    </label>
  );
}
/** Labelled form field. Wraps the control in a <label> so the text is its accessible name; use `group` when it holds several controls. */
export function Field({ label, hint, children, group }: { label: string; hint?: string; children: ReactNode; group?: boolean }) {
  const text = (
    <span className="mb-1 block text-xs font-semibold text-muted">
      {label}
      {hint && <span className="ml-1 font-normal text-muted">— {hint}</span>}
    </span>
  );
  return group ? (
    <div role="group" aria-label={label}>
      {text}
      {children}
    </div>
  ) : (
    <label className="block">
      {text}
      {children}
    </label>
  );
}

export const tones = {
  default: 'bg-line-soft text-soft',
  brand: 'bg-brand-soft text-brand-2',
  red: 'bg-accent-soft text-accent',
  green: 'bg-brand-soft text-ok',
  amber: 'bg-warn-soft text-warn',
  blue: 'bg-info-soft text-info',
};
export type Tone = keyof typeof tones;
export function Badge({ children, tone = 'default', className, title }: { children: ReactNode; tone?: Tone; className?: string; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex min-h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.25 text-xs font-medium', tones[tone], className)}>
      {children}
    </span>
  );
}
/** The match score as the design shows it: a number on a coloured tile. It is a fit score, never a chance of being hired. */
export function MatchPill({ score }: { score?: number | null }) {
  if (score == null) return <span className="inline-flex h-6 items-center rounded-lg bg-line-soft px-2 text-xs font-medium text-muted" title="Not scored yet">not scored</span>;
  return <span title={`Match score ${Math.round(score)}/100 (weighted fit, not a hiring probability)`} className={cn('inline-flex h-6 items-center rounded-lg px-2 text-xs font-bold tabular-nums', score >= 75 ? tones.green : score >= 50 ? tones.amber : 'bg-line-soft text-soft')}>{Math.round(score)}%</span>;
}
/** Initials on a grey tile, for a company or a person. */
export function Initials({ name, round, size = 'md' }: { name?: string | null; round?: boolean; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const words = (name ?? '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  const text = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
  return <span aria-hidden className={cn('grid shrink-0 place-items-center font-bold', round ? 'rounded-full bg-brand-soft text-brand-2' : 'rounded-btn bg-panel-2 text-soft', size === 'sm' ? 'size-8 text-[11px]' : size === 'xl' ? 'size-19 font-head text-2xl' : size === 'lg' ? 'size-12 text-[15px]' : 'size-10 text-[13px]')}>{text}</span>;
}
/** A big number with its name above and what it is made of below. */
export function Kpi({ label, value, hint, href, tone }: { label: string; value: ReactNode; hint?: ReactNode; href?: string; tone?: 'warn' | 'red' }) {
  const body = (
    <>
      <span className="block text-[13px] font-medium text-soft">{label}</span>
      <span className={cn('mt-1 block font-head text-[30px] font-bold leading-tight tabular-nums', tone === 'warn' && 'text-warn', tone === 'red' && 'text-accent')}>{value}</span>
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </>
  );
  const cls = 'block min-w-0 rounded-card border border-line bg-panel px-4.5 py-4';
  return href ? <Link href={href} className={cn(cls, 'transition hover:border-brand/50')}>{body}</Link> : <div className={cls}>{body}</div>;
}
/** Table styles shared by every list in the design. */
export const table = { wrap: 'relative overflow-x-auto rounded-card border border-line bg-panel', table: 'w-full text-sm', th: 'whitespace-nowrap border-b border-line bg-head px-3.5 py-3 text-left text-xs font-semibold text-muted max-md:px-2.5', td: 'border-b border-line-soft px-3.5 py-3 align-middle max-md:px-2.5', row: 'last:[&>td]:border-b-0 last:[&>th]:border-b-0' };

const VERIFY: Record<string, { label: string; tone: keyof typeof tones; title: string }> = {
  verified: { label: 'Verified', tone: 'green', title: 'You confirmed this fact.' },
  user: { label: 'User-entered', tone: 'brand', title: 'You entered this; no document evidence.' },
  extracted: { label: 'AI-extracted', tone: 'amber', title: 'Extracted from a document. Review and verify.' },
  missing: { label: 'Missing', tone: 'red', title: 'Not provided.' },
};
export function VerificationBadge({ state }: { state?: string }) {
  const v = VERIFY[state ?? 'missing'] ?? VERIFY.missing;
  return (
    <Badge tone={v.tone} title={v.title}>
      {v.label}
    </Badge>
  );
}

export function MatchRing({ score, size = 44 }: { score?: number | null; size?: number }) {
  if (score == null) return <div className="grid place-items-center rounded-full border border-dashed border-line text-[10px] text-muted" style={{ width: size, height: size }} title="Not scored yet">—</div>;
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const color = score >= 75 ? 'var(--color-brand)' : score >= 50 ? 'var(--color-freelance)' : 'var(--color-muted)';
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`Match score ${score}/100 (weighted fit, not a hiring probability)`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--color-line)" strokeWidth="4" fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="4" fill="none" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} strokeLinecap="round" />
      </svg>
      <span className="absolute inset-0 grid place-items-center font-semibold tabular-nums" style={{ fontSize: Math.max(12, size / 4) }}>{Math.round(score)}{size >= 60 ? '%' : ''}</span>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions, eyebrow, back }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <div className="mb-5">
      {back && <Link href={back.href} className="mb-2 inline-block text-[13px] font-semibold text-brand-2 hover:underline">← {back.label}</Link>}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 max-w-3xl">
          {eyebrow && <div className="mb-1 text-[13px] text-soft">{eyebrow}</div>}
          <h1 className="text-[26px] font-bold leading-tight tracking-tight sm:text-[30px]">{title}</h1>
          {subtitle && <div className="page-note mt-1.5 text-sm text-soft">{subtitle}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
      </div>
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-card border border-dashed border-line-strong bg-panel px-6 py-10 text-center">
      <Inbox className="size-6 text-muted" />
      <p className="text-sm font-medium">{title}</p>
      {body && <p className="max-w-md text-sm text-muted">{body}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-14 animate-pulse rounded-card bg-line-soft" />
      ))}
    </div>
  );
}

export function ErrorBox({ error, retry, back }: { error: unknown; retry?: () => void; /** Where to go when the record itself does not exist (any more). */ back?: { href: string; label: string } }) {
  const text = (error as Error)?.message ?? 'Something went wrong';
  // Asking again does not bring back what was deleted.
  const gone = error instanceof ApiError && (error.status === 404 || (error.status === 400 && text === 'Invalid id'));
  useShowsError(text);
  // A complete sentence of the server says itself what is wrong.
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl bg-accent-soft p-3.5 text-sm text-accent">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-accent" />
      <div className="min-w-0 flex-1 break-words">{gone && back && !/[.!?]$/.test(text) ? `${text === 'Invalid id' ? 'There is no such record' : text}. It may have been deleted, or the address is wrong.` : text}</div>
      {gone && back && <LinkButton size="sm" href={back.href}>{back.label}</LinkButton>}
      {retry && !(gone && back) && (
        <Button size="sm" onClick={retry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function Notice({ children, tone = 'brand' }: { children: ReactNode; tone?: 'brand' | 'amber' | 'red' }) {
  return <div className={cn('rounded-xl px-4 py-3 text-sm leading-relaxed', tone === 'brand' && 'bg-brand-soft text-brand-2', tone === 'amber' && 'bg-warn-soft text-warn', tone === 'red' && 'bg-accent-soft text-accent')}>{children}</div>;
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  // The keyboard goes into the dialog, stays there, and returns to where it was.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    if (!box.current?.contains(before)) box.current?.focus();
    return () => before?.isConnected ? before.focus() : undefined;
  }, [open]);
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !box.current) return;
    const xs = [...box.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')].filter((x) => x.offsetParent !== null);
    if (!xs.length) return;
    const at = document.activeElement;
    if (e.shiftKey && (at === xs[0] || at === box.current)) { e.preventDefault(); xs[xs.length - 1].focus(); }
    else if (!e.shiftKey && at === xs[xs.length - 1]) { e.preventDefault(); xs[0].focus(); }
  };
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/45 p-4 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} onKeyDown={trap} role="dialog" aria-modal="true" aria-label={title} className={cn('w-full rounded-card border border-line bg-panel shadow-2xl outline-none', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5">
          <h2 className="text-[17px] font-bold">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="text-muted hover:text-text">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/** Pills: the chosen one is black. */
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: ReactNode; count?: number }>; label?: string }) {
  return (
    <div className="flex max-w-full flex-wrap gap-2" role="tablist" aria-label={label}>
      {items.map((i) => (
        <button key={i.value} type="button" role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)} className={cn('inline-flex min-h-9.5 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold', value === i.value ? 'border-ink bg-ink text-white' : 'border-line-strong bg-panel text-text hover:bg-panel-2')}>
          {i.label}
          {i.count != null && <span className={cn('tabular-nums', value === i.value ? 'text-white/75' : 'text-muted')}>{i.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** A switch between two or three views of the same data. */
export function Segmented<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string }>; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex overflow-hidden rounded-btn border border-line-strong bg-panel">
      {items.map((i) => <button key={i.value} type="button" role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)} className={cn('h-10 px-3.5 text-[13px] font-semibold', value === i.value ? 'bg-ink text-white' : 'hover:bg-panel-2')}>{i.label}</button>)}
    </div>
  );
}

/** Kept for older pages: the same as Kpi. */
export const Stat = Kpi;

export function Pager({ page, total, limit, onPage }: { page: number; total: number; limit: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted">
      <span>
        {total} results · page {page} of {pages}
      </span>
      <div className="flex gap-2">
        <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

/** One hue, and the number always beside it: the bar is never the only way to read the value. */
export function Progress({ pct, label, bare }: { pct: number; label: string; /** The number stands next to it already. */ bare?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 min-w-0 flex-1 rounded-full bg-line-soft">
        <div className="h-2 rounded-full bg-brand" style={{ width: `${pct}%` }} />
      </div>
      {!bare && <span className="w-9 text-right text-xs text-muted">{pct}%</span>}
    </div>
  );
}

/** A list with the chosen item beside it. On a phone one of the two is shown: the item once it is opened, with a way back. */
export function Split({ list, detail, open, onBack, back, wide, side }: { list: ReactNode; detail: ReactNode; open: boolean; onBack: () => void; back: string; wide?: boolean; /** A wide list with a narrow panel at its side. */ side?: boolean }) {
  if (side)
    return (
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className={cn('min-w-0', open && 'max-xl:hidden')}>{list}</div>
        <div className={cn('min-w-0', !open && 'max-xl:hidden')}>
          <button type="button" onClick={onBack} className="mb-3 text-[13px] font-semibold text-brand-2 hover:underline xl:hidden">← {back}</button>
          {detail}
        </div>
      </div>
    );
  return (
    <div className={cn('grid items-start gap-5', wide ? 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]' : 'lg:grid-cols-[340px_minmax(0,1fr)]')}>
      <div className={cn('min-w-0', open && 'max-lg:hidden')}>{list}</div>
      <div className={cn('min-w-0', !open && 'max-lg:hidden')}>
        <button type="button" onClick={onBack} className="mb-3 text-[13px] font-semibold text-brand-2 hover:underline lg:hidden">← {back}</button>
        {detail}
      </div>
    </div>
  );
}

/** A name with its value below, as in the detail cards. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-soft">{label}</dt>
      <dd className="mt-1 break-words text-sm">{children}</dd>
    </div>
  );
}
