import { useEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes, type FormEvent, type InputHTMLAttributes, type ReactNode, type Ref, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { CalendarDays, Check, Eye, EyeOff, X } from "lucide-react";
import { priorities, type Priority } from "../../../shared/config";
import { parseDay } from "../../../shared/dates";
import { errorText } from "../api";
import { language, locale, t } from "../i18n";
import type { Kind, Membership, Period } from "../types";

export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");
export const money = (amount: number, currency: string) => `${currency} ${amount.toLocaleString("en-US")}`;
const monthName = new Intl.DateTimeFormat(language === "en" ? "en-US" : locale, { month: "short", timeZone: "UTC" });
/** 25-Dec-2026, the way dates are written everywhere in the portal. */
export function day(value: string | null) {
  if (!value) return "–";
  const [y, m, d] = value.slice(0, 10).split("-");
  return `${d}-${monthName.format(new Date(Date.UTC(+y, +m - 1, 1)))}-${y}`;
}
export const months = (n: number) => (n === 1 ? t("1 month") : t("{n} months", { n }));
/** "Monthly", "3 months" and "1 year" in the chosen language; other plans keep the name they were given. */
export function planLabel(name: string) {
  const n = /^(\d+) months$/.exec(name)?.[1];
  return n ? months(Number(n)) : name === "Monthly" ? t("Monthly") : name === "1 year" ? t("1 year") : name;
}

const variants = {
  primary: "bg-brand text-silk shadow-[0_8px_22px_-10px_rgb(203_63_48/0.8)] enabled:hover:-translate-y-px enabled:hover:bg-brand-dark",
  plain: "glass enabled:hover:border-gold enabled:hover:bg-gold-soft",
  dark: "bg-navy text-silk enabled:hover:bg-navy-deep",
  danger: "border border-red-200 bg-silk text-red-700 enabled:hover:bg-red-50",
};
export const buttonClass = (variant: keyof typeof variants = "plain", className?: string) =>
  cn("inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50", variants[variant], className);
export function Button({ variant = "plain", className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants }) {
  return <button type={type} className={buttonClass(variant, className)} {...rest} />;
}

const tones = {
  red: "bg-brand-soft text-brand-dark",
  gold: "bg-gold-soft text-gold-dark",
  blue: "bg-sky-soft text-sky-dark",
  green: "bg-leaf-soft text-leaf-dark",
  grey: "bg-navy/7 text-ink/80",
  dark: "bg-navy text-silk",
};
export type Tone = keyof typeof tones;
export const IconBox = ({ tone = "gold", className, children }: { tone?: Tone; className?: string; children: ReactNode }) => (
  <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-xl", tones[tone], className)}>{children}</span>
);

export function Card({ title, icon, tone, action, children, className, delay = 0 }: { title?: ReactNode; icon?: ReactNode; tone?: Tone; action?: ReactNode; children: ReactNode; className?: string; delay?: number }) {
  return (
    <section className={cn("glass min-w-0 animate-reveal rounded-3xl p-5", className)} style={delay ? { animationDelay: `${Math.min(delay / 3, 150)}ms` } : undefined}>
      {(title || action) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && <IconBox tone={tone} className="size-8">{icon}</IconBox>}
            <h2 className="min-w-0 break-words font-semibold">{title}</h2>
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, action }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-6 flex animate-reveal flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-stretch gap-3">
        <span aria-hidden className="w-1 shrink-0 rounded-full bg-gradient-to-b from-brand to-gold" />
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </header>
  );
}

