import { useEffect, useState } from "react";
import { Check, ExternalLink, LocateFixed, MapPin, Plus, X } from "lucide-react";
import { distanceM, isInside, MAX_ACCURACY_M } from "../../../shared/geo";
import { api, errorText, useApi } from "../api";
import { currentPosition, type Position } from "../geo";
import { isStore } from "../business";
import { t } from "../i18n";
import type { Location } from "../types";
import { Alert, Button, buttonClass, Card, cn, ConfirmModal, Field, Form, Input, Loading, Modal, Select } from "./ui";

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

/** A person takes about 100 steps for 75 metres. */
const steps = (metres: number) => Math.round(metres / 0.75);

/** The circle where attendance works, with the pin in the middle and, after a check, where you are. */
function Radar({ radiusM, you, className }: { radiusM: number; you?: { east: number; north: number; inside: boolean }; className?: string }) {
  const away = you ? Math.hypot(you.east, you.north) : 0;
  // 34 is the drawn radius. Somebody far away is drawn at the edge, in the right direction.
  const scale = you ? Math.min(34 / radiusM, 46 / Math.max(away, 1)) : 0;
  return (
    <div className={cn("dark-panel relative grid min-h-56 place-items-center overflow-hidden rounded-3xl", className)}>
      <svg aria-hidden viewBox="0 0 100 100" className="absolute inset-0 size-full" preserveAspectRatio="xMidYMid meet">
        {[12, 23, 45].map((r) => <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="#fffdf9" strokeOpacity="0.09" strokeWidth="0.4" />)}
        <path d="M50 2V98M2 50H98" stroke="#fffdf9" strokeOpacity="0.07" strokeWidth="0.4" />
        <circle cx="50" cy="50" r="34" fill="#f1a934" fillOpacity="0.13" stroke="#f1a934" strokeWidth="0.7" strokeDasharray="2 1.4" />
        <circle cx="50" cy="50" r="34" fill="none" stroke="#f1a934" strokeWidth="0.5" className="origin-center animate-ping [animation-duration:3s]" />
        {you && <g><line x1="50" y1="50" x2={50 + you.east * scale} y2={50 - you.north * scale} stroke="#fffdf9" strokeOpacity="0.5" strokeWidth="0.5" strokeDasharray="1.5 1" /><circle cx={50 + you.east * scale} cy={50 - you.north * scale} r="2.6" fill={you.inside ? "#6da643" : "#e5604f"} stroke="#fffdf9" strokeWidth="0.9" /></g>}
      </svg>
      <span className="relative grid size-12 place-items-center rounded-full bg-gradient-to-br from-gold to-brand text-white shadow-[0_0_30px_rgb(241_169_52/0.6)]"><MapPin size={22} /></span>
      <span className="absolute bottom-3 rounded-full bg-black/40 px-3 py-1 text-xs font-semibold">{t("{n} m, about {steps} steps", { n: radiusM, steps: steps(radiusM) })}</span>
    </div>
  );
}

type Editing = { location: Location | null; here?: boolean };

