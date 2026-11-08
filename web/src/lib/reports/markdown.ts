/**
 * The report's markdown, parsed once for every surface that shows it: the
 * reader and the print page (React), the deck (plain runs). A small subset,
 * on purpose: paragraphs, bullet and numbered lists, ### headings, quotes,
 * **bold**, *italic*, `code` and citations, `[@places; @acs]`. Never HTML.
 * It tolerates text that is still streaming: an unclosed `**` stays as text.
 */

export type Inline =
  | { kind: "text"; text: string; bold?: boolean; italic?: boolean; code?: boolean }
  | { kind: "cite"; ids: string[] };

export type Block =
  | { kind: "p"; inlines: Inline[] }
  | { kind: "h"; inlines: Inline[] }
  | { kind: "quote"; inlines: Inline[] }
  | { kind: "ul"; items: Inline[][] }
  | { kind: "ol"; items: Inline[][] };

const CITE = /\[@([\w:-]+(?:\s*[;,]\s*@?[\w:-]+)*)\]/;
const TOKEN = new RegExp(
  [
    CITE.source,
    String.raw`\*\*([^*\n]+)\*\*`,
    String.raw`(?<![\w*])\*([^*\s][^*\n]*?)\*(?!\w)`,
    String.raw`(?<!\w)_([^_\s][^_\n]*?)_(?!\w)`,
    "`([^`\\n]+)`",
    String.raw`\[([^\]\n]+)\]\((?:https?:[^)\s]+)\)`,
  ].join("|"),
  "g",
);

export function citeIds(group: string): string[] {
  return group
    .split(/\s*[;,]\s*/)
    .map((k) => k.replace(/^@/, "").trim())
    .filter(Boolean);
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ kind: "text", text: text.slice(last, at) });
    if (m[1]) {
      // A citation hugs the word before it.
      const prev = out[out.length - 1];
      if (prev?.kind === "text") prev.text = prev.text.replace(/[ \t]+$/, "");
      out.push({ kind: "cite", ids: citeIds(m[1]) });
    } else if (m[2]) out.push({ kind: "text", text: m[2], bold: true });
    else if (m[3]) out.push({ kind: "text", text: m[3], italic: true });
    else if (m[4]) out.push({ kind: "text", text: m[4], italic: true });
    else if (m[5]) out.push({ kind: "text", text: m[5], code: true });
    else if (m[6]) out.push({ kind: "text", text: m[6] });
    last = at + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

const BULLET = /^\s*[-*•]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;
const HEADING = /^\s*#{1,6}\s+/;
const QUOTE = /^\s*>\s?/;

export function parseBlocks(markdown: string | null | undefined): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list = null as { kind: "ul" | "ol"; items: string[] } | null;
  const flushPara = () => {
    if (para.length) blocks.push({ kind: "p", inlines: parseInline(para.join(" ")) });
    para = [];
  };
  const flushList = () => {
    if (list) blocks.push({ kind: list.kind, items: list.items.map(parseInline) } as Block);
    list = null;
  };
  for (const raw of (markdown ?? "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      flushPara();
      flushList();
      continue;
    }
    const kind = BULLET.test(line) ? "ul" : NUMBERED.test(line) ? "ol" : null;
    if (kind) {
      flushPara();
      if (list?.kind !== kind) {
        flushList();
        list = { kind, items: [] };
      }
      (list as { items: string[] }).items.push(line.replace(kind === "ul" ? BULLET : NUMBERED, ""));
      continue;
    }
    if (list && /^\s{2,}\S/.test(raw)) {
      // A wrapped list item.
      const items = (list as { items: string[] }).items;
      items[items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    flushList();
    if (HEADING.test(line)) {
      flushPara();
      blocks.push({ kind: "h", inlines: parseInline(line.replace(HEADING, "")) });
    } else if (QUOTE.test(line)) {
      flushPara();
      blocks.push({ kind: "quote", inlines: parseInline(line.replace(QUOTE, "")) });
    } else {
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return blocks;
}

/** Inline runs as plain text, citations as "[1, 3]" (the deck, alt text). */
export function plainInline(inlines: Inline[], numbers?: Map<string, number>): string {
  return inlines
    .map((i) => {
      if (i.kind === "text") return i.text;
      const n = i.ids.map((id) => numbers?.get(id)).filter((x): x is number => !!x);
      return n.length ? ` [${n.join(", ")}]` : "";
    })
    .join("")
    .replace(/\s+([.,;:])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Every source id cited in some markdown. */
export function citedIds(markdown: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of (markdown ?? "").matchAll(new RegExp(CITE.source, "g"))) {
    for (const id of citeIds(m[1])) if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** About how many words, for the reader's "n min read". */
export function wordCount(markdown: string | null | undefined): number {
  return (markdown ?? "").replace(new RegExp(CITE.source, "g"), "").split(/\s+/).filter(Boolean).length;
}
