import { useRef, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { api, errorText } from "../api";
import type { StoredFile } from "../types";
import { Alert, Avatar, Button, Card, ConfirmModal, day, Empty } from "./ui";

const MAX_BYTES = 4 * 1024 * 1024;

/** Shrinks a photo to at most 800px before upload: phone pictures go from megabytes to about 100 KB. */
async function shrinkImage(file: File): Promise<Blob> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("This image can't be read. Choose a JPG, PNG or WebP.");
  });
  const scale = Math.min(1, 800 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("This image can't be read."))), "image/webp", 0.85),
  );
}

function FileButton({ label, accept, busy, onPick }: { label: string; accept: string; busy: boolean; onPick: (file: File) => void }) {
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
      <Button disabled={busy} onClick={() => input.current?.click()}><Upload size={16} /> {busy ? "Please wait…" : label}</Button>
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
        <FileButton label={url ? `Change ${label}` : `Upload ${label}`} accept="image/jpeg,image/png,image/webp" busy={busy} onPick={(file) => run(async () => api("PUT", path, await shrinkImage(file)))} />
        {url && <Button variant="danger" disabled={busy} onClick={() => run(() => api("DELETE", path))}>Remove</Button>}
      </div>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
    </div>
  );
}

export function FilesCard({ clientId, files, canUpload, onChanged }: { clientId: string; files: StoredFile[]; canUpload: boolean; onChanged: () => void }) {
  const { busy, error, run } = useAction(onChanged);
  const [deleting, setDeleting] = useState<StoredFile | null>(null);
  const path = `/clients/${clientId}/files`;
  const add = (file: File) =>
    run(async () => {
      if (file.size > MAX_BYTES) throw new Error("Files can be at most 4 MB");
      await api("POST", path, file);
    });
  return (
    <Card title="Files" action={canUpload && <FileButton label="Add file" accept="application/pdf,image/jpeg,image/png,image/webp" busy={busy} onPick={add} />}>
      {error && <Alert>{error}</Alert>}
      {!files.length ? <Empty>No files yet. Add an ID copy or a signed form: PDF or image, up to 4 MB. Only you can open them.</Empty> : (
        <ul className="divide-y divide-line">
          {files.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-4 py-3 text-sm">
              <a href={`/api/v1${path}/${f.id}`} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-3 font-medium text-brand hover:underline">
                <FileText size={18} className="shrink-0" /><span className="truncate">{f.name}</span>
              </a>
              <span className="flex shrink-0 items-center gap-4 text-muted">
                <span className="max-sm:hidden">{Math.max(1, Math.round(f.bytes / 1024)).toLocaleString()} KB, {day(f.createdAt)}</span>
                <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => setDeleting(f)}>Delete</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmModal title="Delete file" confirmLabel="Delete file" message={`Permanently delete “${deleting.name}”?`} onClose={() => setDeleting(null)}
          onConfirm={async () => { await api("DELETE", `${path}/${deleting.id}`); setDeleting(null); onChanged(); }} />
      )}
    </Card>
  );
}
