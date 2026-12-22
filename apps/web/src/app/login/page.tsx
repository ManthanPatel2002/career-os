'use client';

import { Sparkles } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Button, Field, Input, Notice } from '@/components/ui';
import { api } from '@/lib/api';
import { browserZone } from '@/lib/constants';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [status, setStatus] = useState<{ registrationOpen: boolean; hasUsers: boolean; authenticated: boolean } | null>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api('/auth/status').then((s) => {
      setStatus(s);
      if (s.authenticated) router.replace('/dashboard');
      if (!s.hasUsers) setMode('register');
    });
  }, [router]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/auth/${mode}`, { body: mode === 'login' ? { email: form.email, password: form.password } : { ...form, timeZone: browserZone() } });
      const next = params.get('next');
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="grid min-h-screen place-items-center bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,0.18),transparent_60%)] p-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-line bg-panel p-6 shadow-2xl">
        <div className="flex items-center gap-2">
          <div className="grid size-9 place-items-center rounded-lg bg-gradient-to-br from-brand to-accent">
            <Sparkles className="size-4 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-semibold">CareerOS</h1>
            <p className="text-xs text-muted">{mode === 'register' ? 'Create the owner account' : 'Sign in to your workspace'}</p>
          </div>
        </div>
        {status && !status.hasUsers && <Notice>First run: this account becomes the owner of this private CareerOS instance.</Notice>}
        {mode === 'register' && (
          <Field label="Name">
            <Input required autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
        )}
        <Field label="Email">
          <Input required type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Password" hint={mode === 'register' ? '10+ characters, letters and a number' : undefined}>
          <Input required type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} minLength={mode === 'register' ? 10 : 1} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        {error && <p className="text-sm text-accent">{error}</p>}
        <Button type="submit" variant="primary" className="w-full" loading={busy}>
          {mode === 'register' ? 'Create account' : 'Sign in'}
        </Button>
        {status?.registrationOpen && status.hasUsers && (
          <button type="button" className="w-full text-center text-xs text-muted hover:text-text" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
            {mode === 'login' ? 'Create another account' : 'I already have an account'}
          </button>
        )}
      </form>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