const field = "mt-1.5 block min-h-10 w-full rounded-2xl border border-navy/20 bg-silk px-4 py-2 text-sm text-ink outline-none transition placeholder:text-muted/70 focus:border-gold focus:shadow-[0_0_0_4px_rgb(241_169_52/0.25)]";
export function Field({ label, hint, className, children }: { label: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <label className={cn("block text-sm font-medium", className)}>
      {label}
      {children}
      {hint && <span className="mt-1 block text-xs font-normal text-muted">{hint}</span>}
    </label>
  );
}
export const Input = ({ className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) => <input className={cn(field, className)} {...rest} />;
export const Select = ({ className, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) => <select className={cn(field, className)} {...rest} />;
export const Textarea = ({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} className={cn(field, className)} {...rest} />;

const monthNames = Array.from({ length: 12 }, (_, i) => monthName.format(new Date(Date.UTC(2026, i, 1))));
type DateProps = { name?: string; value?: string; defaultValue?: string; onChange?: (day: string) => void; min?: string; max?: string; required?: boolean; className?: string; "aria-label"?: string };
/** Shows and reads 25-Dec-2026 on every device; the button opens the calendar. Gives "YYYY-MM-DD", or "" when empty. */
export function DateInput({ name, value, defaultValue = "", onChange, min, max, required, className, ...rest }: DateProps) {
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  const [typing, setTyping] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const calendar = useRef<HTMLInputElement>(null);
  const typed = typing === null ? current : typing.trim() ? parseDay(typing, monthNames) : "";
  const problem = typed === null ? t("Enter a date like {example}", { example: day("2026-12-25") })
    : typed && min && typed < min ? t("Choose {day} or later", { day: day(min) })
    : typed && max && typed > max ? t("Choose {day} or earlier", { day: day(max) }) : "";
  useEffect(() => field.current?.setCustomValidity(problem), [problem]);
  const set = (next: string) => { setOwn(next); if (next !== current) onChange?.(next); };
  return (
    <span className={cn("relative block", className)}>
      <Input
        ref={field} type="text" autoComplete="off" required={required} placeholder={t("Day-Month-Year")} className="pe-11" {...rest}
        value={typing ?? (current ? day(current) : "")}
        onChange={(e) => { setTyping(e.target.value); const next = e.target.value.trim() ? parseDay(e.target.value, monthNames) : ""; if (next !== null) set(next); }}
        onBlur={() => typed !== null && setTyping(null)}
      />
      {name && <input type="hidden" name={name} value={current} />}
      <input ref={calendar} type="date" tabIndex={-1} aria-hidden value={current} min={min} max={max} onChange={(e) => { setTyping(null); set(e.target.value); }} className="pointer-events-none absolute bottom-0 end-3 h-px w-px opacity-0" />
      <button type="button" aria-label={t("Open the calendar")} onClick={() => calendar.current?.showPicker()} className="absolute inset-y-0 end-0 grid w-10 place-items-center text-muted hover:text-brand"><CalendarDays size={17} /></button>
    </span>
  );
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <Input {...props} type={shown ? "text" : "password"} className="pe-11" />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? t("Hide password") : t("Show password")} className="absolute inset-y-0 end-0 grid w-10 place-items-center text-muted">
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
  <p role="alert" className="rounded-2xl bg-red-50 px-4 py-2.5 text-sm text-red-800">{children}</p>
);
export const Empty = ({ children }: { children: ReactNode }) => <p className="py-8 text-center text-sm text-muted">{children}</p>;
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn("skeleton rounded-3xl", className)} />;
/** Placeholder shapes while a list loads. */
export const Loading = ({ error }: { error?: string }) =>
  error ? <Alert>{error}</Alert> : (
    <div role="status" className="space-y-3">
      <span className="sr-only">{t("Loading")}</span>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} aria-hidden className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2"><Skeleton className="h-3.5 w-2/5" /><Skeleton className="h-3 w-3/5" /></div>
        </div>
      ))}
    </div>
  );
/** The same for a whole page. */
export const PageLoading = ({ error }: { error?: string }) =>
  error ? <Alert>{error}</Alert> : (
    <div role="status">
      <span className="sr-only">{t("Loading")}</span>
      <Skeleton className="mb-6 h-10 w-56" />
      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      <div className="grid gap-5 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
    </div>
  );

