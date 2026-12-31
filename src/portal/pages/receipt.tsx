import { useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Banknote, CalendarCheck, CalendarDays, CreditCard, Download, Dumbbell, Globe, Landmark, Phone, Printer, Tag, UserRound } from "lucide-react";
import { DESK, paymentMethods } from "../../../shared/config";
import { useApi } from "../api";
import { t } from "../i18n";
import { Avatar, Button, buttonClass, cn, day, KindBadge, Loading, minor, planLabel, thumbnail, toast } from "../components/ui";
import { printPage } from "../native";
import { downloadPdf } from "../pdf";
import { Link } from "../router";
import type { Kind, Me, Payment } from "../types";

type Taking = { plan: string | null; from: string | null; until: string | null; trainer: string | null; training: string[]; kind?: Kind | null; price?: number | null; due?: number; credit?: number; receivedBy?: string; before?: number };
type Receipt = Payment & { trn: string | null; clientId: string; clientName: string; clientPhotoUrl: string | null; clientPhone: string | null; clientJoinedOn: string; taking: Taking | null; organization: { name: string; nameAr: string | null; logoUrl: string | null; address: string | null; phone: string | null; phone2: string | null; receiptNote: string | null } };

export const voucherNumber = (n: number) => `RV-${String(n).padStart(5, "0")}`;
/** What the portal writes itself is translated; typed text stays as it is. */
export const description = (text: string) => (text === "Membership" ? t("Membership") : text === "Credit" ? t("Credit") : text);

const methodIcons = { CASH: Banknote, CARD: CreditCard, BANK_TRANSFER: Landmark, ONLINE: Globe };
const Fact = ({ label, children }: { label: string; children: ReactNode }) => <div className="min-w-0"><dt className="text-xs text-muted">{label}</dt><dd className="mt-0.5 break-words font-semibold">{children}</dd></div>;
const Sum = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => <div className={cn("flex justify-between gap-6", className)}><dt>{label}</dt><dd className="tabular-nums">{children}</dd></div>;

