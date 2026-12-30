import { useState } from "react";
import { Megaphone, Plus } from "lucide-react";
import { MANAGERS } from "../../../shared/config";
import { api, useApi } from "../api";
import { isStore } from "../business";
import { t } from "../i18n";
import { Badge, Button, Card, Checkbox, ConfirmModal, dateTime, Empty, Field, Form, Input, Loading, Modal, PageHeader, Textarea } from "../components/ui";
import type { Me } from "../types";

type Announcement = { id: string; title: string; body: string; pinned: boolean; createdAt: string };

export function AnnouncementsPage({ me }: { me: Me }) {
  const canEdit = MANAGERS.includes(me.user.role);
  const { data, error, reload } = useApi<Announcement[]>("/announcements");
  const [editing, setEditing] = useState<Announcement | "new" | null>(null);
  const [deleting, setDeleting] = useState<Announcement | null>(null);
  const current = editing === "new" ? null : editing;
  return (
    <>
      <PageHeader title={t("Announcements")} subtitle={canEdit ? isStore() ? t("The whole team sees these") : t("The whole team and every client with a login see these") : undefined} action={canEdit && <Button variant="primary" onClick={() => setEditing("new")}><Plus size={16} /> {t("New announcement")}</Button>} />
      {!data ? <Loading error={error} /> : !data.length ? <Card><Empty>{t("No announcements yet.")}</Empty></Card> : (
        <div className="space-y-4">
          {data.map((a) => (
            <Card key={a.id} title={a.title} icon={<Megaphone size={16} />} tone={a.pinned ? "red" : "gold"} action={a.pinned && <Badge tone="red">{t("Pinned")}</Badge>}>
              <p className="max-w-prose whitespace-pre-wrap break-words text-sm">{a.body}</p>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
                {dateTime(a.createdAt, me.user.timezone)}
                {canEdit && <span className="flex gap-2"><Button onClick={() => setEditing(a)}>{t("Edit")}</Button><Button variant="danger" onClick={() => setDeleting(a)}>{t("Delete")}</Button></span>}
              </div>
            </Card>
          ))}
        </div>
      )}
      {editing && (
        <Modal title={current ? t("Edit announcement") : t("New announcement")} onClose={() => setEditing(null)}>
          <Form done={current ? t("Saved") : t("Published")} submitLabel={current ? t("Save") : t("Publish")} footer={<Button onClick={() => setEditing(null)}>{t("Cancel")}</Button>} onSubmit={async (v) => {
            await api(current ? "PUT" : "POST", current ? `/announcements/${current.id}` : "/announcements", { ...v, pinned: v.pinned === "on" });
            setEditing(null);
            reload();
          }}>
            <Field label={t("Title")}><Input name="title" remember="announcement" required minLength={2} maxLength={150} defaultValue={current?.title} /></Field>
            <Field label={t("Message")}><Textarea name="body" rows={6} required maxLength={4000} defaultValue={current?.body} /></Field>
            <Checkbox name="pinned" label={t("Keep at the top")} defaultChecked={current?.pinned} />
          </Form>
        </Modal>
      )}
      {deleting && <ConfirmModal title={t("Delete announcement")} done={t("Announcement deleted")} confirmLabel={t("Delete")} message={t("Delete “{title}”?", { title: deleting.title })} onClose={() => setDeleting(null)} onConfirm={async () => { await api("DELETE", `/announcements/${deleting.id}`); setDeleting(null); reload(); }} />}
    </>
  );
}
