import { useState } from "react";
import { api, errorText, useApi } from "../api";
import { t, tServer } from "../i18n";
import { Avatar, Button, Card, dateTime, Empty, Loading, PageHeader, toast } from "../components/ui";
import type { Me } from "../types";

type Entry = { id: string; action: string; detail: string | null; createdAt: string; user: { name: string; photoUrl: string | null } | null };

const names: Record<string, string> = {
  "auth.login": t("Signed in"), "auth.login.failed": t("Failed sign-in"), "auth.twostep.on": t("Turned on two-step sign-in"), "auth.twostep.off": t("Turned off two-step sign-in"), "auth.account": t("Changed their account"), "client.create": t("Added a client"), "client.update": t("Changed a client"), "client.delete": t("Deleted a client"), "client.active": t("Reactivated a client"), "client.inactive": t("Set a client to inactive"),
  "client.login.create": t("Created a client login"), "client.password.reset": t("Set a new client password"), "client.membership.add": t("Added a membership"), "client.membership.change": t("Changed a membership"), "client.membership.delete": t("Removed a membership"),
  "payment.create": t("Recorded a payment"), "payment.void": t("Cancelled a payment"), "credit.add": t("Changed a client's credit"), "staff.save": t("Saved a staff member"), "staff.delete": t("Deleted a staff member"), "staff.login.create": t("Created a staff login"), "staff.login.update": t("Changed a staff login"),
  "attendance.correct": t("Corrected attendance"), "attendance.delete": t("Deleted attendance"), "organization.modules": t("Changed modules"), "organization.create": t("Added an organization"), "organization.update": t("Changed the organization"), "announcement.save": t("Saved an announcement"), "announcement.delete": t("Deleted an announcement"),
  "class.create": t("Added classes"), "class.cancel": t("Cancelled a class"), "board.delete": t("Deleted a board"), "card.delete": t("Deleted a card"), "location.save": t("Saved a location"), "location.delete": t("Deleted a location"), "plan.create": t("Added a plan"), "plan.update": t("Changed a plan"), "plan.delete": t("Deleted a plan"),
  "assistant.create_task": t("Approved an AI task"), "assistant.reply_to_ticket": t("Approved an AI ticket reply"), "assistant.post_announcement": t("Approved an AI announcement"), "assistant.schedule_training": t("Approved an AI training session"), "assistant.message_team": t("Approved an AI team message"),
};
/** "class.cancel" → "Class cancel", for actions without a sentence of their own. */
const describe = (action: string) => names[action] ?? action.replace(/[._]/g, " ").replace(/^./, (c) => c.toUpperCase());

export function ActivityPage({ me }: { me: Me }) {
  const { data, error } = useApi<Entry[]>("/activity");
  const [older, setOlder] = useState<Entry[]>([]);
  const [ended, setEnded] = useState(false);
  const rows = [...(data ?? []), ...older];
  const more = () =>
    api<Entry[]>("GET", `/activity?before=${encodeURIComponent(rows[rows.length - 1].createdAt)}`).then((next) => { setOlder([...older, ...next]); setEnded(next.length < 100); }, (e) => toast(errorText(e), true));
  return (
    <>
      <PageHeader title={t("Activity log")} subtitle={t("Who did what in {companyName}", { companyName: me.user.companyName })} />
      <Card>
        {!data ? <Loading error={error} /> : !rows.length ? <Empty>{t("Nothing recorded yet.")}</Empty> : (
          <ul className="divide-y divide-line">
            {rows.map((a) => (
              <li key={a.id} className="flex items-center gap-3 py-3 text-sm">
                <Avatar name={a.user?.name ?? "?"} url={a.user?.photoUrl ?? null} size="size-9" />
                <span className="min-w-0 flex-1"><span className="block"><b className="font-semibold">{a.user?.name ?? t("Deleted login")}</b> <span className="text-muted">{describe(a.action)}</span></span>{a.detail && <span className="block break-words text-muted">{a.action.startsWith("auth.login") ? tServer(a.detail) : a.detail}</span>}</span>
                <span className="shrink-0 text-end text-muted">{dateTime(a.createdAt, me.user.timezone)}</span>
              </li>
            ))}
          </ul>
        )}
        {data && data.length === 100 && !ended && <div className="mt-4 text-center"><Button onClick={more}>{t("Show older")}</Button></div>}
      </Card>
    </>
  );
}
