import { defaultTreeAdapter, parse, type DefaultTreeAdapterTypes } from "parse5";

const TITLE_PREFIX_LENGTH = 16_384;
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

/** First HTML `<title>` in document order, as a browser picks the page title; template, SVG and script text never count. */
function documentTitle(document: DefaultTreeAdapterTypes.Document): DefaultTreeAdapterTypes.Element | undefined {
  const pending: DefaultTreeAdapterTypes.Node[] = [document];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (defaultTreeAdapter.isElementNode(node) && node.namespaceURI === HTML_NAMESPACE && node.tagName === "title") return node;
    if ("childNodes" in node) pending.push(...[...node.childNodes].reverse());
  }
}

/** HTML whitespace collapsed and trimmed. */
export function normalizeTitle(title: string): string {
  return title.replace(/[\t\n\f\r ]+/g, " ").replace(/^ | $/g, "");
}

/** `unchecked`: a title that is not closed within the inspected start, or may begin after it. */
export type TitleCheck = "match" | "none" | "different" | "unchecked";

/** Compare [expectedTitle] with the source's own title, without running scripts or changing the source. */
export function checkHtmlTitle(content: string, expectedTitle: string): TitleCheck {
  const prefix = content.slice(0, TITLE_PREFIX_LENGTH);
  const title = documentTitle(parse(prefix.startsWith("\uFEFF") ? prefix.slice(1) : prefix, { sourceCodeLocationInfo: true }));
  if (!title) {
    // From the last `<` of the prefix: a tag cut by the boundary is still seen.
    const rest = content.length > prefix.length ? content.slice(Math.max(0, prefix.lastIndexOf("<"))) : "";
    return /<title[\s/>]/i.test(rest) ? "unchecked" : "none";
  }
  // An artificial EOF can close an unfinished title at the inspection boundary.
  if (!title.sourceCodeLocation?.endTag) return "unchecked";
  const actual = title.childNodes.filter(defaultTreeAdapter.isTextNode).map(node => node.value).join("");
  return normalizeTitle(actual) === normalizeTitle(expectedTitle) ? "match" : "different";
}