export function LocationsCard() {
  const { data, error, reload } = useApi<Location[]>("/locations");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Location | null>(null);
  const how = [t("Stand in your office with your phone."), t("Press the button and allow location."), t("Done: attendance works only there.")];
  return (
    <Card title={t("Office location")} icon={<MapPin size={16} />} tone="dark" action={!!data?.length && <Button onClick={() => setEditing({ location: null })}><Plus size={16} /> {t("Add location")}</Button>}>
      <p className="mb-4 text-sm text-muted">{isStore() ? t("Staff can clock in only within the radius of a location.") : t("Staff can clock in, and clients can check in themselves, only within the radius of a location.")}</p>
      {!data ? <Loading error={error} /> : !data.length ? (
        <div className="grid items-center gap-6 md:grid-cols-2">
          <Radar radiusM={75} className="min-h-72" />
          <div>
            <h3 className="text-xl font-bold tracking-tight">{t("Set your office location")}</h3>
            <p className="mt-1 text-sm font-medium text-brand-dark">{t("Until then nobody can clock in.")}</p>
            <ol className="my-5 space-y-3 text-sm">{how.map((text, i) => <li key={text} className="flex items-center gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-gold-soft text-xs font-bold text-gold-dark">{i + 1}</span>{text}</li>)}</ol>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => setEditing({ location: null, here: true })}><LocateFixed size={16} /> {t("I'm at the office now")}</Button>
              <Button onClick={() => setEditing({ location: null })}>{t("Enter it by hand")}</Button>
            </div>
          </div>
        </div>
      ) : (
        <ul className="grid gap-4">{data.map((l) => <LocationItem key={l.id} location={l} onEdit={() => setEditing({ location: l })} onDelete={() => setDeleting(l)} />)}</ul>
      )}
      {editing && <LocationModal {...editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {deleting && <ConfirmModal title={t("Delete location")} done={t("Location deleted")} confirmLabel={t("Delete location")} onClose={() => setDeleting(null)} message={t("Delete {name}? Clients, classes and attendance stay, without this location.", { name: deleting.name })} onConfirm={async () => { await api("DELETE", `/locations/${deleting.id}`); setDeleting(null); reload(); }} />}
    </Card>
  );
}

function LocationItem({ location: l, onEdit, onDelete }: { location: Location; onEdit: () => void; onDelete: () => void }) {
  const [you, setYou] = useState<Position | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const distance = you ? distanceM(you, l) : 0;
  const exact = !!you && you.accuracy <= MAX_ACCURACY_M;
  const inside = exact && isInside(distance, l.radiusM, you.accuracy);
  const metres = (degrees: number) => degrees * 111_320;
  async function check() {
    setBusy(true);
    setError("");
    await currentPosition().then(setYou, (e) => { setYou(null); setError(errorText(e)); });
    setBusy(false);
  }
  return (
    <li className="glass-inset grid gap-4 rounded-3xl p-3 md:grid-cols-[15rem_1fr]">
      <Radar radiusM={l.radiusM} you={you ? { east: metres(you.longitude - l.longitude) * Math.cos((l.latitude * Math.PI) / 180), north: metres(you.latitude - l.latitude), inside } : undefined} />
      <div className="flex min-w-0 flex-col p-1 md:py-2">
        <h3 className="break-words text-lg font-bold">{l.name}</h3>
        {l.address && <p className="break-words text-sm text-muted">{l.address}</p>}
        <a className="mt-1 inline-flex min-h-8 items-center gap-1.5 self-start text-sm font-semibold text-brand hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${l.latitude},${l.longitude}`}>{t("Open in Google Maps")} <ExternalLink size={14} /></a>
        <div role="status" className="my-3 text-sm">
          {you && (!exact ? <p className="rounded-2xl bg-gold-soft px-3.5 py-2.5 text-gold-dark">{t("Accurate to only {n} m. A phone at your location, or Google Maps, gives a better position.", { n: Math.round(you.accuracy) })}</p>
            : <p className={cn("flex items-center gap-2 rounded-2xl px-3.5 py-2.5 font-medium", inside ? "bg-leaf-soft text-leaf-dark" : "bg-brand-soft text-brand-dark")}>{inside ? <Check size={16} className="shrink-0" /> : <X size={16} className="shrink-0" />}{inside ? t("You are inside, {n} m away. Attendance works here.", { n: distance }) : t("You are outside, {n} m away. Attendance does not work here.", { n: distance })}</p>)}
          {error && <Alert>{error}</Alert>}
        </div>
        <div className="mt-auto flex flex-wrap gap-2">
          <Button variant="primary" disabled={busy} onClick={check}><LocateFixed size={16} /> {busy ? t("Locating…") : t("Test it from here")}</Button>
          <Button onClick={onEdit}>{t("Edit")}</Button>
          <button type="button" onClick={onDelete} className={buttonClass("danger")}>{t("Delete")}</button>
        </div>
      </div>
    </li>
  );
}

function LocationModal({ location, here, onClose, onSaved }: Editing & { onClose: () => void; onSaved: () => void }) {
  const [coordinates, setCoordinates] = useState(location ? `${location.latitude}, ${location.longitude}` : "");
  const [radius, setRadius] = useState(String(location?.radiusM ?? 75));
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
      setMessage(p.accuracy > MAX_ACCURACY_M ? t("Accurate to only {n} m. A phone at your location, or Google Maps, gives a better position.", { n: Math.round(p.accuracy) }) : t("Found, accurate to {n} m.", { n: Math.round(p.accuracy) }));
    } catch (e) {
      setError(errorText(e));
    }
    setBusy(false);
  }
  useEffect(() => {
    if (here) void locate();
  }, [here]);
  return (
    <Modal title={location ? t("Edit location") : t("Set your office location")} onClose={onClose}>
      <Form done={t("Location saved")} submitLabel={t("Save location")} footer={<Button onClick={onClose}>{t("Cancel")}</Button>} onSubmit={async (v) => {
        await api(location ? "PUT" : "POST", location ? `/locations/${location.id}` : "/locations", { name: v.name, address: v.address, ...readCoordinates(v.coordinates), radiusM: Number(v.radiusM) });
        onSaved();
      }}>
        <div className="rounded-2xl bg-gold-soft/60 p-4">
          <Button variant="dark" disabled={busy} onClick={locate} className="w-full whitespace-normal py-2"><LocateFixed size={16} className="shrink-0" /> {busy ? t("Locating…") : t("I'm at the location: use my position")}</Button>
          <p role="status" className="mt-2 text-center text-xs text-muted">{message || t("Do this on your phone, in the office.")}</p>
          {error && <Alert>{error}</Alert>}
        </div>
        <Field label={t("Coordinates")} hint={t("In Google Maps, right-click the building and click the numbers to copy them.")}><Input name="coordinates" remember={false} required dir="ltr" placeholder="25.0805, 55.1403" value={coordinates} onChange={(e) => setCoordinates(e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("Name")}><Input name="name" remember="location" required minLength={2} maxLength={80} placeholder={t("Dubai Marina")} defaultValue={location?.name} /></Field>
          <Field label={t("Address")}><Input name="address" maxLength={300} defaultValue={location?.address ?? ""} /></Field>
        </div>
        <Field label={t("Radius in metres")} hint={Number(radius) > 0 && t("{n} m, about {steps} steps", { n: Number(radius), steps: steps(Number(radius)) })}><Input name="radiusM" type="number" min={30} max={2000} required value={radius} onChange={(e) => setRadius(e.target.value)} /></Field>
        <div role="group" aria-label={t("Radius in metres")} className="grid grid-cols-4 gap-2">{[50, 75, 100, 200].map((n) => <button key={n} type="button" aria-pressed={Number(radius) === n} onClick={() => setRadius(String(n))} className={cn("min-h-10 rounded-2xl border text-sm font-semibold transition", Number(radius) === n ? "border-navy bg-navy text-silk" : "border-navy/15 hover:border-gold hover:bg-gold-soft")}>{n} m</button>)}</div>
      </Form>
    </Modal>
  );
}
