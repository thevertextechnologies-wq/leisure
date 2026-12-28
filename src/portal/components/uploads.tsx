import { useRef, useState, type ReactNode } from "react";
import { FileText, ImagePlus, Upload, X } from "lucide-react";
import { api, errorText } from "../api";
import { t } from "../i18n";
import type { StoredFile } from "../types";
import { Alert, Avatar, Button, Card, ConfirmModal, day, Empty } from "./ui";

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

export function FileButton({ label, accept, busy, onPick, icon }: { icon?: ReactNode; label: string; accept: string; busy: boolean; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input} type="file" accept={accept} hidden aria-label={label}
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
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function ImageUpload({ label, name, url, path, fit, onChanged }: { label: "photo" | "logo"; name: string; url: string | null; path: string; fit?: "fill" | "fit"; onChanged: () => void }) {
  const { busy, error, run } = useAction(onChanged);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={name} url={url} size="size-20" fit={fit} />
        <FileButton label={url ? t(label === "photo" ? "Change photo" : "Change logo") : t(label === "photo" ? "Upload photo" : "Upload logo")} accept={IMAGE_TYPES} busy={busy} onPick={(file) => run(async () => api("PUT", path, await shrinkImage(file)))} />
        {url && <Button variant="danger" disabled={busy} onClick={() => run(() => api("DELETE", path))}>{t("Remove")}</Button>}
      </div>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
    </div>
  );
}

/** Progress pictures: private files, shown as a grid. The client and the front desk both see them. */
export function PicturesCard({ base, addPath, pictures, canUpload, canDelete, hint, onChanged, className }: { base: string; addPath: string; pictures: StoredFile[]; canUpload: boolean; canDelete: boolean; hint: string; onChanged: () => void; className?: string }) {
  const { busy, error, run } = useAction(onChanged);
  const [deleting, setDeleting] = useState<StoredFile | null>(null);
  return (
    <Card title={t("Pictures")} icon={<ImagePlus size={16} />} className={className} action={canUpload && <FileButton label={t("Add picture")} accept={IMAGE_TYPES} busy={busy} onPick={(file) => run(async () => api("POST", addPath, new File([await shrinkImage(file, 1600)], file.name)))} />}>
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
        <ConfirmModal title={t("Delete picture")} confirmLabel={t("Delete picture")} message={t("Permanently delete the picture from {createdAt}?", { createdAt: day(deleting.createdAt) })} onClose={() => setDeleting(null)}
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
    run(async () => api("POST", path, await prepareUpload(file)));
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
        <ConfirmModal title={t("Delete file")} confirmLabel={t("Delete file")} message={t("Permanently delete “{name}”?", { name: deleting.name })} onClose={() => setDeleting(null)}
          onConfirm={async () => { await api("DELETE", `${path}/${deleting.id}`); setDeleting(null); onChanged(); }} />
      )}
    </Card>
  );
}
