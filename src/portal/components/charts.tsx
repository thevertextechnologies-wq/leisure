import { useEffect, useRef, useState } from "react";
import { locale, t } from "../i18n";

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
                <span className="h-3.5 flex-1"><span className="block h-full origin-left rtl:origin-right animate-grow rounded-e bg-sky" style={{ width: `${(r.value / max) * 100}%` }} /></span>
                <span className="text-end tabular-nums">{r.text}</span>
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
