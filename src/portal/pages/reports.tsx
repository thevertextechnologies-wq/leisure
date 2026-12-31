import { Clock, CreditCard, RefreshCw, TrendingUp, Wallet } from "lucide-react";
import { paymentMethods } from "../../../shared/config";
import { useApi } from "../api";
import { locale, t } from "../i18n";
import { BarTable } from "../components/charts";
import { Card, Empty, PageLoading, minor, PageHeader } from "../components/ui";
import type { Me } from "../types";

type Reports = {
  months: { month: string; amount: number; vat: number; joined: number; renewed: number }[];
  methods: { method: keyof typeof paymentMethods; amount: number }[];
  hours: { hour: number; count: number }[];
  visits: number; visitors: number; visitDays: number;
};

const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(locale, { month: "short", year: "numeric", timeZone: "UTC" });
const hourName = (hour: number) => new Date(Date.UTC(2000, 0, 1, hour)).toLocaleTimeString(locale, { hour: "numeric", hour12: true, timeZone: "UTC" });

export function ReportsPage({ me }: { me: Me }) {
  const { data, error } = useApi<Reports>("/reports", { every: 60 });
  if (!data) return <PageLoading error={error} />;
  const { currency } = me.user;
  const has = (key: "payments" | "checkins") => me.user.modules.includes(key);
  const current = data.months[data.months.length - 1];
  // Fill the quiet hours in between, so the shape of the day is true.
  const counts = new Map(data.hours.map((h) => [h.hour, h.count]));
  const first = data.hours[0]?.hour ?? 0;
  const last = data.hours[data.hours.length - 1]?.hour ?? -1;
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return (
    <>
      <PageHeader title={t("Reports")} />
      <div className="grid gap-5 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2">
        {has("payments") && (
          <>
            <Card title={t("Income per month")} icon={<Wallet size={16} />} tone="dark">
              <BarTable head={[t("Month"), t("Income")]} rows={data.months.map((m) => ({ label: monthName(m.month), value: m.amount, text: minor(m.amount, currency) }))} />
              {current.vat > 0 && <p className="mt-3 text-sm text-muted">{t("This month includes {vat} VAT.", { vat: minor(current.vat, currency) })}</p>}
            </Card>
            <Card title={t("This month by payment method")} icon={<CreditCard size={16} />} tone="gold">
              {!data.methods.length ? <Empty>{t("No payments this month.")}</Empty> : <BarTable head={[t("Method"), t("Income")]} rows={data.methods.map((m) => ({ label: t(paymentMethods[m.method]), value: m.amount, text: minor(m.amount, currency) }))} />}
            </Card>
          </>
        )}
        {has("checkins") && (
          <Card title={t("Busy hours, last {n} days", { n: data.visitDays })} icon={<Clock size={16} />} tone="red">
            {!data.visits ? <Empty>{t("No visits recorded yet.")}</Empty> : (
              <>
                <p className="mb-3 text-sm text-muted">{t("{n} visits by {n2} clients", { n: data.visits, n2: data.visitors })}</p>
                <BarTable head={[t("Hour"), t("Visits")]} rows={hours.map((h) => ({ label: hourName(h), value: counts.get(h) ?? 0, text: String(counts.get(h) ?? 0) }))} />
              </>
            )}
          </Card>
        )}
        <Card title={t("New clients per month")} icon={<TrendingUp size={16} />} tone="green"><BarTable head={[t("Month"), t("New clients")]} rows={data.months.map((m) => ({ label: monthName(m.month), value: m.joined, text: String(m.joined) }))} /></Card>
        <Card title={t("Renewals per month")} icon={<RefreshCw size={16} />} tone="blue"><BarTable head={[t("Month"), t("Renewals")]} rows={data.months.map((m) => ({ label: monthName(m.month), value: m.renewed, text: String(m.renewed) }))} /></Card>
      </div>
    </>
  );
}
