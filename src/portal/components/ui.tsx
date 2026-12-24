import { useEffect, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Eye, EyeOff, X } from "lucide-react";
import { errorText } from "../api";
import type { Membership } from "../types";

export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");
export const money = (amount: number, currency: string) => `${currency} ${amount.toLocaleString("en-PK")}`;
export const day = (value: string | null) =>
  value ? new Date(`${value.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";
export const months = (n: number) => (n === 1 ? "1 month" : `${n} months`);

const variants = {
  primary: "bg-brand text-white hover:bg-brand-dark",
  plain: "border border-line bg-white hover:bg-canvas",
  danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
};
export function Button({ variant = "plain", className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants }) {
  return <button type={type} className={cn("inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition disabled:opacity-50", variants[variant], className)} {...rest} />;
}

export function Card({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border border-line bg-white p-5", className)}>
      {(title || action) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">{title}</h2>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </header>
  );
}

const field = "mt-1.5 block min-h-10 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink placeholder:text-muted/70 focus:border-brand";
export function Field({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cn("block text-sm font-medium", className)}>
      {label}
      {children}
      {hint && <span className="mt-1 block text-xs font-normal text-muted">{hint}</span>}
    </label>
  );
}
export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) => <input className={cn(field, className)} {...rest} />;
export const Select = ({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cn(field, className)} {...rest} />;
export const Textarea = ({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} className={cn(field, className)} {...rest} />;

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <Input {...props} type={shown ? "text" : "password"} className="pr-11" />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 grid w-10 place-items-center text-muted">
        {shown ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </span>
  );
}

const alphabet = "abcdefghjkmnpqrstuvwxyz";
/** A password the owner can read out: 8 letters and 3 digits, without look-alike characters. */
export function generatePassword() {
  const pick = (chars: string, n: number) => {
    let out = "";
    while (out.length < n) {
      const byte = crypto.getRandomValues(new Uint8Array(1))[0];
      if (byte < 256 - (256 % chars.length)) out += chars[byte % chars.length];
    }
    return out;
  };
  return `${pick(alphabet, 4)}-${pick(alphabet, 4)}-${pick("23456789", 3)}`;
}

export const Alert = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{children}</p>
);
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-8 text-center text-sm text-muted">{children}</p>;
export const Loading = ({ error }: { error?: string }) => (error ? <Alert>{error}</Alert> : <p className="py-10 text-center text-sm text-muted">Loading…</p>);

/** Form that shows server errors and blocks double submits. Values arrive as trimmed-by-server strings. */
export function Form({ onSubmit, submitLabel, children, footer }: { onSubmit: (values: Record<string, string>) => Promise<unknown>; submitLabel: string; children: ReactNode; footer?: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      await onSubmit(values);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {children}
      {error && <Alert>{error}</Alert>}
      <div className="flex flex-wrap justify-end gap-2">
        {footer}
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "Please wait…" : submitLabel}</Button>
      </div>
    </form>
  );
}

/** Native dialog: focus trap and Esc come from the browser. Render it only while open. */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} className="max-h-[90dvh] w-[min(40rem,calc(100vw-2rem))] overflow-y-auto rounded-xl bg-white p-6 text-ink">
      <header className="mb-5 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg hover:bg-canvas"><X size={18} /></button>
      </header>
      {children}
    </dialog>
  );
}

export function ConfirmModal({ title, message, confirmLabel, onConfirm, onClose }: { title: string; message: ReactNode; confirmLabel: string; onConfirm: () => Promise<unknown>; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <Form submitLabel={confirmLabel} onSubmit={onConfirm} footer={<Button onClick={onClose}>Cancel</Button>}>
        <div className="text-sm text-muted">{message}</div>
      </Form>
    </Modal>
  );
}

const states = {
  ACTIVE: ["Active", "bg-emerald-100 text-emerald-900"],
  EXPIRING: ["Expiring soon", "bg-amber-100 text-amber-900"],
  EXPIRED: ["Expired", "bg-red-100 text-red-900"],
  UPCOMING: ["Starts later", "bg-sky-100 text-sky-900"],
  NONE: ["No membership", "bg-slate-100 text-slate-700"],
} as const;
export const Badge = ({ className, children }: { className: string; children: ReactNode }) => (
  <span className={cn("inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", className)}>{children}</span>
);
export const StateBadge = ({ state }: { state: Membership["state"] }) => <Badge className={states[state][1]}>{states[state][0]}</Badge>;

export function History({ periods, currency, onDelete }: { periods: { id: string; planName: string; price: number; startDate: string; endDate: string }[]; currency: string; onDelete?: (id: string) => void }) {
  if (!periods.length) return <Empty>No memberships yet.</Empty>;
  return (
    <ul className="divide-y divide-line">
      {periods.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 text-sm">
          <div>
            <div className="font-medium">{p.planName}</div>
            <div className="text-muted">{day(p.startDate)} to {day(p.endDate)}</div>
          </div>
          <div className="flex items-center gap-3">
            <span className="tabular-nums">{money(p.price, currency)}</span>
            {onDelete && <button type="button" className="text-sm font-medium text-red-700 hover:underline" onClick={() => onDelete(p.id)}>Remove</button>}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Asks Cloudinary for a small version, so lists stay light. */
export const thumbnail = (url: string, fit: "fill" | "fit" = "fill") => url.replace("/upload/", `/upload/c_${fit},w_200,h_200,q_auto,f_auto/`);

export function Avatar({ name, url, size = "size-10", fit = "fill" }: { name: string; url: string | null; size?: string; fit?: "fill" | "fit" }) {
  const shape = cn("shrink-0 rounded-full", size);
  if (url) return <img src={thumbnail(url, fit)} alt="" loading="lazy" className={cn(shape, "bg-canvas", fit === "fit" ? "object-contain" : "object-cover")} />;
  const initials = name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
  return <span aria-hidden className={cn(shape, "grid place-items-center bg-brand-soft text-sm font-semibold text-brand-dark")}>{initials}</span>;
}