/** Form that shows server errors and blocks double submits. Values arrive as trimmed-by-server strings. */
export function Form({ onSubmit, submitLabel, children, footer, done }: { done?: string; onSubmit: (values: Record<string, string>) => Promise<unknown>; submitLabel: string; children: ReactNode; footer?: ReactNode }) {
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
      if (done) toast(done);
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
        <Button type="submit" variant="primary" disabled={busy}>{busy ? t("Please wait…") : submitLabel}</Button>
      </div>
    </form>
  );
}

/** Native dialog: focus trap and Esc come from the browser. Render it only while open. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} className={cn("max-h-[92dvh] max-w-none overflow-y-auto rounded-[1.75rem] bg-silk p-5 text-ink shadow-2xl sm:p-7", wide ? "w-[min(56rem,calc(100vw-1.5rem))]" : "w-[min(40rem,calc(100vw-1.5rem))]")}>
      <header className="mb-5 flex items-center justify-between gap-3">
        <h2 className="min-w-0 break-words text-xl font-bold">{title}</h2>
        <button type="button" onClick={onClose} aria-label={t("Close")} className="grid size-10 shrink-0 place-items-center rounded-full bg-navy/5 hover:bg-gold-soft"><X size={18} /></button>
      </header>
      {children}
    </dialog>
  );
}

export function ConfirmModal({ title, message, confirmLabel, onConfirm, onClose }: { title: string; message: ReactNode; confirmLabel: string; onConfirm: () => Promise<unknown>; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose}>
      <Form submitLabel={confirmLabel} onSubmit={onConfirm} footer={<Button onClick={onClose}>{t("Cancel")}</Button>}>
        <div className="text-sm text-muted">{message}</div>
      </Form>
    </Modal>
  );
}

const states = {
  ACTIVE: [t("Active"), "green"],
  EXPIRING: [t("Expiring soon"), "gold"],
  EXPIRED: [t("Expired"), "red"],
  UPCOMING: [t("Starts later"), "blue"],
  NONE: [t("No membership"), "grey"],
} as const;
export const Badge = ({ tone = "grey", children }: { tone?: Tone; children: ReactNode }) => (
  <span className={cn("inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", tones[tone])}>{children}</span>
);
export const StateBadge = ({ state }: { state: Membership["state"] }) => <Badge tone={states[state][1]}>{states[state][0]}</Badge>;
/** A first membership, or a client who came back. */
export const KindBadge = ({ kind }: { kind: Kind | null | undefined }) => (kind ? <Badge tone={kind === "NEW" ? "blue" : "green"}>{kind === "NEW" ? t("New") : t("Renewal")}</Badge> : null);
const priorityTones = { LOW: "grey", MEDIUM: "blue", HIGH: "gold", URGENT: "red" } as const;
export const PriorityBadge = ({ value }: { value: Priority }) => <Badge tone={priorityTones[value]}>{t(priorities[value])}</Badge>;

/** Pill tabs. */
export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="glass-inset no-scrollbar inline-flex max-w-full overflow-x-auto rounded-full p-1">
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)} className={cn("min-h-9 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition", value === key ? "bg-navy text-silk shadow-md" : "text-muted hover:text-ink")}>{text}</button>
      ))}
    </div>
  );
}

/** A number that counts up when it appears. */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString("en-US") }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame = 0;
    let start = 0;
    const tick = (time: number) => {
      start ||= time;
      const p = Math.min(1, (time - start) / 400);
      setShown(value * (1 - (1 - p) ** 3));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // Background tabs get no frames: make sure the true number is there anyway.
    const end = setTimeout(() => setShown(value), 500);
    return () => { cancelAnimationFrame(frame); clearTimeout(end); };
  }, [value]);
  return <span className="tabular-nums">{format(shown)}</span>;
}

// ---------- Short messages at the top right ----------

