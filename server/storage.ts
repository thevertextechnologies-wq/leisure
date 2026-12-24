/**
 * Cloudinary storage. Uploads pass through our server, so the API secret never reaches the
 * browser and we check every file first.
 *  - Images (photos, logos): normal delivery URL with an unguessable name.
 *  - Files (documents): private; opened only through a signed link that expires.
 */
import { createHash, randomUUID } from "node:crypto";
import { ApiError } from "./errors.js";

export const MAX_FILE_BYTES = 4 * 1024 * 1024; // Vercel refuses request bodies above 4.5 MB
const LINK_SECONDS = 5 * 60;

function settings() {
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = process.env;
  return cloud && key && secret ? { cloud, key, secret } : null;
}
export const storageReady = () => settings() !== null;

function required() {
  const value = settings();
  if (!value) throw new ApiError(503, "File storage is not set up yet");
  return value;
}

type Params = Record<string, string>;

/** Cloudinary's signature: sorted params joined as a query string, then the secret, SHA-1. */
export const signParams = (params: Params, secret: string) =>
  createHash("sha1")
    .update(Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&") + secret)
    .digest("hex");

const now = () => Math.floor(Date.now() / 1000);

async function post(action: string, params: Params, file?: Uint8Array<ArrayBuffer>) {
  const { cloud, key, secret } = required();
  const signed = { ...params, timestamp: String(now()) };
  const form = new FormData();
  for (const [name, value] of Object.entries(signed)) form.set(name, value);
  form.set("api_key", key);
  form.set("signature", signParams(signed, secret));
  if (file) form.set("file", new Blob([file]), "upload");

  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/${action}`, {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(30_000),
  }).catch((error: unknown) => {
    console.error("[storage]", error);
    throw new ApiError(502, "Could not reach the file storage. Please try again.");
  });
  const data = (await res.json().catch(() => null)) as { secure_url?: string; error?: { message?: string } } | null;
  if (!res.ok || !data) {
    console.error("[storage]", res.status, data?.error?.message);
    throw new ApiError(502, "The file storage refused the request. Please try again.");
  }
  return data;
}

/** The type is read from the content; a file's name and declared type can lie. */
function detectType(bytes: Uint8Array): "jpg" | "png" | "webp" | "pdf" | null {
  const head = Buffer.from(bytes.subarray(0, 12)).toString("latin1");
  if (head.startsWith("\xff\xd8\xff")) return "jpg";
  if (head.startsWith("\x89PNG\r\n\x1a\n")) return "png";
  if (head.startsWith("RIFF") && head.slice(8) === "WEBP") return "webp";
  if (head.startsWith("%PDF-")) return "pdf";
  return null;
}

export const isImage = (bytes: Uint8Array) => ![null, "pdf"].includes(detectType(bytes));

export async function uploadImage(folder: string, bytes: Uint8Array<ArrayBuffer>) {
  if (!isImage(bytes)) throw new ApiError(400, "Choose a JPG, PNG or WebP image");
  const publicId = `leisure/${folder}/${randomUUID()}`;
  const { secure_url } = await post("image/upload", { public_id: publicId }, bytes);
  if (!secure_url) throw new ApiError(502, "The file storage refused the request. Please try again.");
  return { publicId, url: secure_url };
}

export async function uploadPrivateFile(folder: string, bytes: Uint8Array<ArrayBuffer>) {
  const type = detectType(bytes);
  if (!type) throw new ApiError(400, "Choose a PDF, JPG, PNG or WebP file");
  const publicId = `leisure/${folder}/${randomUUID()}.${type}`;
  await post("raw/upload", { public_id: publicId, type: "private" }, bytes);
  return { publicId };
}

export function privateFileUrl(publicId: string) {
  const { cloud, key, secret } = required();
  const params = { public_id: publicId, type: "private", timestamp: String(now()), expires_at: String(now() + LINK_SECONDS) };
  const query = new URLSearchParams({ ...params, api_key: key, signature: signParams(params, secret) });
  return `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/raw/download?${query}`;
}

/** Runs after the database change is saved, so a storage failure is logged, not shown. */
async function remove(action: string, params: Params) {
  if (!storageReady()) return;
  await post(action, params).catch((error: unknown) => console.error("[storage] could not delete", params.public_id, error));
}
export const removeImage = (publicId: string | null) =>
  publicId ? remove("image/destroy", { public_id: publicId, invalidate: "true" }) : Promise.resolve();
export const removePrivateFile = (publicId: string) => remove("raw/destroy", { public_id: publicId, type: "private" });
