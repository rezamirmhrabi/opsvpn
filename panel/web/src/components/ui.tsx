import {
  ButtonHTMLAttributes,
  createContext,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, CheckCircle2, Copy, Info, Loader2, X, XCircle } from 'lucide-react';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ------------------------------------------------------------------ Logo
export function LogoMark({ className = 'h-9 w-9', ring = '#fff', shackle = '#2B1F2B' }: { className?: string; ring?: string; shackle?: string }) {
  return (
    <svg viewBox="0 0 120 130" className={className} aria-hidden>
      <path d="M34 62V40a26 26 0 0 1 52 0v22" fill="none" stroke={shackle} strokeWidth="13" />
      <rect x="14" y="56" width="92" height="70" rx="20" fill="#7B4A6A" />
      <circle cx="60" cy="84" r="10" fill="#F5F0ED" />
      <rect x="56" y="86" width="8" height="24" rx="4" fill="#F5F0ED" />
      <circle cx="98" cy="54" r="15" fill={ring} />
      <circle cx="98" cy="54" r="10" fill="#E27A9F" />
    </svg>
  );
}

export function Logo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const s = { sm: ['h-7 w-7', 'text-xl'], md: ['h-9 w-9', 'text-2xl'], lg: ['h-14 w-14', 'text-4xl'] }[size];
  return (
    <div className="flex items-center gap-2.5" dir="ltr">
      <LogoMark className={s[0]} />
      <span className={cx('font-brand font-extrabold tracking-tight leading-none', s[1])}>
        <span className="text-plum-600">ops</span>
        <span className="text-plum-900">vpn</span>
      </span>
    </div>
  );
}

// --------------------------------------------------------------- Buttons
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft';
const variants: Record<Variant, string> = {
  primary:
    'bg-plum-600 text-white hover:bg-plum-700 active:bg-plum-800 shadow-sm shadow-plum-600/20 disabled:bg-plum-300',
  secondary: 'bg-white text-ink border border-line hover:border-plum-200 hover:bg-plum-50 disabled:opacity-50',
  ghost: 'text-muted hover:text-ink hover:bg-plum-50 disabled:opacity-40',
  danger: 'bg-red-500 text-white hover:bg-red-600 shadow-sm shadow-red-500/20 disabled:bg-red-300',
  soft: 'bg-plum-50 text-plum-700 hover:bg-plum-100 disabled:opacity-50',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: 'sm' | 'md' | 'icon';
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, children, className, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all duration-150 outline-none',
        'focus-visible:ring-4 focus-visible:ring-plum-200 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' && 'h-8 px-3 text-[13px]',
        size === 'md' && 'h-10 px-4 text-sm',
        size === 'icon' && 'h-9 w-9 text-sm',
        variants[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

// ---------------------------------------------------------------- Inputs
const fieldBase =
  'w-full rounded-xl border border-line bg-white px-3.5 text-sm text-ink placeholder:text-muted/70 outline-none transition focus:border-plum-400 focus:ring-4 focus:ring-plum-100 disabled:bg-canvas disabled:text-muted';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cx(fieldBase, 'h-10', className)} {...rest} />;
});

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(fieldBase, 'py-2.5 min-h-20 resize-y', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(fieldBase, 'h-10 pe-8 cursor-pointer', className)} {...rest}>
      {children}
    </select>
  );
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block space-y-1.5', className)}>
      <span className="text-[13px] font-medium text-ink/80">{label}</span>
      {children}
      {error ? <span className="block text-xs text-red-600">{error}</span> : hint ? <span className="block text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-3 disabled:opacity-50"
    >
      <span className={cx('relative h-6 w-11 rounded-full transition-colors', checked ? 'bg-plum-600' : 'bg-plum-100')}>
        <span
          className={cx(
            'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all',
            checked ? 'start-[22px]' : 'start-0.5',
          )}
        />
      </span>
      {label && <span className="text-sm">{label}</span>}
    </button>
  );
}

