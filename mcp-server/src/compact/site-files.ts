import { isUtf8 } from "node:buffer";
import type { BridgeSiteFile, Refusal } from "./context.js";

export interface SentSiteFile { path: string; content: string; encoding?: string }
/** A site file ready to upload: text stays text, bytes that are no UTF-8 stay bytes. */
export interface SiteFile { path: string; content: string | Uint8Array<ArrayBuffer> }

const IMAGE_PATH = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp)$/i;
const SVG_PATH = /\.svg$/i;
const DATA_URI = /^data:/i;
const BASE64_URI = /^data:[^,]*;base64,/i;
const PLAIN_TEXT = /^(?:utf-?8|text)$/;
/** No text file holds these, and JSON writes each as six characters: such a file stays bytes. */
const CONTROL = /[\x00-\x07\x0b\x0e-\x1f]/;

/** Bytes of standard or URL-safe base64, whitespace allowed; undefined = no base64. Checked in place, without a copy. */
function fromBase64(text: string): Buffer<ArrayBuffer> | undefined {
  if (/[^A-Za-z0-9+/_=\s-]/.test(text)) return;
  let digits = 0;
  let padding = 0;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (code === 0x3d) padding++;
    else if (code > 0x20 && code < 0x7f) {
      if (padding) return;
      digits++;
    }
  }
  return !digits || padding > 2 || digits % 4 === 1 ? undefined : Buffer.from(text, "base64");
}

/** Whether the bytes start as an image a browser shows, whatever its extension says. */
function isImage(bytes: Buffer): boolean {
  const head = bytes.toString("latin1", 0, 12);
  return head.startsWith("\x89PNG") || head.startsWith("\xff\xd8\xff") || head.startsWith("GIF8") || head.startsWith("BM") ||
    head.startsWith("\0\0\x01\0") || /^RIFF[^]{4}WEBP/.test(head) || /^[^]{4}ftyp(?:avi[fs]|mif1)/.test(head);
}

/** Files as uploaded: `encoding` base64 decoded, an image path decoded when its content surely is that image, else refused. */
export function siteFiles(sent: readonly SentSiteFile[], apiOrigin: string): SiteFile[] | Refusal {
  const files: SiteFile[] = [];
  for (const { path, content, encoding } of sent) {
    // BrewPage takes no path over 380 characters: a longer one is named by its start.
    const shown = JSON.stringify(path.slice(0, 380));
    const named = encoding?.trim().toLowerCase();
    const declared = named === "base64";
    if (named && !declared && !PLAIN_TEXT.test(named)) {
      return { why: `\`encoding\` of the site file ${shown} is unknown.`, next: 'Send "encoding":"base64", or no `encoding` for text.',
        code: "site_file_encoding" };
    }
    const text = content.trim();
    const image = IMAGE_PATH.test(path);
    const svg = SVG_PATH.test(path) && DATA_URI.test(text);
    if (!declared && !image && !svg) {
      files.push({ path, content });
      continue;
    }
    const bytes = fromBase64(text.replace(BASE64_URI, ""));
    if (!bytes || image && !isImage(bytes) || svg && !/<svg[\s>]/i.test(bytes.toString("latin1"))) {
      return { why: `The site file ${shown} is ${image || svg ? "not an image" : "not valid base64"}, so nothing was published or changed.`,
        next: `Send that file as {"path":${shown},"content":"<base64 of the file>","encoding":"base64"}, or send the whole folder as a ZIP: ` +
          `POST ${apiOrigin}/api/sites, multipart field \`archive\` (PUT ${apiOrigin}/api/sites/<ns>/<id> to update).`,
        code: image || svg ? "site_image_broken" : "site_file_base64" };
    }
    const decoded = isUtf8(bytes) ? bytes.toString("utf8") : undefined;
    files.push({ path, content: decoded === undefined || CONTROL.test(decoded) ? new Uint8Array(bytes) : decoded });
  }
  return files;
}

/** A site file as the account connection carries it: JSON holds text as is and bytes as base64. */
export const bridgeFile = ({ path, content }: SiteFile): BridgeSiteFile =>
  typeof content === "string" ? { path, content } : { path, content: Buffer.from(content).toString("base64"), encoding: "base64" };
