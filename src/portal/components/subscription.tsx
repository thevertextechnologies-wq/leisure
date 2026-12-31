import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { paymentMethods, subscriptionTerms, termName } from "../../../shared/config";
import { addDays, daysBetween, periodEnd } from "../../../shared/dates";
import { useApi } from "../api";
import { t } from "../i18n";
import { inApp } from "../native";
import type { Me, Membership, Period, Plan } from "../types";
import { DateInput } from "./calendar";
import { buttonClass, day, Field, Input, minor, money, planLabel, Select, today } from "./ui";

/** The price saved for a length under "Subscriptions". */
export const savedPrice = (plans: Plan[] | undefined, length: number) => plans?.find((p) => p.isActive && p.name === termName(length));

/** The length a saved membership was sold for; its last day may have been moved. */
const lengthOf = (p: Period) => subscriptionTerms.find((term) => term.name === p.planName)?.months ?? Number(/^(\d+) months$/.exec(p.planName)?.[1] ?? 0);

/**
 * Length, price, dates and the money paid now. Read the values back with subscriptionBody().
 * The expiry is worked out again whenever the joining date, the start or the length changes. `current` corrects a saved membership.
 */
export function SubscriptionFields({ me, optional, start, renewal, credit = 0, current }: { me: Me; optional?: boolean; start: string; renewal?: boolean; credit?: number; current?: Period }) {
  const { currency, timezone, modules } = me.user;
  const { data: plans } = useApi<Plan[]>("/plans");
  const sold = current ? lengthOf(current) : 1;
  // "keep": a plan with its own name, from before.
  const [term, setTerm] = useState(!sold ? "keep" : subscriptionTerms.some((x) => x.months === sold) ? String(sold) : "other");
  const [other, setOther] = useState(String(sold > 1 ? sold : 2));
  const [typedPrice, setPrice] = useState<string | null>(current ? String(current.price) : null);
  // A typed day counts only for the dates and the length it was typed for.
  const [typedStart, setStart] = useState<{ base: string; day: string } | null>(null);
  const from = (typedStart?.base === start && typedStart.day) || start;
  const basis = `${term} ${other} ${from}`;
  const [typedEnd, setEnd] = useState(current ? { basis, day: current.endDate } : null);
  const [paid, setPaid] = useState("");
  const length = term === "keep" ? 0 : Number(term === "other" ? other : term);
  const counted = current && term === "keep" ? sameLength(current, from) : length >= 1 && length <= 60 ? periodEnd(from, length) : "";
  const moved = typedEnd?.basis === basis && typedEnd.day !== counted;
  const until = moved ? typedEnd.day : counted;
  const price = typedPrice ?? String(savedPrice(plans, length)?.price ?? current?.price ?? "");
  const left = Number(price || 0) * 100 - credit - Math.round(Number(paid || 0) * 100);
  const withPayments = modules.includes("payments") && !current;
  const choose = (value: string) => { setTerm(value); setPrice(value === "keep" && current ? String(current.price) : null); };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Subscription")}>
          <Select name="term" required={!optional} value={term} onChange={(e) => choose(e.target.value)}>
            {current && !sold && <option value="keep">{current.planName}</option>}
            {optional && <option value="">{t("No membership yet")}</option>}
            {subscriptionTerms.map(({ months: n, name }) => { const saved = savedPrice(plans, n); return <option key={n} value={n}>{planLabel(name)}{saved && `, ${money(saved.price, currency)}`}</option>; })}
            <option value="other">{t("Another length")}</option>
          </Select>
        </Field>
        {term === "other" && <Field label={t("Months")}><Input name="months" type="number" min={1} max={60} step={1} required value={other} onChange={(e) => setOther(e.target.value)} /></Field>}
        {term && <Field label={t("Price ({currency})", { currency })} hint={t("Change it for a discount.")}><Input name="price" type="number" min={0} step={1} required value={price} onChange={(e) => setPrice(e.target.value)} /></Field>}
      </div>
      {term && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Starts on")}><DateInput name="startDate" required value={from} onChange={(day) => setStart({ base: start, day })} /></Field>
            <Field label={t("Expires on")} hint={moved ? t("Changed by hand. The plan would end on {date}.", { date: day(counted) }) : from && until && t("{n} days, counted from the start date.", { n: daysBetween(from, until) + 1 })}><DateInput name="endDate" required min={from} value={until} onChange={(day) => setEnd({ basis, day })} /></Field>
          </div>
          {withPayments && (
            <div className="glass-inset space-y-4 rounded-2xl p-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label={t("Paid now ({currency})", { currency })} hint={t("Empty means not paid yet.")}><Input name="paid" type="number" min={0} step="0.01" value={paid} onChange={(e) => setPaid(e.target.value)} /></Field>
                <Field label={t("Paid by")}><Select name="method">{Object.entries(paymentMethods).map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}</Select></Field>
                <Field label={t("Paid on")}><DateInput name="paidOn" max={today(timezone)} defaultValue={today(timezone)} /></Field>
              </div>
              <p className="text-sm">
                {credit > 0 && <span className="block">{t("Credit of {amount} is used first.", { amount: minor(credit, currency) })}</span>}
                {credit < 0 && <span className="block">{t("{amount} is still open from before.", { amount: minor(-credit, currency) })}</span>}
                {left > 0 ? <span>{t("Left to pay")}: <strong className="text-red-800">{minor(left, currency)}</strong></span> : left < 0 ? <span>{t("{amount} stays as credit for the next renewal.", { amount: minor(-left, currency) })}</span> : price !== "" && <span className="font-medium text-leaf-dark">{t("Fully paid")}</span>}
              </p>
            </div>
          )}
          {renewal && <p className="text-sm text-muted">{t("A renewal continues right after the current membership, so no day is lost.")}</p>}
        </>
      )}
    </div>
  );
}