/** One printed page: colours are kept on paper too. */
export function ReceiptPage({ me, id }: { me: Me; id: string }) {
  const { data, error } = useApi<Receipt>(`/payments/${id}/receipt`);
  const page = useRef<HTMLElement>(null);
  const [saving, setSaving] = useState(false);
  if (!data) return <Loading error={error} />;
  const { organization: org, taking, currency } = data;
  const MethodIcon = methodIcons[data.method];
  const amount = (value: number) => minor(value, currency);
  const days = taking?.from && taking.until ? Math.round((Date.parse(taking.until) - Date.parse(taking.from)) / 86_400_000) + 1 : 0;
  const due = data.voided ? undefined : taking?.due;
  async function save() {
    // On a phone the receipt first takes the width it has on paper.
    flushSync(() => setSaving(true));
    try {
      await downloadPdf(page.current!, `${voucherNumber(data!.number)} ${data!.clientName.replace(/[\\/:*?"<>|]/g, " ")}.pdf`);
      toast(t("PDF downloaded"));
    } catch (e) {
      console.error(e);
      toast(t("The PDF could not be made. Use Print and choose “Save as PDF”."), true);
    }
    setSaving(false);
  }
  return (
    <>
      <div className="no-print mb-5 flex flex-wrap justify-between gap-3"><span className="flex flex-wrap gap-2"><Button onClick={() => window.history.back()}>{t("Back")}</Button>{DESK.includes(me.user.role) && <Link href={`/clients/${data.clientId}`} className={buttonClass()}>{t("Open the client")}</Link>}</span><span className="flex flex-wrap gap-2"><Button onClick={printPage}><Printer size={16} /> {t("Print")}</Button><Button variant="primary" disabled={saving} onClick={save}><Download size={16} /> {saving ? t("Please wait…") : t("Download PDF")}</Button></span></div>
      <div className={saving ? "overflow-hidden" : undefined}>
      <div className="@container mx-auto max-w-2xl print:max-w-none" style={saving ? { width: "42rem", maxWidth: "none" } : undefined}>
      <article ref={page} className="print-color overflow-hidden rounded-3xl border border-navy/10 bg-silk text-sm shadow-[0_30px_70px_-30px_rgb(26_31_41/0.45)] print:rounded-2xl print:shadow-none">
        <header className="dark-panel relative overflow-hidden px-6 py-6 @lg:px-8">
          <div aria-hidden className="absolute -end-16 -top-24 size-64 rounded-full bg-[radial-gradient(circle,rgb(241_169_52/0.42),transparent_65%)]" />
          <div aria-hidden className="absolute -bottom-32 start-1/3 size-60 rounded-full bg-[radial-gradient(circle,rgb(218_72_56/0.36),transparent_65%)]" />
          <div className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <div className="flex min-w-0 items-center gap-3.5">
              {org.logoUrl ? <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-silk p-1.5"><img src={thumbnail(org.logoUrl, "fit")} alt="" className="max-h-full max-w-full object-contain" /></span>
                : <span aria-hidden className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand to-gold text-2xl font-extrabold">{org.name[0]?.toUpperCase()}</span>}
              <div className="min-w-0">
                <p className="break-words text-xl font-bold">{org.name}</p>
                {org.nameAr && <p lang="ar" dir="rtl" className="break-words text-right font-semibold text-gold ltr:text-left">{org.nameAr}</p>}
                {org.address && <p className="text-silk/75">{org.address}</p>}
                {(org.phone || org.phone2) && <p className="text-silk/75">{[org.phone, org.phone2].filter(Boolean).map((phone, i) => <span key={phone}>{i > 0 && " / "}<bdi dir="ltr">{phone}</bdi></span>)}</p>}
                {data.trn && <p className="text-silk/75">{t("TRN {trn}", { trn: data.trn })}</p>}
              </div>
            </div>
            <div className="@lg:text-end">
              <h1 className="text-2xl font-bold">{t("Receipt voucher")}</h1>
              {data.trn && <p className="text-silk/75">{t("Tax invoice")}</p>}
              <p className="mt-1.5 inline-flex rounded-full bg-gold px-3 py-0.5 font-bold tabular-nums text-navy"><bdi dir="ltr">{voucherNumber(data.number)}</bdi></p>
            </div>
          </div>
        </header>
        <div aria-hidden className="h-1.5 bg-gradient-to-r from-brand via-gold to-brand" />

        <div className="space-y-5 px-6 py-6 @lg:px-8">
          <section className="flex items-center gap-4">
            <span className="shrink-0 rounded-[1.4rem] bg-gradient-to-br from-brand to-gold p-[3px]">
              {data.clientPhotoUrl ? <img src={data.clientPhotoUrl.replace("/upload/", "/upload/c_fill,g_auto,w_360,h_440,q_auto,f_auto/")} alt={data.clientName} className="h-30 w-25 rounded-[1.25rem] border-2 border-silk object-cover" />
                : <span className="grid rounded-[1.25rem] border-2 border-silk bg-silk p-2"><Avatar name={data.clientName} url={null} size="size-20" /></span>}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-muted">{t("Received from")}</p>
              <p className="break-words text-2xl font-bold">{data.clientName}</p>
              {data.clientPhone && <p className="mt-0.5 flex items-center gap-1.5"><Phone aria-hidden size={13} className="text-brand" /><bdi dir="ltr">{data.clientPhone}</bdi></p>}
              <p className="mt-0.5 flex items-center gap-1.5 text-muted"><CalendarDays aria-hidden size={13} />{t("Joined on")} {day(data.clientJoinedOn)}</p>
            </div>
          </section>

          <section className="tone-gold tone-tile relative flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4 shadow-none!">
            <div><p className="font-medium text-ink/75">{t("Total paid")}</p><p className={cn("text-3xl font-extrabold tabular-nums tracking-tight @lg:text-4xl", data.voided && "line-through opacity-60")}>{amount(data.amount)}</p></div>
            <p className={cn("-rotate-6 rounded-xl border-[3px] border-double px-4 py-1 text-xl font-extrabold uppercase rtl:rotate-6", data.voided ? "border-red-700 text-red-700" : "border-leaf-dark text-leaf-dark")}>{data.voided ? t("CANCELLED") : t("Paid")}</p>
          </section>

          <dl className="grid grid-cols-2 gap-4 @lg:grid-cols-4">
            <Fact label={t("Date")}>{day(data.paidOn)}</Fact>
            <Fact label={t("Paid by")}><span className="inline-flex items-center gap-1.5"><MethodIcon aria-hidden size={15} className="shrink-0 text-brand" />{t(paymentMethods[data.method])}</span></Fact>
            <Fact label={t("For")}>{description(data.description)}</Fact>
            {taking?.receivedBy && <Fact label={t("Received by")}>{taking.receivedBy}</Fact>}
          </dl>

          {taking?.plan && (
            <section className="overflow-hidden rounded-2xl border border-navy/15">
              <h2 className="tone-head-dark flex flex-wrap items-center gap-2 px-4 py-2.5 font-semibold"><Tag aria-hidden size={15} className="text-gold" />{t("Membership")}: {planLabel(taking.plan)}{taking.kind && <KindBadge kind={taking.kind} />}</h2>
              <div className="space-y-4 p-4">
                {taking.from && taking.until && (
                  <div className="flex items-center gap-3">
                    <div><p className="text-xs text-muted">{t("Starts on")}</p><p className="font-bold tabular-nums">{day(taking.from)}</p></div>
                    <div aria-hidden className="relative h-1.5 flex-1 rounded-full bg-gradient-to-r from-leaf via-gold to-brand rtl:bg-gradient-to-l"><span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-gold bg-silk px-2.5 py-0.5 text-xs font-semibold">{t("{n} days", { n: days })}</span></div>
                    <div className="text-end"><p className="text-xs text-muted">{t("Expires on")}</p><p className="flex items-center gap-1 font-bold tabular-nums text-brand-dark"><CalendarCheck aria-hidden size={14} />{day(taking.until)}</p></div>
                  </div>
                )}
                {(taking.trainer || taking.training.length > 0) && (
                  <p className="flex flex-wrap items-center gap-2">
                    {taking.trainer && <span className="inline-flex items-center gap-1.5 rounded-full bg-gold-soft px-3 py-1 font-medium text-gold-dark"><UserRound aria-hidden size={14} />{t("Trainer")}: {taking.trainer}</span>}
                    {taking.training.map((title) => <span key={title} className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 font-medium text-brand-dark"><Dumbbell aria-hidden size={14} />{title}</span>)}
                  </p>
                )}
              </div>
            </section>
          )}

          <dl className="space-y-2">
            {typeof taking?.price === "number" && <Sum label={t("Price")}>{amount(taking.price)}</Sum>}
            {!!taking?.before && <Sum label={t("Paid before")}>{amount(taking.before)}</Sum>}
            {data.trn && <><Sum label={t("Before VAT")}>{amount(data.amount - data.vat)}</Sum><Sum label={t("VAT 5%")}>{amount(data.vat)}</Sum></>}
            {typeof due === "number" && <Sum label={t("Left to pay after this")} className={cn("rounded-xl px-4 py-2.5 font-bold", due ? "bg-brand-soft text-brand-dark" : "bg-leaf-soft text-leaf-dark")}>{amount(due)}</Sum>}
            {!data.voided && !!taking?.credit && <Sum label={t("Credit after this")} className="rounded-xl bg-sky-soft px-4 py-2.5 font-bold text-sky-dark">{amount(taking.credit)}</Sum>}
          </dl>
        </div>

        <div aria-hidden className="relative border-t-2 border-dashed border-navy/20"><span className="absolute -start-3 -top-3 size-6 rounded-full bg-canvas print:bg-white" /><span className="absolute -end-3 -top-3 size-6 rounded-full bg-canvas print:bg-white" /></div>
        <footer className="px-6 pb-6 pt-14 @lg:px-8">
          <div className="grid grid-cols-2 gap-10 text-center text-xs text-muted"><p className="border-t border-ink/40 pt-2">{t("Received by")}</p><p className="border-t border-ink/40 pt-2">{t("Client's signature")}</p></div>
          {org.receiptNote && <p dir="auto" className="mt-6 whitespace-pre-line break-words rounded-2xl border-2 border-brand bg-brand-soft px-4 py-3.5 text-center text-lg font-extrabold leading-snug text-brand-dark @lg:text-2xl">{org.receiptNote}</p>}
          {!data.voided && <p className="mt-6 text-center font-semibold">{t("Thank you, {name}!", { name: data.clientName })}</p>}
        </footer>
      </article>
      </div>
      </div>
    </>
  );
}
