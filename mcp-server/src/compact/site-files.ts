import { isUtf8 } from "node:buffer";
import type { Refusal } from "./context.js";

export interface SentSiteFile { path: string; content: string; encoding?: string }
/** A site file ready to upload: text stays text, bytes that are no UTF-8 stay bytes. */
export interface SiteFile { path: string; content: string | Uint8Array<ArrayBuffer> }

const IMAGE_PATH = /\.(?:png|jpe?g|gif|webp|avif|ico|bmp)$/i;
const SVG_PATH = /\.svg$/i;
const DATA_URI = /^data:/i;
const BASE64_URI = /^data:[^,]*;base64,/i;
const PLAIN_TEXT = /^(?:utf-?8|text)$/;

/** Bytes of standard or URL-safe base64, line breaks allowed; undefined = no base64. */
function fromBase64(text: string): Buffer<ArrayBuffer> | undefined {
  const compact = text.replace(/\s+/g, "");
  if (!compact || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact) || compact.replace(/=+$/, "").length % 4 === 1) return;
  return Buffer.from(compact, "base64");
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
    const named = encoding?.trim().toLowerCase();
    const declared = named === "base64";
    if (named && !declared && !PLAIN_TEXT.test(named)) {
      return { why: `\`encoding\` of the site file ${JSON.stringify(path)} is unknown.`, next: 'Send "encoding":"base64", or no `encoding` for text.',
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
    if (!bytes || image && !isImage(bytes) || svg && !/<svg[\s>]/i.test(bytes.toString("utf8"))) {
      return { why: `The site file ${JSON.stringify(path)} is ${image || svg ? "not an image" : "not valid base64"}, so nothing was published or changed.`,
        next: `Send that file as {"path":${JSON.stringify(path)},"content":"<base64 of the file>","encoding":"base64"}, or send the whole folder as a ZIP: ` +
          `POST ${apiOrigin}/api/sites, multipart field \`archive\` (PUT ${apiOrigin}/api/sites/<ns>/<id> to update).`,
        code: image || svg ? "site_image_broken" : "site_file_base64" };
    }
    files.push({ path, content: isUtf8(bytes) ? bytes.toString("utf8") : new Uint8Array(bytes) });
  }
  return files;
}

/** The account connection carries text only: a decoded image would arrive broken. */
export const ACCOUNT_TEXT_ONLY: Refusal = { why: "The BrewPage account connection takes only text files in a site, so nothing was published or changed.",
  next: "Send the same call with ownerToken, a token of the user's BrewPage profile (account action=mint_token gives one), and without requireAccount: " +
    "the site stays in that profile.", code: "site_binary_account" };
