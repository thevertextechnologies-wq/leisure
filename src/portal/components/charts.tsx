import { createContext, use, useEffect, useRef, useState, type ReactNode } from "react";
import { locale, t } from "../i18n";
import { cn, IconBox, type Tone, toneClass } from "./ui";

/** Visits over a few days: line with soft area, value on hover, focus or tap. */
export function DayChart({ data, height = 220 }: { data: { day: string; count: number }[]; height?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const pad = { top: 18, right: 26, bottom: 28, left: 34 };
  const peak = Math.max(...data.map((d) => d.count));
  const step = Math.max(1, Math.ceil(peak / 4));
  const top = step * 4;
  const x = (i: number) => pad.left + (i / Math.max(1, data.length - 1)) * (width - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - v / top) * (height - pad.top - pad.bottom);
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i)},${y(d.count)}`).join(" ");
  const label = (day: string, options: Intl.DateTimeFormatOptions) => new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { timeZone: "UTC", ...options });
  const words = (n: number) => n === 1 ? t("1 visit") : t("{n} visits", { n });
  const shown = active === null ? null : data[active];
  return (
    <div ref={box} dir="ltr" className="relative" onPointerLeave={() => setActive(null)}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full" role="group" aria-label={t("Visits per day")}>
        <defs><linearGradient id="day-area" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#f1a934" stopOpacity="0.38" /><stop offset="1" stopColor="#f1a934" stopOpacity="0.03" /></linearGradient></defs>
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i}><line x1={pad.left} x2={width - pad.right} y1={y(i * step)} y2={y(i * step)} stroke="#1a1f29" strokeOpacity="0.09" /><text x={pad.left - 10} y={y(i * step) + 4} textAnchor="end" className="fill-muted text-xs tabular-nums">{i * step}</text></g>
        ))}
        <path d={`${line} L${x(data.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill="url(#day-area)" />
        <path d={line} fill="none" stroke="var(--color-brand)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {active !== null && <line x1={x(active)} x2={x(active)} y1={pad.top} y2={y(0)} stroke="#1a1f29" strokeOpacity="0.35" strokeDasharray="3 3" />}
        {data.map((d, i) => (
          <g key={d.day}>
            <circle cx={x(i)} cy={y(d.count)} r={active === i ? 6 : 4} fill="var(--color-brand)" stroke="#fffdf9" strokeWidth="2" />
            <text x={x(i)} y={height - 8} textAnchor="middle" className="fill-muted text-xs">{label(d.day, { weekday: "short" })}</text>
            <rect x={x(i) - (width - pad.left) / data.length / 2} y={0} width={(width - pad.left) / data.length} height={height} fill="transparent" tabIndex={0} role="img" aria-label={`${label(d.day, { weekday: "long", day: "numeric", month: "short" })}: ${words(d.count)}`} className="outline-none" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)} />
          </g>
        ))}
      </svg>
      {shown && active !== null && (
        <div aria-hidden className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-navy px-3 py-1.5 text-center text-xs text-silk shadow-lg" style={{ left: Math.min(width - 60, Math.max(60, x(active))), top: Math.max(0, y(shown.count) - 58) }}>
          <b className="block text-sm">{words(shown.count)}</b>{label(shown.day, { weekday: "short", day: "numeric", month: "short" })}
        </div>
      )}
    </div>
  );
}

/** One measure per row, drawn as a table: the value is always readable next to its bar. */
export function BarTable({ head, rows }: { head: [string, string]; rows: { label: string; value: number; text: string }[] }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <table className="w-full text-sm">
      <thead className="sr-only"><tr><th>{head[0]}</th><th>{head[1]}</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} title={`${r.label}: ${r.text}`} className="hover:bg-gold-soft/60">
            <th scope="row" className="w-px max-w-32 truncate py-1.5 pe-4 text-start font-normal text-muted">{r.label}</th>
            <td className="py-1.5">
              <span className="flex items-center gap-3">
                <span className="h-3.5 flex-1"><span className="block h-full origin-left rtl:origin-right animate-grow rounded-e bg-(--tone,var(--color-sky))" style={{ width: `${(r.value / max) * 100}%` }} /></span>
                <span className="text-end tabular-nums">{r.text}</span>
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Fixed order, checked for colour blindness next to each other and on the card's background. */
export const chartColors = ["#3572a6", "#e39a1f", "#7a4fb5", "#1f9d8b", "#cb3f30"];
/** Colours with a meaning: the same in every graph. */
export const stateColors = { good: "#1f9d8b", soon: "#e39a1f", bad: "#cb3f30", info: "#3572a6", none: "#a9adb5" };

