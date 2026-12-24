import { z } from "zod";
import type { Session } from "../auth/session.js";
import { db } from "../db.js";
import { ApiError } from "../errors.js";
import { audit } from "./audit.js";

const text = (max: number) => z.string().trim().max(max).transform((v) => v || null).nullish();

export const locationInput = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
  address: text(300),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  radiusM: z.number().int().min(30, "At least 30 metres").max(2000, "At most 2000 metres"),
});

export const listLocations = (session: Session) =>
  db.location.findMany({
    where: { companyId: session.companyId },
    select: { id: true, name: true, address: true, latitude: true, longitude: true, radiusM: true },
    orderBy: { name: "asc" },
  });

export async function saveLocation(session: Session, id: string | null, input: z.infer<typeof locationInput>) {
  await db.$transaction(async (tx) => {
    if (id) {
      const { count } = await tx.location.updateMany({ where: { id, companyId: session.companyId }, data: input });
      if (!count) throw new ApiError(404, "Location not found");
    } else {
      id = (await tx.location.create({ data: { ...input, companyId: session.companyId } })).id;
    }
    await audit(tx, session, "location.save", id, input.name);
  });
}

export async function deleteLocation(session: Session, id: string) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.location.deleteMany({ where: { id, companyId: session.companyId } });
    if (!count) throw new ApiError(404, "Location not found");
    await audit(tx, session, "location.delete", id);
  });
}

export async function assertLocation(session: Session, id: string | null | undefined) {
  if (id && !(await db.location.count({ where: { id, companyId: session.companyId } }))) throw new ApiError(400, "Choose one of your locations");
}

// ---------- Geofence ----------

export const positionInput = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  /** Metres; reported by the device. */
  accuracy: z.number().min(0),
});
type Position = z.infer<typeof positionInput>;
const MAX_ACCURACY_M = 100;
/** GPS is rarely exact, so this much is allowed on top of the radius, and no more. */
const GPS_ALLOWANCE_M = 30;

export function distanceM(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** The organization's nearest location, and whether the device is inside its radius. */
export async function nearestLocation(session: Session, position: Position) {
  const nearest = (await listLocations(session))
    .map((location) => ({ location, distance: distanceM(position, location) }))
    .sort((a, b) => a.distance - b.distance)[0];
  return nearest && { ...nearest, inside: nearest.distance <= nearest.location.radiusM + Math.min(position.accuracy, GPS_ALLOWANCE_M) };
}

export async function requireAtLocation(session: Session, position: Position) {
  if (position.accuracy > MAX_ACCURACY_M) {
    throw new ApiError(400, `Your device's location is only accurate to ${Math.round(position.accuracy)} metres. Turn on GPS or precise location and try again.`);
  }
  const nearest = await nearestLocation(session, position);
  if (!nearest) throw new ApiError(409, "No location has been set up yet. The owner can add one in Settings.");
  if (!nearest.inside) {
    const away = nearest.distance >= 1000 ? `${(nearest.distance / 1000).toFixed(1)} km` : `${nearest.distance} metres`;
    throw new ApiError(403, `You are not at the location. You are ${away} from ${nearest.location.name}. Go there and try again.`, "OUTSIDE_LOCATION");
  }
  return nearest;
}
