/** Distances for clocking in and checking in: the server decides with these, and Settings shows the same result. */
type Point = { latitude: number; longitude: number };

/** A position less exact than this is refused. */
export const MAX_ACCURACY_M = 100;
/** GPS is rarely exact, so this much is allowed on top of the radius, and no more. */
const GPS_ALLOWANCE_M = 30;

export function distanceM(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.latitude - a.latitude) * rad) / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(((b.longitude - a.longitude) * rad) / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))));
}

export const isInside = (distance: number, radiusM: number, accuracy: number) => distance <= radiusM + Math.min(accuracy, GPS_ALLOWANCE_M);
