import { useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, FileText, ImagePlus, SwitchCamera, Upload, X } from "lucide-react";
import { api, errorText } from "../api";
import { t } from "../i18n";
import type { StoredFile } from "../types";
import { Alert, Avatar, Button, Card, cn, ConfirmModal, day, Empty, Modal, toast } from "./ui";

const MAX_BYTES = 4 * 1024 * 1024;

export const IMAGE_TYPES = "image/jpeg,image/png,image/webp";
export const FILE_TYPES = `application/pdf,${IMAGE_TYPES}`;

/** Shrinks a photo before upload: phone pictures go from megabytes to a few hundred KB. */
export async function shrinkImage(file: File, size = 800): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error(t("This image can't be read. Choose a JPG, PNG or WebP."));
  });
  const scale = Math.min(1, size / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(t("This image can't be read.")))), "image/webp", 0.85),
  );
}

/** Large pictures are made smaller; other files must fit the limit. */
export async function prepareUpload(file: File) {
  if (file.type.startsWith("image/") && file.size > 500_000) return new File([await shrinkImage(file, 1600)], file.name);
  if (file.size > MAX_BYTES) throw new Error(t("Files can be at most 4 MB"));
  return file;
}

export function FileButton({ label, accept, busy, onPick, icon, capture }: { icon?: ReactNode; capture?: boolean; label: string; accept: string; busy: boolean; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input} type="file" accept={accept} capture={capture ? "user" : undefined} hidden aria-label={label}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // picking the same file again must work
          if (file) onPick(file);
        }}
      />
      {icon
        ? <button type="button" aria-label={label} title={label} disabled={busy} onClick={() => input.current?.click()} className="grid size-10 shrink-0 place-items-center rounded-full text-muted hover:bg-gold-soft disabled:opacity-50">{icon}</button>
        : <Button disabled={busy} onClick={() => input.current?.click()}><Upload size={16} /> {busy ? t("Please wait…") : label}</Button>}
    </>
  );
}

function useAction(onChanged: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError("");
    try {
      await action();
      toast(done);
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

/** Takes a picture with the camera of this phone or computer. Where the page can't use it, the phone's own camera app opens. */
export function CameraModal({ thing, other, onClose, onTake }: { /** Somebody else: starts with the camera at the back. */ other?: boolean; /** Not a person: the camera at the back. */ thing?: boolean; onClose: () => void; onTake: (file: File) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [front, setFront] = useState(!thing && !other);
  const [several, setSeveral] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    let stream: MediaStream | undefined;
    let closed = false;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    setReady(false);
    setError("");
    (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error("no camera");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: front ? "user" : "environment", width: { ideal: 1280 }, height: { ideal: 1280 } } });
        if (closed) return stop();
        video.current!.srcObject = stream;
        await video.current!.play();
        setReady(true);
        setSeveral((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput").length > 1);
      } catch (e) {
        if (closed) return;
        const name = e instanceof DOMException ? e.name : "";
        setError(name === "NotAllowedError" ? t("The camera is blocked. Allow it for this site in your browser, then try again.") : name === "NotReadableError" ? t("Another app is using the camera. Close it and try again.") : t("No camera was found on this device."));
      }
    })();
    return () => { closed = true; stop(); };
  }, [front]);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);
  const take = () => {
    const source = video.current!;
    // A square from the middle, as the picture is shown in a circle.
    const size = Math.min(source.videoWidth, source.videoHeight);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const pen = canvas.getContext("2d")!;
    // The preview of the front camera is a mirror; the picture is saved the same way it was seen.
    if (front) { pen.translate(size, 0); pen.scale(-1, 1); }
    pen.drawImage(source, (source.videoWidth - size) / 2, (source.videoHeight - size) / 2, size, size, 0, 0, size, size);
    canvas.toBlob((blob) => blob && setShot({ file: new File([blob], "camera.jpg", { type: "image/jpeg" }), url: URL.createObjectURL(blob) }), "image/jpeg", 0.92);
  };
  return (
    <Modal title={t("Take a photo")} onClose={onClose}>
      {error ? (
        <div className="space-y-4"><Alert>{error}</Alert><FileButton capture label={t("Open the camera app")} accept={IMAGE_TYPES} busy={false} onPick={onTake} /></div>
      ) : (
        <>
          <div className="relative mx-auto aspect-square w-full max-w-[min(24rem,58dvh)] overflow-hidden rounded-3xl bg-navy">
            <video ref={video} muted playsInline aria-label={t("Camera")} className={cn("size-full object-cover", front && "-scale-x-100")} />
            {shot && <img src={shot.url} alt={t("Your picture")} className="absolute inset-0 size-full object-cover" />}
            {!shot && !thing && <span aria-hidden className="pointer-events-none absolute inset-4 rounded-full border-2 border-dashed border-gold/80" />}
            {!ready && <p role="status" className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-silk">{t("Starting the camera…")}</p>}
          </div>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {shot ? <><Button onClick={() => setShot(null)}>{t("Take again")}</Button><Button variant="primary" onClick={() => onTake(shot.file)}>{t("Use this photo")}</Button></>
              : <>{several && <Button onClick={() => setFront(!front)}><SwitchCamera size={16} /> {t("Switch camera")}</Button>}<Button variant="primary" disabled={!ready} onClick={take}><Camera size={16} /> {t("Take photo")}</Button></>}
          </div>
        </>
      )}
    </Modal>
  );
}

