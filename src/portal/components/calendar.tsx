/** The portal's own calendar: for a day and for a month. The same on every device, and always knows today at the gym. */
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { addDays, parseDay } from "../../../shared/dates";
import { isRtl, locale, t } from "../i18n";
import { cn, day, Input, monthName, today } from "./ui";

const utc = (y: number, m: number, d = 1) => new Date(Date.UTC(y, m, d));
const monthNames = Array.from({ length: 12 }, (_, i) => monthName.format(utc(2026, i)));
// 5 January 2026 was a Monday: the week in the Emirates starts then.
const weekdays = Array.from({ length: 7 }, (_, i) => ({ short: utc(2026, 0, 5 + i).toLocaleDateString(locale, { weekday: "narrow", timeZone: "UTC" }), long: utc(2026, 0, 5 + i).toLocaleDateString(locale, { weekday: "long", timeZone: "UTC" }) }));
const monthTitle = (month: string) => utc(+month.slice(0, 4), +month.slice(5, 7) - 1).toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" });
/** Moves by months and stays inside the month: 31 January + 1 is 28 February. */
function addMonths(value: string, n: number) {
  const [y, m, d] = value.split("-").map(Number);
  const last = utc(y, m + n, 0).getUTCDate();
  return utc(y, m - 1 + n, Math.min(d, last)).toISOString().slice(0, 10);
}

let zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** The gym's timezone, so that "today" is the gym's day and not the computer's. */
export const setCalendarZone = (timezone: string) => void (zone = timezone);

const WIDTH = 312;
const HEIGHT = 400;
type View = "days" | "months" | "years";
type CalendarProps = { value: string; min?: string; max?: string; onPick: (day: string) => void; onClear?: () => void; monthOnly?: boolean };