/** A plan of unknown length moves with its start: as many months, or else as many days. */
function sameLength(p: Period, from: string) {
  const n = Array.from({ length: 60 }, (_, i) => i + 1).find((months) => periodEnd(p.startDate, months) === p.endDate);
  return n ? periodEnd(from, n) : addDays(from, daysBetween(p.startDate, p.endDate));
}

export function subscriptionBody(v: Record<string, string>) {
  if (!v.term) return undefined;
  const paid = Number(v.paid || 0);
  return {
    ...(v.term === "keep" ? {} : { months: Number(v.term === "other" ? v.months : v.term) }), price: Number(v.price), startDate: v.startDate, endDate: v.endDate,
    ...(paid > 0 ? { payment: { amount: paid, method: v.method, paidOn: v.paidOn, description: "Membership" } } : {}),
  };
}
/** The first day of a renewal: right after the last membership, or today when that is over. */
export const renewalStart = (periods: { endDate: string }[], timezone: string) => {
  const now = today(timezone);
  const next = periods.length ? addDays(periods.map((p) => p.endDate).sort().at(-1)!, 1) : now;
  return next > now ? next : now;
};

/** "Expires in 5 days", in words. */
export function timeLeft(endDate: string, timezone: string) {
  const n = daysBetween(today(timezone), endDate);
  return n > 1 ? t("{n} days left", { n }) : n === 1 ? t("Ends tomorrow") : n === 0 ? t("Ends today") : n === -1 ? t("Ended yesterday") : t("Ended {n} days ago", { n: -n });
}

/** Opens WhatsApp with a reminder ready to send. Nothing is sent before the person presses send there. */
export function RemindButton({ me, name, phone, membership, due, compact }: { me: Me; name: string; phone: string | null; membership?: Pick<Membership, "endDate">; /** Money still open: the message is about that. */ due?: number; compact?: boolean }) {
  const digits = (phone ?? "").replace(/[^\d+]/g, "").replace(/^(\+|00)/, "");
  const endDate = membership?.endDate ?? null;
  if (inApp || digits.length < 7 || !(due || endDate)) return null;
  const number = digits.startsWith("0") ? `${me.user.currency === "PKR" ? "92" : "971"}${digits.slice(1)}` : digits;
  const values = { name: name.split(" ")[0], companyName: me.user.companyName, date: day(endDate), amount: minor(due ?? 0, me.user.currency) };
  const text = due || !endDate ? t("Hello {name}, {amount} is left to pay for your membership at {companyName}. Please pay at the front desk.", values)
    : endDate < today(me.user.timezone) ? t("Hello {name}, your membership at {companyName} ended on {date}. Renew it to continue your training.", values) : t("Hello {name}, your membership at {companyName} ends on {date}. Renew it to continue your training.", values);
  return <a href={`https://wa.me/${number}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" aria-label={t("Remind {name} on WhatsApp", { name })} className={buttonClass("plain", compact ? "size-10 p-0!" : "w-full")}><MessageCircle size={16} className="text-leaf-dark" />{!compact && t("Remind on WhatsApp")}</a>;
}
