'use client';

import clsx from 'clsx';
import { AlertTriangle, Inbox, Loader2, X } from 'lucide-react';
import Link from 'next/link';
import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, forwardRef, useEffect } from 'react';

export const cn = clsx;

export function Card({ className, children, title, actions }: { className?: string; children: ReactNode; title?: ReactNode; actions?: ReactNode }) {
  return (
    <section className={cn('rounded-xl border border-line bg-panel', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-text">{title}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className="p-4">{children}</div>
    </section>
  );
}

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'sm' | 'md'; loading?: boolean };
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = 'secondary', size = 'md', loading, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3.5 text-sm',
        variant === 'primary' && 'bg-brand text-white hover:bg-brand-2',
        variant === 'secondary' && 'border border-line bg-panel-2 text-text hover:border-brand/50',
        variant === 'ghost' && 'text-muted hover:bg-panel-2 hover:text-text',
        variant === 'danger' && 'bg-accent/90 text-white hover:bg-accent',
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
});

const field = 'rounded-lg border border-line bg-panel-2 px-3 py-2 text-sm text-text placeholder:text-muted/70 focus:border-brand focus:outline-none';
/** Full width unless the caller sets a width: two width classes on one element do not override each other reliably. */
const width = (className?: string) => (/(^|\s)w-/.test(className ?? '') ? '' : 'w-full');
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn(field, width(className), 'h-9', className)} {...p} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn(field, width(className), 'min-h-24', className)} {...p} />;
});
export function Select({ className, children, ...p }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(field, width(className), 'h-9 py-0', className)} {...p}>
      {children}
    </select>
  );
}
export function Label({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <label className="mb-1 block text-xs font-medium text-muted">
      {children}
      {hint && <span className="ml-1 font-normal text-muted/70">— {hint}</span>}
    </label>
  );
}
/** Labelled form field. Wraps the control in a <label> so the text is its accessible name; use `group` when it holds several controls. */
export function Field({ label, hint, children, group }: { label: string; hint?: string; children: ReactNode; group?: boolean }) {
  const text = (
    <span className="mb-1 block text-xs font-medium text-muted">
      {label}
      {hint && <span className="ml-1 font-normal text-muted/70">— {hint}</span>}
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

const tones = {
  default: 'border-line bg-panel-2 text-muted',
  brand: 'border-brand/40 bg-brand/15 text-brand-2',
  red: 'border-accent/40 bg-accent/15 text-red-300',
  green: 'border-ok/40 bg-ok/10 text-green-300',
  amber: 'border-warn/40 bg-warn/10 text-amber-300',
};
export function Badge({ children, tone = 'default', className, title }: { children: ReactNode; tone?: keyof typeof tones; className?: string; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[11px] font-medium', tones[tone], className)}>
      {children}
    </span>
  );
}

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
  const color = score >= 75 ? 'var(--color-ok)' : score >= 60 ? 'var(--color-brand)' : score >= 45 ? 'var(--color-warn)' : 'var(--color-accent)';
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} title={`Match score ${score}/100 (weighted fit, not a hiring probability)`}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--color-line)" strokeWidth="4" fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="4" fill="none" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} strokeLinecap="round" />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-xs font-semibold">{Math.round(score)}</span>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line px-6 py-10 text-center">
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
        <div key={i} className="h-14 animate-pulse rounded-lg bg-panel-2" />
      ))}
    </div>
  );
}

export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-accent" />
      <div className="flex-1">{(error as Error)?.message ?? 'Something went wrong'}</div>
      {retry && (
        <Button size="sm" onClick={retry}>
          Retry
        </Button>
      )}
    </div>
  );
}

export function Notice({ children, tone = 'brand' }: { children: ReactNode; tone?: 'brand' | 'amber' | 'red' }) {
  return <div className={cn('rounded-lg border p-3 text-sm', tone === 'brand' && 'border-brand/30 bg-brand/10', tone === 'amber' && 'border-warn/30 bg-warn/10', tone === 'red' && 'border-accent/30 bg-accent/10')}>{children}</div>;
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-[8vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className={cn('w-full rounded-xl border border-line bg-panel shadow-2xl', wide ? 'max-w-3xl' : 'max-w-lg')}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button aria-label="Close" onClick={onClose} className="text-muted hover:text-text">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: ReactNode }> }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-line bg-panel p-0.5" role="tablist">
      {items.map((i) => (
        <button key={i.value} role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)} className={cn('shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium', value === i.value ? 'bg-brand/20 text-brand-2' : 'text-muted hover:text-text')}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, href, hint }: { label: string; value: ReactNode; href?: string; hint?: string }) {
  const body = (
    <div className="rounded-xl border border-line bg-panel p-4 transition hover:border-brand/40">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-2xl font-semibold">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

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
export function Progress({ pct, label }: { pct: number; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <div role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-2 min-w-0 flex-1 rounded bg-panel-2">
        <div className="h-2 rounded bg-brand" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-9 text-right text-xs text-muted">{pct}%</span>
    </div>
  );
}
