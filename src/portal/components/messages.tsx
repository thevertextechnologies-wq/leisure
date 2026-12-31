/** Shared by tickets, cards and team chats: a message box with files, and the files themselves. */
import { useState, type ReactNode } from "react";
import { FileText, Paperclip, Send } from "lucide-react";
import { errorText } from "../api";
import { t } from "../i18n";
import type { Attachment } from "../types";
import { Button, cn, toast } from "./ui";
import { FileButton, FILE_TYPES, prepareUpload } from "./uploads";

export function Attachments({ files, onDelete }: { files: Attachment[]; onDelete?: (file: Attachment) => void }) {
  if (!files.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {files.map((f) => (
        <li key={f.id} className="max-w-full">
          <a href={`/api/v1/attachments/${f.id}`} target="_blank" rel="noreferrer" title={f.name} className="block max-w-full">
            {f.isImage
              ? <img src={`/api/v1/attachments/${f.id}`} alt={f.name} loading="lazy" className="h-36 max-w-full rounded-2xl border border-line bg-silk object-cover" />
              : <span className="flex max-w-64 items-center gap-2 rounded-2xl border border-line bg-silk px-3 py-2 text-sm font-medium text-brand"><FileText size={17} className="shrink-0" /><span className="truncate">{f.name}</span></span>}
          </a>
          {onDelete && <button type="button" onClick={() => onDelete(f)} className="mt-1 text-xs font-semibold text-red-700 hover:underline">{t("Remove")}</button>}
        </li>
      ))}
    </ul>
  );
}

export function Composer({ placeholder, onSend, onFile, extra, className }: { placeholder: string; onSend: (body: string) => Promise<unknown>; onFile?: (file: File) => Promise<unknown>; extra?: ReactNode; className?: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    await action().catch((e) => toast(errorText(e), true));
    setBusy(false);
  }
  const send = () => text.trim() && run(async () => { await onSend(text); setText(""); });
  return (
    <form data-live="message" className={cn("space-y-2", className)} onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <div className="flex items-end gap-2 rounded-3xl border border-navy/20 bg-silk p-1.5 transition focus-within:border-gold focus-within:shadow-[0_0_0_4px_rgb(241_169_52/0.25)]">
        {onFile && <FileButton label={t("Attach a file")} accept={FILE_TYPES} busy={busy} onPick={(file) => run(async () => onFile(await prepareUpload(file)))} icon={<Paperclip size={18} />} />}
        <textarea
          aria-label={placeholder} placeholder={placeholder} rows={1} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
          className="field-sizing-content max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 text-base outline-none max-sm:py-2 sm:text-sm placeholder:text-muted/80"
        />
        <Button type="submit" variant="primary" disabled={busy || !text.trim()} aria-label={t("Send")} className="size-10 min-w-10 p-0!"><Send size={16} className="rtl:-scale-x-100" /></Button>
      </div>
      {extra}
    </form>
  );
}
