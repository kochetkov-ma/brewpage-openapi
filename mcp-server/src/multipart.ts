import { randomUUID } from "node:crypto";

const escaped = (text: string) => text.replace(/\n/g, "%0A").replace(/\r/g, "%0D").replace(/"/g, "%22");
const crlf = (text: string) => text.replace(/\r?\n|\r/g, "\r\n");

/** The multipart bytes fetch writes for `form`, as one Blob that holds its file parts by reference. */
export function multipartBody(form: FormData): Blob {
  const boundary = `----brewpage-${randomUUID()}`;
  const parts: Array<string | Blob> = [];
  for (const [name, value] of form) {
    const head = `--${boundary}\r\nContent-Disposition: form-data; name="${escaped(crlf(name))}"`;
    if (typeof value === "string") parts.push(`${head}\r\n\r\n${crlf(value)}\r\n`);
    else parts.push(`${head}${value.name ? `; filename="${escaped(value.name)}"` : ""}\r\nContent-Type: ${value.type || "application/octet-stream"}\r\n\r\n`, value, "\r\n");
  }
  return new Blob([...parts, `--${boundary}--\r\n`], { type: `multipart/form-data; boundary=${boundary}` });
}

/** `fetch` of every API call: uploads are sent from ready bytes. */
export const fetchApi: typeof fetch = (input, init) =>
  fetch(input, init?.body instanceof FormData ? { ...init, body: multipartBody(init.body) } : init);