function Calendar({ value, min = "1900-01-01", max = "2100-12-31", onPick, onClear, monthOnly }: CalendarProps) {
  const now = today(zone);
  const [cursor, setCursor] = useState(() => [min, max, value || now].sort()[1]);
  const [view, setView] = useState<View>(monthOnly ? "months" : "days");
  const focused = useRef<HTMLButtonElement>(null);
  useEffect(() => focused.current?.focus(), [cursor, view]);

  const month = cursor.slice(0, 7);
  const year = Number(cursor.slice(0, 4));
  const firstYear = Math.floor(year / 12) * 12;
  const go = (next: string) => setCursor([min, max, next].sort()[1]);
  /** The arrow buttons move one page: a month, a year or twelve years. */
  const page = (direction: number) => go(addMonths(cursor, direction * { days: 1, months: 12, years: 144 }[view]));
  const canPage = (direction: number) => {
    const edge = view === "days" ? month : view === "months" ? `${year}` : String(direction < 0 ? firstYear : firstYear + 11);
    return direction < 0 ? min.slice(0, edge.length) < edge : max.slice(0, edge.length) > edge;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const side = isRtl ? -1 : 1;
    const row = view === "days" ? 7 : 3;
    const steps = ({ ArrowRight: side, ArrowLeft: -side, ArrowDown: row, ArrowUp: -row } as Record<string, number>)[e.key];
    if (e.key === "PageUp" || e.key === "PageDown") page(e.key === "PageUp" ? -1 : 1);
    else if (steps) go(view === "days" ? addDays(cursor, steps) : addMonths(cursor, steps * (view === "months" ? 1 : 12)));
    else return;
    e.preventDefault();
  };
  const cell = (key: string, label: ReactNode, name: string, state: { chosen: boolean; now: boolean; at: boolean; off: boolean }, pick: () => void, big?: boolean) => (
    <button key={key} type="button" ref={state.at ? focused : undefined} tabIndex={state.at ? 0 : -1} disabled={state.off} aria-label={name} aria-pressed={state.chosen} aria-current={state.now ? "date" : undefined} onClick={pick}
      className={cn("grid place-items-center text-sm tabular-nums transition disabled:text-muted/40", big ? "h-12 rounded-2xl" : "mx-auto size-10 rounded-full", state.chosen ? "bg-brand font-bold text-silk" : cn("enabled:hover:bg-gold-soft", state.now && "font-bold text-brand ring-1 ring-inset ring-brand"))}
    >{label}</button>
  );
  const start = `${month}-01`;
  const offset = (utc(year, +month.slice(5) - 1).getUTCDay() + 6) % 7;
  const days = utc(year, +month.slice(5), 0).getUTCDate();

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-1">
        <button type="button" aria-label={t("Back")} disabled={!canPage(-1)} onClick={() => page(-1)} className="grid size-10 place-items-center rounded-full hover:bg-gold-soft disabled:opacity-30"><ChevronLeft size={18} className="rtl:-scale-x-100" /></button>
        <button type="button" aria-live="polite" onClick={() => setView(view === "days" ? "months" : view === "months" ? "years" : monthOnly ? "months" : "days")} className="flex min-h-10 items-center gap-1.5 rounded-full px-3 font-semibold hover:bg-gold-soft">
          {view === "days" ? monthTitle(month) : view === "months" ? year : <bdi dir="ltr">{firstYear} – {firstYear + 11}</bdi>}<ChevronDown size={15} className={cn("text-muted transition", view === "years" && "rotate-180")} />
        </button>
        <button type="button" aria-label={t("Next")} disabled={!canPage(1)} onClick={() => page(1)} className="grid size-10 place-items-center rounded-full hover:bg-gold-soft disabled:opacity-30"><ChevronRight size={18} className="rtl:-scale-x-100" /></button>
      </div>
      <div onKeyDown={onKeyDown} className="min-h-[17rem]">
        {view === "days" && (
          <div className="grid grid-cols-7 gap-y-0.5">
            {weekdays.map((w) => <span key={w.long} title={w.long} className="pb-1 text-center text-xs font-semibold text-muted">{w.short}</span>)}
            {Array.from({ length: offset }, (_, i) => <span key={`gap${i}`} />)}
            {Array.from({ length: days }, (_, i) => addDays(start, i)).map((d, i) => cell(d, i + 1, day(d), { chosen: d === value, now: d === now, at: d === cursor, off: d < min || d > max }, () => onPick(d)))}
          </div>
        )}
        {view === "months" && (
          <div className="grid grid-cols-3 gap-2">
            {monthNames.map((name, i) => {
              const m = `${String(year).padStart(4, "0")}-${String(i + 1).padStart(2, "0")}`;
              return cell(m, name, `${name} ${year}`, { chosen: m === value.slice(0, 7), now: m === now.slice(0, 7), at: m === month, off: m < min.slice(0, 7) || m > max.slice(0, 7) }, () => { if (monthOnly) return onPick(`${m}-01`); go(addMonths(cursor, i + 1 - Number(month.slice(5)))); setView("days"); }, true);
            })}
          </div>
        )}
        {view === "years" && (
          <div className="grid grid-cols-3 gap-2">
            {Array.from({ length: 12 }, (_, i) => firstYear + i).map((y) => cell(String(y), y, String(y), { chosen: String(y) === value.slice(0, 4), now: String(y) === now.slice(0, 4), at: y === year, off: String(y) < min.slice(0, 4) || String(y) > max.slice(0, 4) }, () => { go(addMonths(cursor, (y - year) * 12)); setView("months"); }, true))}
          </div>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-3 text-sm">
        <button type="button" disabled={now < min || now > max} onClick={() => onPick(now)} className="min-h-9 rounded-full bg-gold-soft px-3.5 font-semibold text-gold-dark hover:bg-gold/30 disabled:opacity-40">{monthOnly ? t("This month") : t("Today, {date}", { date: day(now) })}</button>
        {onClear && value && <button type="button" onClick={onClear} className="min-h-9 rounded-full px-3 font-semibold text-muted hover:text-brand">{t("Clear")}</button>}
      </div>
    </div>
  );
}

/** The button inside a field with its calendar, which opens above everything: also in a form that scrolls. */
function CalendarButton({ onPick, onClear, ...props }: CalendarProps) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const close = () => box.current?.hidePopover();
  /** Under the field, or above it when there is no room; on a phone in the middle. */
  const open = () => {
    const field = button.current!.parentElement!.getBoundingClientRect();
    const below = field.bottom + 8 + HEIGHT <= innerHeight;
    const left = isRtl ? field.right - WIDTH : field.left;
    setPlace(innerWidth < 640 ? { inset: 0, margin: "auto" } : { margin: 0, inset: "auto", left: Math.max(8, Math.min(left, innerWidth - WIDTH - 8)), top: below ? field.bottom + 8 : Math.max(8, field.top - 8 - HEIGHT) });
  };
  useEffect(() => {
    if (!place) return;
    // The field would scroll away from under it.
    const scrolled = (e: Event) => !box.current?.contains(e.target as Node) && close();
    window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", scrolled, true); window.removeEventListener("resize", close); };
  }, [place]);
  return (
    <>
      <button ref={button} type="button" popoverTarget={id} aria-label={t("Open the calendar")} className="absolute inset-y-0 end-0 grid w-10 place-items-center text-muted hover:text-brand"><CalendarDays size={17} /></button>
      {/* A press between the days must not reach the field's label. */}
      <div ref={box} id={id} popover="auto" role="dialog" aria-label={t("Calendar")} onClick={(e) => e.preventDefault()} onBeforeToggle={(e) => e.newState === "open" && open()} onToggle={(e) => (e.newState === "open" ? box.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus() : setPlace(null))}
        style={{ width: WIDTH, ...place }} className="fixed h-fit rounded-3xl border border-line bg-silk p-4 text-start font-normal text-ink shadow-[0_24px_60px_-20px_rgb(26_31_41/0.45)] open:animate-pop backdrop:bg-transparent max-sm:backdrop:bg-navy-deep/55"
      >
        {place && <Calendar {...props} onPick={(next) => { onPick(next); close(); }} onClear={onClear && (() => { onClear(); close(); })} />}
      </div>
    </>
  );
}

