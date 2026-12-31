/** Turns a WhatsApp message into what the portal keeps. Pictures, voice and files stay on the phone. */
import type { WAMessageContent } from "baileys";

/** Null for what is not a message to read, such as reactions and edits. */
export function contentOf(m: WAMessageContent | null | undefined): { body: string; media: string | null } | null {
  if (!m) return null;
  const media = (kind: string, words?: string | null) => ({ media: kind, body: words?.trim() ?? "" });
  const text = m.conversation || m.extendedTextMessage?.text;
  if (text?.trim()) return { body: text.trim(), media: null };
  if (m.audioMessage) return media("VOICE");
  if (m.imageMessage) return media("PHOTO", m.imageMessage.caption);
  if (m.videoMessage) return media("VIDEO", m.videoMessage.caption);
  if (m.documentMessage) return media("FILE", m.documentMessage.caption || m.documentMessage.fileName);
  if (m.locationMessage) return media("LOCATION", [m.locationMessage.name, m.locationMessage.address].filter(Boolean).join(", "));
  if (m.liveLocationMessage) return media("LOCATION");
  if (m.contactMessage || m.contactsArrayMessage) return media("CONTACT", m.contactMessage?.displayName);
  if (m.stickerMessage) return media("STICKER");
  return null;
}
