import { inApp, saveInApp } from "./native";

/** Saves a part of the page as an A4 PDF. It is drawn as a picture, so every language, colour and photo looks the same as on the screen. */

/** A4 in points, with a small margin. */
const PAGE = { width: 595.28, height: 841.89, margin: 24 };
/** Sharp enough for paper: about 230 dots per inch. */
const SCALE = 2.6;

/** The smallest PDF that holds one JPEG on one page. */
export function pdfWithPicture(jpeg: Uint8Array<ArrayBuffer>, width: number, height: number): Blob {
  const fit = Math.min((PAGE.width - 2 * PAGE.margin) / width, (PAGE.height - 2 * PAGE.margin) / height);
  const [w, h] = [width * fit, height * fit];
  const place = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((PAGE.width - w) / 2).toFixed(2)} ${(PAGE.height - PAGE.margin - h).toFixed(2)} cm /Im Do Q`;
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const offsets: number[] = [];
  let length = 0;
  const add = (part: string | Uint8Array<ArrayBuffer>) => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (...content: (string | Uint8Array<ArrayBuffer>)[]) => {
    offsets.push(length);
    add(`${offsets.length} 0 obj\n`);
    content.forEach(add);
    add("\nendobj\n");
  };
  add("%PDF-1.4\n");
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /XObject << /Im 4 0 R >> >> /Contents 5 0 R >>`);
  object(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream");
  object(`<< /Length ${place.length} >>\nstream\n${place}\nendstream`);
  const start = length;
  add(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("")}`);
  add(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  return new Blob(parts, { type: "application/pdf" });
}

export async function downloadPdf(element: HTMLElement, name: string) {
  const { domToCanvas } = await import("modern-screenshot");
  await document.fonts.ready;
  const canvas = await domToCanvas(element, { scale: SCALE, backgroundColor: "#ffffff", style: { margin: "0", boxShadow: "none", animation: "none" } });
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.93));
  if (!jpeg) throw new Error("The picture is empty");
  const pdf = pdfWithPicture(new Uint8Array(await jpeg.arrayBuffer()), canvas.width, canvas.height);
  if (inApp) return saveInApp(pdf, name);
  const url = URL.createObjectURL(pdf);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Some phones read the file only after a moment.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
