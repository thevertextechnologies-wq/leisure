import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { paymentMethods, subscriptionTerms, termName } from "../../../shared/config";
import { addDays, daysBetween, periodEnd } from "../../../shared/dates";
import { useApi } from "../api";
import { t } from "../i18n";
import type { Me, Membership, Plan } from "../types";
import { buttonClass, DateInput, day, Field, Input, minor, money, planLabel, Select, today } from "./ui";

/** The price saved for a length under "Subscriptions". */
export const savedPrice = (plans: Plan[] | undefined, length: number) => plans?.find((p) => p.isActive && p.name === termName(length));

/** Length, price, dates and the money paid now. Read the values back with subscriptionBody(). */
export function SubscriptionFields({ me, optional, start, renewal, credit = 0 }: { me: Me; optional?: boolean; start: string; renewal?: boolean; credit?: number }) {
  const { currency, timezone, modules } = me.user;
  const { data: plans } = useApi<Plan[]>("/plans");
  const [term, setTerm] = useState(optional ? "" : "1");
  const [other, setOther] = useState("2");
  const [typedPrice, setPrice] = useState<string | null>(null);
  const [typedStart, setStart] = useState<string | null>(null);
  const [typedEnd, setEnd] = useState<string | null>(null);
  const [paid, setPaid] = useState("");
  const length = Number(term === "other" ? other : term);
  const from = typedStart || start;
  const until = length >= 1 && length <= 60 ? periodEnd(from, length) : "";
  const price = typedPrice ?? String(savedPrice(plans, length)?.price ?? "");
  const left = Number(price || 0) * 100 - credit - Math.round(Number(paid || 0) * 100);
  const withPayments = modules.includes("payments");
  const choose = (value: string) => { setTerm(value); setPrice(null); setEnd(null); };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("Subscription")}>
          <Select name="term" required={!optional} value={term} onChange={(e) => choose(e.target.value)}>
            {optional && <option value="">{t("No membership yet")}</option>}
            {subscriptionTerms.map(({ months: n, name }) => { const saved = savedPrice(plans, n); return <option key={n} value={n}>{planLabel(name)}{saved && `, ${money(saved.price, currency)}`}</option>; })}
            <option value="other">{t("Another length")}</option>
          </Select>
        </Field>
        {term === "other" && <Field label={t("Months")}><Input name="months" type="number" min={1} max={60} step={1} required value={other} onChange={(e) => { setOther(e.target.value); setEnd(null); }} /></Field>}
        {term && <Field label={t("Price ({currency})", { currency })} hint={t("Change it for a discount.")}><Input name="price" type="number" min={0} step={1} required value={price} onChange={(e) => setPrice(e.target.value)} /></Field>}
      </div>
      {term && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Starts on")}><DateInput name="startDate" required value={from} onChange={(next) => { setStart(next); setEnd(null); }} /></Field>
            <Field label={t("Expires on")} hint={typedEnd ? undefined : t("Counted from the start date. You can change it.")}><DateInput name="endDate" required min={from} value={typedEnd ?? until} onChange={setEnd} /></Field>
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

export function subscriptionBody(v: Record<string, string>) {
  if (!v.term) return undefined;
  const paid = Number(v.paid || 0);
  return {
    months: Number(v.term === "other" ? v.months : v.term), price: Number(v.price), startDate: v.startDate, endDate: v.endDate,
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
export function RemindButton({ me, name, phone, membership, compact }: { me: Me; name: string; phone: string | null; membership: Pick<Membership, "endDate">; compact?: boolean }) {
  const digits = (phone ?? "").replace(/[^\d+]/g, "").replace(/^(\+|00)/, "");
  if (digits.length < 7 || !membership.endDate) return null;
  const number = digits.startsWith("0") ? `${me.user.currency === "PKR" ? "92" : "971"}${digits.slice(1)}` : digits;
  const values = { name: name.split(" ")[0], companyName: me.user.companyName, date: day(membership.endDate) };
  const text = membership.endDate < today(me.user.timezone) ? t("Hello {name}, your membership at {companyName} ended on {date}. Renew it to continue your training.", values) : t("Hello {name}, your membership at {companyName} ends on {date}. Renew it to continue your training.", values);
  return <a href={`https://wa.me/${number}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" aria-label={t("Remind {name} on WhatsApp", { name })} className={buttonClass("plain", compact ? "size-10 p-0!" : "w-full")}><MessageCircle size={16} className="text-leaf-dark" />{!compact && t("Remind on WhatsApp")}</a>;
}
