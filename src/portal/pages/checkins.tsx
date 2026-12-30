import { useState } from "react";
import { ScanLine, Users } from "lucide-react";
import { api, errorText, RequestError, useApi } from "../api";
import { t } from "../i18n";
import { DateInput } from "../components/calendar";
import { Alert, Avatar, Button, Card, clock, ConfirmModal, Empty, Field, Input, Loading, PageHeader, Select, StateBadge, today, toast } from "../components/ui";
import { useLocations } from "../components/locations";
import type { ClientRow, Me } from "../types";

type Day = { day: string; visits: { id: string; at: string; location: string | null; client: { id: string; name: string; photoUrl: string | null } }[] };

export function CheckInsPage({ me }: { me: Me }) {
  const [day, setDay] = useState(today(me.user.timezone));
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const locations = useLocations();
  const [place, setPlace] = useState(() => localStorage.getItem("checkin-location") ?? "");
  const locationId = locations.some((l) => l.id === place) ? place : locations.length === 1 ? locations[0].id : null;
  const [asking, setAsking] = useState<ClientRow | null>(null);
  const clients = useApi<ClientRow[]>("/clients");
  const visits = useApi<Day>(`/checkins?day=${day}`);
  const q = search.trim().toLowerCase();
  const found = q ? (clients.data ?? []).filter((c) => c.status === "ACTIVE" && [c.name, c.phone, c.email].some((v) => v?.toLowerCase().includes(q))).slice(0, 8) : [];

  async function checkIn(client: ClientRow, allowWithoutMembership = false) {
    setError("");
    setDone("");
    try {
      await api("POST", "/checkins", { clientId: client.id, allowWithoutMembership, locationId });
      setDone(t("{name} is checked in.", { name: client.name }));
      toast(t("{name} is checked in.", { name: client.name }));
      setSearch("");
      visits.reload();
    } catch (e) {
      if (e instanceof RequestError && e.code === "NO_MEMBERSHIP") setAsking(client);
      else if (allowWithoutMembership) throw e;
      else setError(errorText(e));
    }
  }

  return (
    <>
      <PageHeader title={t("Check-ins")} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={t("Check in a client")} icon={<ScanLine size={16} />} tone="dark">
          {locations.length > 1 && <Field label={t("This front desk is at")} className="mb-4"><Select value={locationId ?? ""} onChange={(e) => { setPlace(e.target.value); localStorage.setItem("checkin-location", e.target.value); }}><option value="">{t("Not set")}</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>}
          <Input aria-label={t("Find a client")} type="search" autoFocus placeholder={t("Type a name or phone number")} value={search} onChange={(e) => { setSearch(e.target.value); setDone(""); }} className="mt-0!" />
          <div className="mt-3 space-y-2" aria-live="polite">
            {error && <Alert>{error}</Alert>}
            {done && <p className="rounded-2xl bg-leaf-soft px-4 py-2.5 text-sm text-leaf-dark">{done}</p>}
            {clients.error && <Alert>{clients.error}</Alert>}
          </div>
          <ul className="divide-y divide-line">
            {found.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-3 text-sm">
                <Avatar name={c.name} url={c.photoUrl} />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}</span><StateBadge state={c.membership.state} /></span>
                <Button variant="primary" onClick={() => checkIn(c)}>{t("Check in")}</Button>
              </li>
            ))}
          </ul>
          {!q && !done && !error && <Empty>{t("The clients you search for appear here.")}</Empty>}
          {q && clients.data && !found.length && <Empty>{t("No active client matches.")}</Empty>}
        </Card>
        <Card title={visits.data ? t("Visits ({n})", { n: visits.data.visits.length }) : t("Visits")} icon={<Users size={16} />} tone="gold" action={<DateInput aria-label={t("Day")} required value={day} onChange={(next) => next && setDay(next)} className="w-44" />}>
          {!visits.data ? <Loading error={visits.error} /> : !visits.data.visits.length ? <Empty>{t("No visits on this day.")}</Empty> : (
            <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto">
              {visits.data.visits.map((v) => (
                <li key={v.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <Avatar name={v.client.name} url={v.client.photoUrl} size="size-8" />
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{v.client.name}</span>{v.location && <span className="block truncate text-muted">{v.location}</span>}</span>
                  <span className="tabular-nums text-muted">{clock(v.at, me.user.timezone)}</span>
                  <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => api("DELETE", `/checkins/${v.id}`).then(() => { toast(t("Visit removed")); visits.reload(); }, (e) => setError(errorText(e)))}>{t("Undo")}</button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {asking && (
        <ConfirmModal title={t("No running membership")} done="" confirmLabel={t("Check in anyway")} message={t("{name} has no running membership today.", { name: asking.name })} onClose={() => setAsking(null)}
          onConfirm={async () => { await checkIn(asking, true); setAsking(null); }} />
      )}
    </>
  );
}