export function ImageUpload({ label, thing, other, name, url, path, fit, onChanged }: { label: "photo" | "logo"; thing?: boolean; other?: boolean; name: string; url: string | null; path: string; fit?: "fill" | "fit"; onChanged: () => void }) {
  const { busy, error, run } = useAction(onChanged);
  const [camera, setCamera] = useState(false);
  const save = (file: File) => run(async () => api("PUT", path, await shrinkImage(file)), label === "photo" ? t("Photo saved") : t("Logo saved"));
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={name} url={url} size="size-20" fit={fit} />
        <FileButton label={url ? t(label === "photo" ? "Change photo" : "Change logo") : t(label === "photo" ? "Upload photo" : "Upload logo")} accept={IMAGE_TYPES} busy={busy} onPick={save} />
        {label === "photo" && <Button disabled={busy} onClick={() => setCamera(true)}><Camera size={16} /> {t("Take a photo")}</Button>}
        {url && <Button variant="danger" disabled={busy} onClick={() => run(() => api("DELETE", path), label === "photo" ? t("Photo removed") : t("Logo removed"))}>{t("Remove")}</Button>}
      </div>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      {camera && <CameraModal thing={thing} other={other} onClose={() => setCamera(false)} onTake={(file) => { setCamera(false); void save(file); }} />}
    </div>
  );
}

/** Progress pictures: private files, shown as a grid. The client and the front desk both see them. */
export function PicturesCard({ base, addPath, pictures, canUpload, canDelete, hint, onChanged, className }: { base: string; addPath: string; pictures: StoredFile[]; canUpload: boolean; canDelete: boolean; hint: string; onChanged: () => void; className?: string }) {
  const { busy, error, run } = useAction(onChanged);
  const [deleting, setDeleting] = useState<StoredFile | null>(null);
  return (
    <Card title={t("Pictures")} icon={<ImagePlus size={16} />} className={className} action={canUpload && <FileButton label={t("Add picture")} accept={IMAGE_TYPES} busy={busy} onPick={(file) => run(async () => api("POST", addPath, new File([await shrinkImage(file, 1600)], file.name)), t("Picture added"))} />}>
      {error && <Alert>{error}</Alert>}
      {!pictures.length ? <Empty>{t("No pictures yet. {hint}", { hint })}</Empty> : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {pictures.map((p) => (
            <li key={p.id} className="group relative overflow-hidden rounded-2xl">
              <a href={`${base}/${p.id}`} target="_blank" rel="noreferrer"><img src={`${base}/${p.id}`} alt={t("Picture from {createdAt}", { createdAt: day(p.createdAt) })} loading="lazy" className="skeleton aspect-[3/4] w-full object-cover transition duration-300 group-hover:scale-105" /></a>
              <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-navy-deep/80 to-transparent px-3 pb-2 pt-6 text-xs font-medium text-white">{day(p.createdAt)}</span>
              {canDelete && <button type="button" aria-label={t("Delete picture from {createdAt}", { createdAt: day(p.createdAt) })} onClick={() => setDeleting(p)} className="absolute end-2 top-2 grid size-8 place-items-center rounded-full bg-navy-deep/65 text-white hover:bg-brand"><X size={15} /></button>}
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmModal title={t("Delete picture")} done={t("Picture deleted")} confirmLabel={t("Delete picture")} message={t("Permanently delete the picture from {createdAt}?", { createdAt: day(deleting.createdAt) })} onClose={() => setDeleting(null)}
          onConfirm={async () => { await api("DELETE", `${base.replace("/api/v1", "")}/${deleting.id}`); setDeleting(null); onChanged(); }} />
      )}
    </Card>
  );
}

export function FilesCard({ clientId, files, canUpload, canDelete, onChanged }: { clientId: string; files: StoredFile[]; canUpload: boolean; canDelete: boolean; onChanged: () => void }) {
  const { busy, error, run } = useAction(onChanged);
  const [deleting, setDeleting] = useState<StoredFile | null>(null);
  const path = `/clients/${clientId}/files`;
  const add = (file: File) =>
    run(async () => api("POST", path, await prepareUpload(file)), t("Document added"));
  return (
    <Card title={t("Documents")} icon={<FileText size={16} />} tone="blue" action={canUpload && <FileButton label={t("Add document")} accept={FILE_TYPES} busy={busy} onPick={add} />}>
      {error && <Alert>{error}</Alert>}
      {!files.length ? <Empty>{t("No documents yet. Add an ID copy or a signed form: PDF or image, up to 4 MB. Clients never see these.")}</Empty> : (
        <ul className="divide-y divide-line">
          {files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-4 py-3 text-sm">
              <a href={`/api/v1${path}/${f.id}`} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-3 font-medium text-brand hover:underline">
                <FileText size={18} className="shrink-0" /><span className="truncate">{f.name}</span>
              </a>
              <span className="flex shrink-0 items-center gap-4 text-muted">
                <span className="max-sm:hidden">{t("{value} KB, {createdAt}", { value: Math.max(1, Math.round(f.bytes / 1024)).toLocaleString("en-US"), createdAt: day(f.createdAt) })}</span>
                {canDelete && <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => setDeleting(f)}>{t("Delete")}</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmModal title={t("Delete file")} done={t("File deleted")} confirmLabel={t("Delete file")} message={t("Permanently delete “{name}”?", { name: deleting.name })} onClose={() => setDeleting(null)}
          onConfirm={async () => { await api("DELETE", `${path}/${deleting.id}`); setDeleting(null); onChanged(); }} />
      )}
    </Card>
  );
}