type Toast = { id: number; text: string; error: boolean };
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
const setToasts = (next: Toast[]) => { toasts = next; toastListeners.forEach((fn) => fn()); };
let nextToast = 1;
export function toast(text: string, error = false) {
  const id = nextToast++;
  setToasts([...toasts, { id, text, error }].slice(-3));
  setTimeout(() => setToasts(toasts.filter((t) => t.id !== id)), error ? 7000 : 3500);
}
export function Toasts() {
  const shown = useSyncExternalStore((fn) => (toastListeners.add(fn), () => void toastListeners.delete(fn)), () => toasts);
  return (
    <div aria-live="polite" className="no-print pointer-events-none fixed end-4 top-20 z-50 grid w-[min(22rem,calc(100vw-2rem))] gap-2">
      {shown.map((t) => (
        <p key={t.id} className={cn("flex animate-pop items-center gap-3 rounded-2xl bg-silk px-4 py-3 text-sm font-medium shadow-xl ring-1", t.error ? "text-red-800 ring-red-200" : "ring-navy/10")}>
          <IconBox tone={t.error ? "red" : "green"} className="size-7">{t.error ? <X size={15} /> : <Check size={15} />}</IconBox><span className="min-w-0 break-words">{t.text}</span>
        </p>
      ))}
    </div>
  );
}

const periodStates = { ACTIVE: [t("Running"), "green"], UPCOMING: [t("Starts later"), "blue"], ENDED: [t("Ended"), "grey"] } as const;

/** Every membership with its dates, and what was paid for it. */
export function History({ periods, currency, onDelete }: { periods: Period[]; currency: string; onDelete?: (id: string) => void }) {
  if (!periods.length) return <Empty>{t("No memberships yet.")}</Empty>;
  return (
    <ul className="divide-y divide-line">
      {periods.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 text-sm">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 font-medium">{planLabel(p.planName)} <KindBadge kind={p.kind} /> <Badge tone={periodStates[p.state][1]}>{periodStates[p.state][0]}</Badge></div>
            <div className="text-muted">{t("{startDate} to {endDate}", { startDate: day(p.startDate), endDate: day(p.endDate) })}</div>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
            <span><span className="text-muted">{t("Price")}</span> {money(p.price, currency)}</span>
            {p.paid !== null && <span><span className="text-muted">{t("Paid")}</span> {minor(p.paid, currency)}</span>}
            {p.due !== null && (p.due > 0 ? <span className="font-semibold text-red-800">{t("Left to pay")} {minor(p.due, currency)}</span> : <Badge tone="green">{t("Fully paid")}</Badge>)}
            {onDelete && <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => onDelete(p.id)}>{t("Remove")}</button>}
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
  return <span aria-hidden className={cn(shape, "grid place-items-center bg-gradient-to-br from-gold-soft to-brand-soft font-semibold text-brand-dark", !/size-(7|8|9)\b/.test(size) ? "text-sm" : "text-xs")}>{initials}</span>;
}

/** Amounts in minor units: 21000 → AED 210.00 */
export const minor = (amount: number, currency: string) => `${currency} ${(amount / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const clock = (value: string, timeZone: string) => new Date(value).toLocaleTimeString(language === "en" ? "en-US" : locale, { hour: "numeric", minute: "2-digit", timeZone });
export const dateTime = (value: string, timeZone: string) => new Date(value).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone });
export const today = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
export const shiftDay = (value: string, days: number) => new Date(Date.parse(`${value}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const weekday = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });

export const Checkbox = ({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) => (
  <label className="flex min-h-10 items-center gap-3 text-sm font-medium"><input type="checkbox" className="size-4 accent-brand" {...rest} /> {label}</label>
);

export const duration = (minutes: number) => t("{n} h {n2} min", { n: Math.floor(minutes / 60), n2: minutes % 60 });
/** A quiet text button inside lists. */
export const TextButton = ({ danger, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) => (
  <button type="button" className={cn("min-h-8 font-semibold hover:underline disabled:opacity-50", danger ? "text-red-700" : "text-brand", className)} {...rest} />
);