/** One plain sentence above a graph: what it tells you. */
export const Hint = ({ children }: { children: string }) => <p className="-mt-2 mb-4 text-sm text-muted">{children}</p>;

export type Part = { label: string; value: number; color: string };

/** Names with colours in fixed order. More than five: the smallest go together. */
export function asParts(rows: { label: string; value: number }[]): Part[] {
  const own = rows.length > 5 ? rows.slice(0, 4) : rows;
  const rest = rows.slice(own.length).reduce((sum, r) => sum + r.value, 0);
  return [...own.map((r, i) => ({ ...r, color: chartColors[i] })), ...(rest ? [{ label: t("Other"), value: rest, color: stateColors.none }] : [])];
}

/** Parts of a whole, with every number in the legend. The middle shows the total, or the part that is pointed at. */
/** Everything inside draws its circles small. */
const Small = createContext(false);
/** A narrow tile for one circle, so that several fit next to each other. */
export const PieTile = ({ title, icon, tone, className, children }: { title: string; icon: ReactNode; tone: Tone; className?: string; children: ReactNode }) => (
  <section className={cn("tone-tile flex flex-col rounded-2xl p-2.5", toneClass[tone], className)}>
    <header className="mb-2 flex min-h-24 flex-col items-center gap-1.5 text-center"><IconBox filled tone={tone} className="size-7">{icon}</IconBox><h2 className="max-w-full break-words text-sm font-semibold leading-tight">{title}</h2></header>
    <Small value={true}>{children}</Small>
  </section>
);

