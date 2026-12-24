import { t } from "./i18n";
export type Position = { latitude: number; longitude: number; accuracy: number };

/** Asks the browser for the current position, with messages people can act on. */
export function currentPosition(): Promise<Position> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error(t("This browser can't share your location.")));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
      (error) =>
        reject(new Error(
          error.code === error.PERMISSION_DENIED ? t("Location is blocked. Allow it for this site in your browser's settings, then try again.")
            : error.code === error.TIMEOUT ? t("Finding your location took too long. Move closer to a window and try again.")
            : t("Your location could not be found. Turn on location services and try again."),
        )),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  });
}