// ---------------------------------------------------------------- Display
export function Card({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('rounded-2xl border border-line bg-white shadow-card', className)} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5 pb-3">
      <div className="flex items-center gap-3 min-w-0">
        {icon && <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-plum-50 text-plum-600">{icon}</div>}
        <div className="min-w-0">
          <h3 className="font-bold text-[15px] truncate">{title}</h3>
          {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

type Tone = 'green' | 'red' | 'amber' | 'plum' | 'gray' | 'pink' | 'blue';
const tones: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  red: 'bg-red-50 text-red-700 ring-red-600/15',
  amber: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  plum: 'bg-plum-50 text-plum-700 ring-plum-600/15',
  pink: 'bg-blush-100 text-blush-600 ring-blush-500/20',
  gray: 'bg-slate-50 text-slate-600 ring-slate-500/15',
  blue: 'bg-sky-50 text-sky-700 ring-sky-600/15',
};

export function Badge({ tone = 'gray', children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', tones[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return <Loader2 className={cx('animate-spin text-plum-500', className)} />;
}

export function PageLoader() {
  return (
    <div className="grid place-items-center py-24">
      <Spinner className="h-8 w-8" />
    </div>
  );
}

export function Empty({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 px-6 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-plum-50 text-plum-500 mb-4">{icon}</div>
      <p className="font-bold">{title}</p>
      {text && <p className="text-sm text-muted mt-1 max-w-sm">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-red-100 bg-red-50/60 px-4 py-3 text-sm text-red-700">
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="flex-1">{message}</span>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          تلاش دوباره
        </Button>
      )}
    </div>
  );
}

export function Meter({ value, tone }: { value: number; tone?: 'auto' | 'plum' }) {
  const v = Math.max(0, Math.min(100, value));
  const color = tone === 'plum' ? 'bg-plum-500' : v > 90 ? 'bg-red-500' : v > 75 ? 'bg-amber-500' : 'bg-plum-500';
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-plum-50">
      <div className={cx('h-full rounded-full transition-all duration-700', color)} style={{ width: `${v}%` }} />
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[] }) {
  return (
    <div className="inline-flex flex-wrap gap-1 rounded-xl bg-plum-50/70 p-1">
      {items.map((it) => (
        <button
          key={it.value}
          onClick={() => onChange(it.value)}
          className={cx(
            'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition',
            value === it.value ? 'bg-white text-plum-700 shadow-sm' : 'text-muted hover:text-ink',
          )}
        >
          {it.label}
          {it.count !== undefined && (
            <span className={cx('rounded-md px-1.5 text-[11px] num', value === it.value ? 'bg-plum-100 text-plum-700' : 'bg-white/70')}>
              {new Intl.NumberFormat('fa-IR').format(it.count)}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ text, label, className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size={label ? 'sm' : 'icon'}
      className={className}
      title="کپی"
      onClick={async () => {
        await navigator.clipboard.writeText(text).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
      icon={done ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
    >
      {label}
    </Button>
  );
}

// ---------------------------------------------------------------- Overlays
function useEscape(onClose: () => void, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose, active]);
}

export function Modal({ open, onClose, title, subtitle, children, footer, width = 'max-w-lg' }: { open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  useEscape(onClose, open);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-plum-900/30 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      <div className={cx('relative w-full rounded-t-3xl sm:rounded-3xl bg-white shadow-pop animate-pop max-h-[92vh] flex flex-col', width)}>
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-line">
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            {subtitle && <p className="text-sm text-muted mt-0.5">{subtitle}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="بستن">
            <X className="h-5 w-5" />
          </Button>
        </div>
        <div className="overflow-y-auto px-6 py-5 flex-1">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 px-6 py-4 border-t border-line bg-canvas/50 rounded-b-3xl">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ open, onClose, children, width = 'max-w-2xl' }: { open: boolean; onClose: () => void; children: ReactNode; width?: string }) {
  useEscape(onClose, open);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-40 flex justify-end" dir="ltr">
      <div className="absolute inset-0 bg-plum-900/25 backdrop-blur-[2px] animate-fade-in" onClick={onClose} />
      {/* opens from the left in RTL layouts */}
      <div dir="rtl" className={cx('relative me-auto h-full w-full bg-canvas shadow-pop animate-slide-in overflow-y-auto', width)}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ------------------------------------------------------ Toasts & confirm
interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

interface ConfirmOptions {
  title: string;
  text?: ReactNode;
  confirm?: string;
  danger?: boolean;
}

interface UiCtx {
  toast: (kind: Toast['kind'], text: string) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
}

const Ctx = createContext<UiCtx>({ toast: () => undefined, confirm: async () => false });
export const useUi = () => useContext(Ctx);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const idRef = useRef(0);

  const toast = useCallback((kind: Toast['kind'], text: string) => {
    const id = ++idRef.current;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 3500);
  }, []);

  const confirm = useCallback(
    (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setConfirmState({ ...opts, resolve })),
    [],
  );

  const close = (v: boolean) => {
    confirmState?.resolve(v);
    setConfirmState(null);
  };

  return (
    <Ctx.Provider value={{ toast, confirm }}>
      {children}
      {createPortal(
        <div className="fixed bottom-4 start-4 z-[60] flex flex-col gap-2 w-[min(380px,calc(100vw-2rem))]">
          {toasts.map((t) => (
            <div key={t.id} className="flex items-start gap-3 rounded-2xl bg-white px-4 py-3 shadow-pop border border-line animate-pop">
              {t.kind === 'success' ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />
              ) : t.kind === 'error' ? (
                <XCircle className="h-5 w-5 text-red-500 shrink-0" />
              ) : (
                <Info className="h-5 w-5 text-plum-500 shrink-0" />
              )}
              <p className="text-sm leading-6">{t.text}</p>
            </div>
          ))}
        </div>,
        document.body,
      )}
      <Modal
        open={!!confirmState}
        onClose={() => close(false)}
        title={confirmState?.title}
        width="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => close(false)}>
              انصراف
            </Button>
            <Button variant={confirmState?.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
              {confirmState?.confirm || 'تأیید'}
            </Button>
          </>
        }
      >
        <div className="text-sm leading-7 text-ink/80">{confirmState?.text}</div>
      </Modal>
    </Ctx.Provider>
  );
}

// --------------------------------------------------------------- Hooks
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], refreshMs?: number) {
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const reload = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const d = await fnRef.current();
      setData(d);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    if (!refreshMs) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void reload(true);
    }, refreshMs);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, loading, reload, setData };
}

export function StatusDot({ online }: { online: boolean }) {
  return (
    <span className="relative inline-flex h-2.5 w-2.5">
      {online && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
      <span className={cx('relative inline-flex h-2.5 w-2.5 rounded-full', online ? 'bg-emerald-500' : 'bg-slate-300')} />
    </span>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  const palette = ['bg-plum-100 text-plum-700', 'bg-blush-100 text-blush-600', 'bg-amber-50 text-amber-700', 'bg-emerald-50 text-emerald-700', 'bg-sky-50 text-sky-700'];
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return (
    <div className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl text-sm font-bold uppercase font-brand', palette[h % palette.length], className)}>
      {name.slice(0, 2)}
    </div>
  );
}
