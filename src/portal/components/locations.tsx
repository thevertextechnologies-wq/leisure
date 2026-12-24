import { useState } from "react";
import { LocateFixed, MapPin, Plus } from "lucide-react";
import { api, errorText, useApi } from "../api";
import { currentPosition } from "../geo";
import { t } from "../i18n";
import type { Location } from "../types";
import { Alert, Button, Card, ConfirmModal, Empty, Field, Form, Input, Loading, Modal, Select, TextButton } from "./ui";

export const useLocations = () => useApi<Location[]>("/locations").data ?? [];

/** Shown only once the organization has locations. */
export function LocationField({ value, label = t("Location") }: { value?: string | null; label?: string }) {
  const locations = useLocations();
  if (!locations.length) return null;
  return (
    <Field label={label}>
      <Select name="locationId" defaultValue={value ?? ""}><option value="">{t("Not set")}</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
    </Field>
  );
}

const readCoordinates = (text: string) => {
  const match = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!match) throw new Error(t("Enter the coordinates like 25.0805, 55.1403"));
  return { latitude: Number(match[1]), longitude: Number(match[2]) };
};

export function LocationsCard() {
  const { data, error, reload } = useApi<Location[]>("/locations");
  const [editing, setEditing] = useState<Location | "new" | null>(null);
  const [deleting, setDeleting] = useState<Location | null>(null);
  return (
    <Card title={t("Locations")} icon={<MapPin size={16} />} className="self-start" action={<Button onClick={() => setEditing("new")}><Plus size={16} /> {t("Add location")}</Button>}>
      <p className="mb-3 text-sm text-muted">{t("Staff can clock in, and clients can check in themselves, only within the radius of a location.")}</p>
      {!data ? <Loading error={error} /> : !data.length ? <Empty>{t("No locations yet. Nobody can clock in until you add one.")}</Empty> : (
        <ul className="space-y-2">
          {data.map((l) => (
            <li key={l.id} className="glass-inset flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl p-3 text-sm">
              <span className="min-w-0"><span className="block font-semibold">{l.name}</span><span className="block text-muted">{[l.address, t("{n} m radius", { n: l.radiusM })].filter(Boolean).join(", ")}</span></span>
              <span className="flex items-center gap-4">
                <a className="font-semibold text-brand hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${l.latitude},${l.longitude}`}>{t("Map")}</a>
                <TextButton onClick={() => setEditing(l)}>{t("Edit")}</TextButton><TextButton danger onClick={() => setDeleting(l)}>{t("Delete")}</TextButton>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing && <LocationModal location={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {deleting && <ConfirmModal title={t("Delete location")} confirmLabel={t("Delete location")} onClose={() => setDeleting(null)} message={t("Delete {name}? Clients, classes and attendance stay, without this location.", { name: deleting.name })} onConfirm={async () => { await api("DELETE", `/locations/${deleting.id}`); setDeleting(null); reload(); }} />}
    </Card>
  );
}

function LocationModal({ location, onClose, onSaved }: { location: Location | null; onClose: () => void; onSaved: () => void }) {
  const [coordinates, setCoordinates] = useState(location ? `${location.latitude}, ${location.longitude}` : "");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function locate() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const p = await currentPosition();
      setCoordinates(`${p.latitude.toFixed(6)}, ${p.longitude.toFixed(6)}`);
      setMessage(p.accuracy > 100 ? t("Accurate to only {n} m. A phone at the gym, or Google Maps, gives a better position.", { n: Math.round(p.accuracy) }) : t("Found, accurate to {n} m.", { n: Math.round(p.accuracy) }));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  }
  return (
    <Modal title={location ? t("Edit location") : t("Add location")} onClose={onClose}>
      <Form done={t("Location saved")} submitLabel={t("Save location")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => {
        await api(location ? "PUT" : "POST", location ? `/locations/${location.id}` : "/locations", { name: v.name, address: v.address, ...readCoordinates(v.coordinates), radiusM: Number(v.radiusM) });
        onSaved();
      }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Name")}><Input name="name" required minLength={2} maxLength={80} placeholder={t("Dubai Marina")} defaultValue={location?.name} /></Field>
          <Field label={t("Radius in metres")} hint={t("100 to 200 suits most buildings.")}><Input name="radiusM" type="number" min={30} max={2000} required defaultValue={location?.radiusM ?? 150} /></Field>
        </div>
        <Field label={t("Address")}><Input name="address" maxLength={300} defaultValue={location?.address ?? ""} /></Field>
        <Field label={t("Coordinates")} hint={t("In Google Maps, right-click the building and click the numbers to copy them.")}><Input name="coordinates" required placeholder="25.0805, 55.1403" value={coordinates} onChange={(e) => setCoordinates(e.target.value)} /></Field>
        <Button disabled={busy} onClick={locate}><LocateFixed size={16} /> {busy ? t("Locating…") : t("I'm at the location: use my position")}</Button>
        {message && <p role="status" className="text-sm text-muted">{message}</p>}
        {error && <Alert>{error}</Alert>}
      </Form>
    </Modal>
  );
}