type DateProps = { name?: string; value?: string; defaultValue?: string; onChange?: (day: string) => void; min?: string; max?: string; required?: boolean; className?: string; "aria-label"?: string };
/** Shows and reads 25-Dec-2026 on every device; the button opens the calendar. Gives "YYYY-MM-DD", or "" when empty. */
export function DateInput({ name, value, defaultValue = "", onChange, min, max, required, className, ...rest }: DateProps) {
  const [own, setOwn] = useState(defaultValue);
  const current = value ?? own;
  const [typing, setTyping] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const typed = typing === null ? current : typing.trim() ? parseDay(typing, monthNames) : "";
  const problem = typed === null ? t("Enter a date like {example}", { example: day("2026-12-25") })
    : typed && min && typed < min ? t("Choose {day} or later", { day: day(min) })
    : typed && max && typed > max ? t("Choose {day} or earlier", { day: day(max) }) : "";
  useEffect(() => field.current?.setCustomValidity(problem), [problem]);
  const set = (next: string) => { setOwn(next); if (next !== current) onChange?.(next); };
  const pick = (next: string) => { setTyping(null); set(next); };
  return (
    <span className={cn("relative block", className)}>
      <Input
        ref={field} type="text" autoComplete="off" required={required} placeholder={t("Day-Month-Year")} className="pe-11" {...rest}
        value={typing ?? (current ? day(current) : "")}
        onChange={(e) => { setTyping(e.target.value); const next = e.target.value.trim() ? parseDay(e.target.value, monthNames) : ""; if (next !== null) set(next); }}
        onBlur={() => typed !== null && setTyping(null)}
      />
      {name && <input type="hidden" name={name} value={current} />}
      <CalendarButton value={current} min={min} max={max} onPick={pick} onClear={required ? undefined : () => pick("")} />
    </span>
  );
}

/** A month such as "2026-12", chosen in the same calendar. */
export function MonthInput({ value, max, onChange, className, "aria-label": label }: { value: string; max?: string; onChange: (month: string) => void; className?: string; "aria-label": string }) {
  return (
    <span className={cn("relative block", className)}>
      <Input aria-label={label} readOnly value={monthTitle(value)} className="mt-0! pe-11" />
      <CalendarButton monthOnly value={`${value}-01`} max={max && `${max}-28`} onPick={(d) => onChange(d.slice(0, 7))} />
    </span>
  );
}
