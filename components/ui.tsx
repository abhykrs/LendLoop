"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { errorMessage, relativeTime } from "@/lib/format";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ------------------------------------------------------------------ Button

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
  busy?: boolean;
};

export function Button({ variant = "primary", size = "md", busy, className, disabled, children, ...rest }: ButtonProps) {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "px-2.5 py-1 text-sm" : "px-4 py-2 text-sm",
        variant === "primary" && "bg-brand text-white hover:bg-brand-dark",
        variant === "secondary" && "border border-line bg-white hover:bg-stone-100",
        variant === "danger" && "border border-danger/30 bg-white text-danger hover:bg-danger-soft",
        variant === "ghost" && "text-muted hover:bg-stone-100 hover:text-ink",
        className,
      )}
    >
      {busy && <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

// ------------------------------------------------------------------- Badges

const tones = {
  neutral: "bg-stone-100 text-stone-700",
  brand: "bg-brand-soft text-brand-dark",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
  blue: "bg-sky-100 text-sky-800",
} as const;

export function Badge({ tone = "neutral", children }: { tone?: keyof typeof tones; children: React.ReactNode }) {
  return (
    <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", tones[tone])}>
      {children}
    </span>
  );
}

export function StatusBadge({ status, overdue }: { status: string; overdue?: boolean }) {
  if (overdue) return <Badge tone="danger">Overdue</Badge>;
  const map: Record<string, [keyof typeof tones, string]> = {
    requested: ["warn", "Pending"],
    approved: ["brand", "Approved"],
    declined: ["neutral", "Declined"],
    returned: ["blue", "Returned"],
    cancelled: ["neutral", "Cancelled"],
  };
  const [tone, label] = map[status] ?? ["neutral", status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function TrustedBadge() {
  return (
    <span title="Marked as a Trusted Lender by an admin" className="inline-flex items-center gap-0.5 text-xs font-medium text-brand">
      <svg viewBox="0 0 20 20" fill="currentColor" className="size-3.5" aria-hidden>
        <path fillRule="evenodd" d="M10 1.5l2.4 1.6 2.9-.1.9 2.7 2.3 1.8-.9 2.8.9 2.8-2.3 1.7-.9 2.8-2.9-.1L10 18.5l-2.4-1.6-2.9.1-.9-2.8-2.3-1.7.9-2.8-.9-2.8 2.3-1.8.9-2.7 2.9.1L10 1.5zm3.7 6.2a.75.75 0 00-1.1-1l-3.4 3.8-1.6-1.6a.75.75 0 10-1 1.1l2.1 2.1c.3.3.8.3 1.1 0l3.9-4.4z" clipRule="evenodd" />
      </svg>
      Trusted Lender
    </span>
  );
}

// --------------------------------------------------------------- Layout bits

export function PageHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Card({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cx("rounded-xl border border-line bg-white p-4 shadow-sm", className)}>{children}</div>;
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line bg-white px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 py-12 text-sm text-muted" role="status">
      <span className="size-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
      {label}
    </div>
  );
}

// -------------------------------------------------------------------- Forms

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm shadow-sm placeholder:text-stone-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20";

// -------------------------------------------------------------------- Modal

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-line p-0 shadow-xl backdrop:bg-stone-900/40"
    >
      <div className="p-6">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-muted hover:bg-stone-100" aria-label="Close">
            ✕
          </button>
        </div>
        {open && children}
      </div>
    </dialog>
  );
}

// ------------------------------------------------------------------- Toasts

type Toast = { id: number; tone: "ok" | "error"; text: string };
const ToastCtx = createContext<(tone: Toast["tone"], text: string) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast["tone"], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              "pointer-events-auto rounded-lg px-4 py-2.5 text-sm shadow-lg",
              t.tone === "ok" ? "bg-ink text-white" : "bg-danger text-white",
            )}
          >
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/**
 * Wraps a Convex mutation call: tracks a busy flag, shows a success toast,
 * and turns server errors (ConvexError) into a readable error toast.
 */
export function useRun() {
  const toast = useContext(ToastCtx);
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(
    async <T,>(key: string, fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
      setBusy(key);
      try {
        const out = await fn();
        if (success) toast("ok", success);
        return out;
      } catch (err) {
        toast("error", errorMessage(err));
        return undefined;
      } finally {
        setBusy(null);
      }
    },
    [toast],
  );
  return { run, busy };
}

// ---------------------------------------------------------- Automation log

type Activity = { type: string; outcome: string; at: number; label: string; detail?: string };

/** "Reminder sent 2 days ago" etc. Shows the latest few events for a loan. */
export function ActivityList({ items }: { items: Activity[] }) {
  if (!items.length) return null;
  return (
    <ul className="mt-3 space-y-1 border-t border-line pt-3">
      {items.slice(0, 3).map((a, i) => (
        <li key={i} className="flex items-center gap-2 text-xs text-muted" title={a.detail}>
          <span
            className={cx(
              "size-1.5 rounded-full",
              a.outcome === "sent" ? "bg-brand" : a.outcome === "failed" ? "bg-danger" : "bg-stone-300",
            )}
          />
          <span>
            {a.label} {relativeTime(a.at)}
          </span>
          {a.detail && <span className="truncate text-danger">· {a.detail}</span>}
        </li>
      ))}
    </ul>
  );
}
