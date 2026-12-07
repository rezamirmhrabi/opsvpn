import { FormEvent, useRef, useState } from 'react';
import { ArrowRight, KeyRound, Lock, ShieldCheck, User } from 'lucide-react';
import { ApiError, post } from '../lib/api';
import { Button, Input, LogoMark, Logo } from '../components/ui';
import type { Me } from '../App';

export default function Login({ onLogin }: { onLogin: (m: Me) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [needTotp, setNeedTotp] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const totpRef = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const m = await post<Me>('/auth/login', { username, password, ...(needTotp ? { totp } : {}) });
      onLogin(m);
    } catch (err) {
      if (err instanceof ApiError && err.data.needTotp) {
        if (needTotp) setError(err.message);
        setNeedTotp(true);
        setTimeout(() => totpRef.current?.focus(), 50);
      } else {
        setError(err instanceof Error ? err.message : 'Error');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-full overflow-hidden grid lg:grid-cols-2">
      {/* brand side */}
      <div className="relative hidden lg:flex flex-col justify-between p-12 bg-gradient-to-br from-plum-600 via-plum-700 to-plum-900 text-white overflow-hidden">
        <div className="absolute -top-24 -start-24 h-96 w-96 rounded-full bg-blush-500/30 blur-3xl" />
        <div className="absolute bottom-0 end-0 h-[28rem] w-[28rem] rounded-full bg-plum-400/30 blur-3xl" />
        <div className="relative flex items-center gap-3" dir="ltr">
          <LogoMark className="h-11 w-11" ring="#7B4A6A" shackle="#F5F0ED" />
          <span className="font-brand text-3xl font-extrabold tracking-tight">
            ops<span className="text-blush-300">vpn</span>
          </span>
        </div>
        <div className="relative">
          <div className="mb-10 grid place-items-center">
            <div className="relative">
              <div className="absolute inset-0 rounded-[2.5rem] bg-white/10 blur-2xl" />
              <div className="relative grid h-48 w-48 place-items-center rounded-[2.5rem] bg-white/10 ring-1 ring-white/20 backdrop-blur">
                <LogoMark className="h-28 w-28 drop-shadow-2xl" ring="#8a5a7a" shackle="#F5F0ED" />
              </div>
            </div>
          </div>
          <h2 className="text-3xl font-extrabold leading-tight">Every server,<br />one place.</h2>
          <p className="mt-4 max-w-md text-white/75 leading-8">
            See and control users, live sessions, devices and traffic across all your OpsVPN nodes.
          </p>
        </div>
        <div className="relative flex gap-6 text-sm text-white/70">
          <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4" /> Two-factor sign-in</span>
          <span className="flex items-center gap-2"><Lock className="h-4 w-4" /> Encrypted connection</span>
        </div>
      </div>

      {/* form side */}
      <div className="relative flex items-center justify-center p-6 sm:p-12">
        <div className="absolute top-0 end-0 h-72 w-72 rounded-full bg-blush-100 blur-3xl opacity-70 lg:hidden" />
        <form onSubmit={submit} className="relative w-full max-w-sm animate-pop">
          <div className="mb-10 lg:hidden flex justify-center">
            <Logo size="lg" />
          </div>
          <h1 className="text-2xl font-extrabold">{needTotp ? 'Two-factor verification' : 'Sign in'}</h1>
          <p className="mt-2 text-sm text-muted">
            {needTotp ? 'Enter the 6-digit code from your authenticator app.' : 'Sign in to your admin account to continue.'}
          </p>

          <div className="mt-8 space-y-4">
            {!needTotp ? (
              <>
                <div className="relative">
                  <User className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <Input
                    autoFocus
                    autoComplete="username"
                    placeholder="Username"
                    className="h-12 ps-10 ltr text-start"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </div>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <Input
                    type="password"
                    autoComplete="current-password"
                    placeholder="Password"
                    className="h-12 ps-10"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>
              </>
            ) : (
              <Input
                ref={totpRef}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="••••••"
                maxLength={6}
                className="h-14 text-center text-2xl tracking-[0.6em] font-brand ltr"
                value={totp}
                onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))}
                required
              />
            )}
            {error && <p className="rounded-xl bg-red-50 px-3 py-2.5 text-sm text-red-700 animate-fade-in">{error}</p>}
            <Button type="submit" loading={loading} className="h-12 w-full text-[15px]">
              {needTotp ? 'Verify and sign in' : 'Sign in'}
            </Button>
            {needTotp && (
              <Button
                type="button"
                variant="ghost"
                className="w-full"
                icon={<ArrowRight className="h-4 w-4" />}
                onClick={() => {
                  setNeedTotp(false);
                  setTotp('');
                  setError('');
                }}
              >
                Back
              </Button>
            )}
          </div>
          <p className="mt-10 text-center text-xs text-muted">OpsVPN Admin · opsvpn.live</p>
        </form>
      </div>
    </div>
  );
}