export function Donut({ parts, total: caption, format = (n) => n.toLocaleString("en-US"), empty }: { parts: Part[]; total: string; format?: (n: number) => string; empty: string }) {
  const small = use(Small);
  const [active, setActive] = useState<string | null>(null);
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const share = (value: number) => `${Math.round((value / total) * 100)}%`;
  const drawn = parts.filter((p) => p.value > 0);
  const shown = drawn.find((p) => p.label === active);
  const radius = 56;
  const around = 2 * Math.PI * radius;
  const gap = drawn.length > 1 ? 2 : 0;
  const middle = format(shown?.value ?? total);
  let before = 0;
  return (
    <div className="flex flex-col items-center gap-4" onPointerLeave={() => setActive(null)}>
      <div className={cn("relative", small ? "size-28 lg:size-24 2xl:size-32" : "size-44")}>
        <svg viewBox="0 0 144 144" className="size-full -rotate-90" role="group" aria-label={`${caption}: ${format(total)}`}>
          <circle cx="72" cy="72" r={radius} fill="none" stroke="#1a1f29" strokeOpacity="0.07" strokeWidth="22" />
          {drawn.map((p) => {
            const length = (p.value / total) * around;
            const offset = -before;
            before += length;
            return (
              <circle key={p.label} cx="72" cy="72" r={radius} fill="none" stroke={p.color} strokeWidth={active === p.label ? 27 : 22} strokeDasharray={`${Math.max(1, length - gap)} ${around}`} strokeDashoffset={offset}
                className="outline-none transition-all duration-500" tabIndex={0} role="img" aria-label={`${p.label}: ${format(p.value)}, ${share(p.value)}`}
                onPointerEnter={() => setActive(p.label)} onPointerDown={() => setActive(p.label)} onFocus={() => setActive(p.label)} onBlur={() => setActive(null)} />
            );
          })}
        </svg>
        <div aria-hidden className="pointer-events-none absolute inset-[21%] flex flex-col items-center justify-center text-center">
          <b className={middle.length > 9 ? (small ? "text-[0.7rem]" : "text-sm") : middle.length > 6 ? (small ? "text-xs" : "text-lg") : small ? "text-xl" : "text-3xl"}>{middle}</b>
          <span className={cn("line-clamp-2 text-muted", small ? "text-[0.65rem] leading-tight" : "text-xs")}>{shown ? `${shown.label}, ${share(shown.value)}` : caption}</span>
        </div>
      </div>
      {!total ? <p className="text-center text-sm text-muted">{empty}</p> : (
        <ul className={small ? "w-full space-y-1 text-xs" : "flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-sm"}>
          {parts.map((p) => (
            <li key={p.label} className="flex min-w-0 items-center gap-1.5" title={p.label} onPointerEnter={() => setActive(p.label)}>
              <span aria-hidden className={cn("shrink-0 rounded-full", small ? "size-2" : "size-2.5")} style={{ background: p.color }} /><span className="truncate text-muted">{p.label}</span><b className={cn("tabular-nums", small && "ms-auto shrink-0")}>{format(p.value)}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A round step, so that four of them reach the highest value. */
function roundStep(peak: number) {
  const raw = Math.max(1, peak / 4);
  const size = 10 ** Math.floor(Math.log10(raw));
  return Math.ceil([1, 2, 2.5, 5, 10].find((n) => n * size >= raw)! * size);
}
const short = (n: number) => n.toLocaleString("en-US", { notation: n >= 10_000 ? "compact" : "standard" });

/** Columns side by side, or on top of each other. `title` is the full name for the tooltip. With `onPick` they can be pressed. `numbers` stand above them. */
export function Columns({ label, rows, series, stacked, format = (n) => n.toLocaleString("en-US"), height = 230, picked, onPick, numbers = !!onPick }: {
  numbers?: boolean; picked?: number; onPick?: (row: number) => void;
  label: string; rows: { label: string; title?: string; values: number[] }[]; series: { name: string; color: string }[]; stacked?: boolean; format?: (n: number) => string; height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const pad = { top: numbers ? 24 : 12, right: 6, bottom: 26, left: 40 };
  const reach = (values: number[]) => (stacked ? values.reduce((a, b) => a + b, 0) : Math.max(...values));
  const step = roundStep(Math.max(0, ...rows.map((r) => reach(r.values))));
  const y = (v: number) => pad.top + (1 - v / (step * 4)) * (height - pad.top - pad.bottom);
  const band = (width - pad.left - pad.right) / Math.max(1, rows.length);
  const bars = stacked ? 1 : series.length;
  const bar = Math.max(3, Math.min(24, (band * 0.7) / bars - 2));
  const middle = (i: number) => pad.left + band * (i + 0.5);
  // Names that do not fit side by side are left out; the tooltip has them all.
  const longest = Math.min(12, Math.max(...rows.map((r) => r.label.length), 1));
  const every = Math.max(1, Math.ceil((longest * 7 + 8) / band));
  /** Rounded on top, square at the bottom. */
  const column = (x: number, from: number, to: number, round: boolean) => {
    const r = round ? Math.min(4, bar / 2, from - to) : 0;
    return `M${x},${from} V${to + r} Q${x},${to} ${x + r},${to} H${x + bar - r} Q${x + bar},${to} ${x + bar},${to + r} V${from} Z`;
  };
  const shown = active === null ? undefined : rows[active];
  return (
    <div>
      {series.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {series.map((s) => <li key={s.name} className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full" style={{ background: s.color }} />{s.name}</li>)}
        </ul>
      )}
      <div ref={box} dir="ltr" className="relative" onPointerLeave={() => setActive(null)}>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full" role="group" aria-label={label}>
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}><line x1={pad.left} x2={width - pad.right} y1={y(i * step)} y2={y(i * step)} stroke="#1a1f29" strokeOpacity="0.09" /><text x={pad.left - 8} y={y(i * step) + 4} textAnchor="end" className="fill-muted text-xs tabular-nums">{short(i * step)}</text></g>
          ))}
          {rows.map((r, i) => {
            let base = 0;
            const last = r.values.reduce((found, v, n) => (v > 0 ? n : found), -1);
            return (
              <g key={i}>
                {picked === i && <rect x={middle(i) - band / 2 + 1} y={2} width={band - 2} height={height - 4} fill="#f1a934" fillOpacity="0.2" stroke="#e39a1f" strokeOpacity="0.6" rx="8" />}
                {active === i && <rect x={middle(i) - band / 2} y={pad.top} width={band} height={height - pad.top - pad.bottom} fill="#1a1f29" fillOpacity="0.05" rx="6" />}
                {r.values.map((v, n) => {
                  if (!v) return null;
                  const x = stacked ? middle(i) - bar / 2 : middle(i) - (bars * (bar + 2) - 2) / 2 + n * (bar + 2);
                  const from = y(base) - (base ? 2 : 0);
                  if (stacked) base += v;
                  return <path key={n} d={column(x, from, Math.min(from - 1, y(stacked ? base : v)), !stacked || n === last)} fill={series[n].color} />;
                })}
                {numbers && reach(r.values) > 0 && <text x={middle(i)} y={y(reach(r.values)) - 6} textAnchor="middle" className="fill-ink text-xs font-semibold tabular-nums">{format(reach(r.values))}</text>}
                {(picked === undefined ? i % every === 0 : (i - picked) % every === 0) && <text x={middle(i)} y={height - 8} textAnchor="middle" className="fill-muted text-xs">{r.label.length > 12 ? `${r.label.slice(0, 11)}…` : r.label}</text>}
                <rect x={middle(i) - band / 2} y={0} width={band} height={height} fill="transparent" tabIndex={0} role={onPick ? "button" : "img"} aria-pressed={onPick && picked === i} onClick={() => onPick?.(i)} onKeyDown={(e) => { if (onPick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onPick(i); } }} aria-label={`${r.title ?? r.label}: ${series.map((s, n) => `${s.name} ${format(r.values[n])}`).join(", ")}`} className={onPick ? "cursor-pointer outline-none focus-visible:stroke-gold" : "outline-none"} onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)} />
              </g>
            );
          })}
        </svg>
        {shown && active !== null && (
          <div aria-hidden className="pointer-events-none absolute z-10 w-max max-w-48 -translate-x-1/2 -translate-y-full rounded-xl bg-navy px-3 py-1.5 text-xs text-silk shadow-lg" style={{ left: Math.min(width - 80, Math.max(80, middle(active))), top: Math.max(56, y(reach(shown.values)) - 8) }}>
            <span className="block">{shown.title ?? shown.label}</span>
            {series.map((s, n) => <span key={s.name} className="flex items-center gap-1.5"><span className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />{s.name}<b className="ms-auto ps-2 tabular-nums">{format(shown.values[n])}</b></span>)}
          </div>
        )}
      </div>
    </div>
  );
}

/** One value over time on a scale that fits it, such as a weight. */
export function TrendLine({ label, points, format }: { label: string; points: { title: string; value: number }[]; format: (n: number) => string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, entry.contentRect.width)));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  const height = 230;
  const pad = { top: 14, right: 16, bottom: 14, left: 44 };
  const values = points.map((p) => p.value);
  const low = Math.floor(Math.min(...values) - 1);
  const step = Math.max(1, Math.ceil((Math.max(...values) + 1 - low) / 4));
  const x = (i: number) => (points.length === 1 ? (pad.left + width - pad.right) / 2 : pad.left + 8 + (i / (points.length - 1)) * (width - pad.left - pad.right - 16));
  const y = (v: number) => pad.top + (1 - (v - low) / (step * 4)) * (height - pad.top - pad.bottom);
  const reach = (width - pad.left - pad.right) / points.length;
  const shown = active === null ? undefined : points[active];
  return (
    <div ref={box} dir="ltr" className="relative" onPointerLeave={() => setActive(null)}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block max-w-full" role="group" aria-label={label}>
        {[0, 1, 2, 3, 4].map((i) => (
          <g key={i}><line x1={pad.left} x2={width - pad.right} y1={y(low + i * step)} y2={y(low + i * step)} stroke="#1a1f29" strokeOpacity="0.09" /><text x={pad.left - 8} y={y(low + i * step) + 4} textAnchor="end" className="fill-muted text-xs tabular-nums">{low + i * step}</text></g>
        ))}
        <path d={points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.value)}`).join(" ")} fill="none" stroke={chartColors[2]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(p.value)} r={active === i ? 6 : 4} fill={chartColors[2]} stroke="#fffdf9" strokeWidth="2" />
            <rect x={x(i) - reach / 2} y={0} width={reach} height={height} fill="transparent" tabIndex={0} role="img" aria-label={`${p.title}: ${format(p.value)}`} className="outline-none" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)} />
          </g>
        ))}
      </svg>
      {shown && active !== null && (
        <div aria-hidden className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-navy px-3 py-1.5 text-center text-xs text-silk shadow-lg" style={{ left: Math.min(width - 60, Math.max(60, x(active))), top: Math.max(0, y(shown.value) - 58) }}>
          <b className="block text-sm">{format(shown.value)}</b>{shown.title}
        </div>
      )}
    </div>
  );
}
