// Single-pass full-article extractor on Cloudflare's HTMLRewriter.
//
// One handler on "*" sees every element and text chunk in document order.
// We keep a stack of frames; text is attributed to the frame of its direct
// parent, so content inside junk containers never leaks into the article.
// Candidate containers (article > main/[role=main] > div/section) buffer
// their inner markup; the best-scoring candidate's buffer becomes the output.

export interface Extracted {
  html: string;
  title?: string;
  image?: string;
}

interface Frame {
  tag: string;
  cls: string;
  tier: number; // 1=article, 2=main/[role=main], 3=div/section, 0=other
  textLen: number;
  buf: string[] | null; // null = outside every candidate, or dropped
  hidden: boolean; // inside a dropped (junk) subtree
  inside: boolean; // inside some candidate's subtree (worth buffering)
  open: string;
  emitTags: boolean;
}

const MIN_TEXT = 200;
const MIN_FINAL = 250;
const MAX_INPUT = 2_000_000;

const JUNK_CLASS =
  /(menu|nav|sidebar|comment|share|promo|footer|header|newsletter|related|advert|widget|social|breadcrumb|pagination)/i;
const GOOD_CLASS = /(content|post|entry|article|body|main|story|text|blog)/i;

const KEEP = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote",
  "pre", "code", "strong", "em", "b", "i", "u", "s", "a", "figure",
  "figcaption", "table", "thead", "tbody", "tfoot", "tr", "td", "th",
]);
const KEEP_VOID = new Set(["img", "br", "hr"]);
// Every HTML void element: none of these may register onEndTag (lol-html
// throws "Parser error: No end tag" otherwise).
const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta",
  "param", "source", "track", "wbr",
]);
const DROP = new Set([
  "script", "style", "noscript", "nav", "aside", "header", "footer", "form",
  "button", "select", "input", "textarea", "iframe", "svg", "video", "audio",
  "canvas", "label",
]);

const escapeText = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escapeAttr = (s: string): string => escapeText(s).replace(/"/g, "&quot;");

const absolutize = (u: string, base: string): string => {
  try {
    return new URL(u, base).href;
  } catch {
    return u;
  }
};

const attr = (attrs: [string, string][], name: string): string | undefined => {
  const hit = attrs.find(([n]) => n === name);
  return hit ? hit[1] : undefined;
};

/** `<a href title>` / `<img src alt ...>` / bare `<tag>`; null = unwrap. */
function renderOpen(
  tag: string,
  attrs: [string, string][],
  base: string,
): string | null {
  if (tag === "a") {
    const href = attr(attrs, "href");
    if (!href) return null;
    const title = attr(attrs, "title");
    const t = title ? ` title="${escapeAttr(title)}"` : "";
    return `<a href="${escapeAttr(absolutize(href, base))}"${t}>`;
  }
  return `<${tag}>`;
}

function renderVoid(
  tag: string,
  attrs: [string, string][],
  base: string,
): string {
  if (tag === "br") return "<br>";
  if (tag === "hr") return "<hr>";
  if (tag === "img") {
    const src = attr(attrs, "src");
    if (!src) return "";
    const allowed = new Set(["src", "alt", "title", "width", "height"]);
    const parts: string[] = [];
    for (const [n, v] of attrs) {
      if (!allowed.has(n)) continue;
      const val = n === "src" ? absolutize(v, base) : v;
      parts.push(`${n}="${escapeAttr(val)}"`);
    }
    return `<img ${parts.join(" ")}>`;
  }
  return "";
}

export async function extractArticle(
  html: string,
  baseUrl: string,
): Promise<Extracted | null> {
  if (!html || html.length > MAX_INPUT) return null;

  const stack: Frame[] = [];
  const candidates: Frame[] = [];
  let ogTitle: string | undefined;
  let ogImage: string | undefined;
  let pageTitle = "";

  const top = (): Frame | undefined => stack[stack.length - 1];

  const pushOut = (f: Frame, rendered: string): void => {
    const p = top();
    if (p && p.buf && !f.hidden) p.buf.push(rendered);
  };

  const popFrame = (f: Frame): void => {
    const i = stack.lastIndexOf(f);
    if (i === -1) return;
    stack.length = i; // also drops unclosed frames above f (malformed HTML)
    if (f.tier > 0 && !f.hidden) candidates.push(f);
    const p = top();
    if (!p) return;
    if (f.tier === 0 && !f.hidden) p.textLen += f.textLen; // roll plain text up
    const body = f.buf ? f.buf.join("") : "";
    pushOut(f, f.emitTags ? f.open + body + `</${f.tag}>` : body);
  };

  const stackHandler = {
    element(el: Element): void {
      const tag = el.tagName;
      const attrs: [string, string][] = [];
      for (const pair of el.attributes) attrs.push(pair as [string, string]);

      if (VOID_TAGS.has(tag)) {
        const p = top();
        if (p?.buf) p.buf.push(renderVoid(tag, attrs, baseUrl));
        return;
      }

      const cls = `${attr(attrs, "class") ?? ""} ${attr(attrs, "id") ?? ""}`.trim();
      const role = attr(attrs, "role");
      const tier =
        tag === "article" ? 1
        : tag === "main" || role === "main" ? 2
        : tag === "div" || tag === "section" ? 3
        : 0;
      const hidden = DROP.has(tag) || (top()?.hidden ?? false);
      const inside = !hidden && (tier > 0 || (top()?.inside ?? false));

      const f: Frame = {
        tag, cls, tier, textLen: 0, hidden, inside,
        buf: inside ? [] : null, open: "", emitTags: false,
      };
      if (inside && KEEP.has(tag)) {
        const open = renderOpen(tag, attrs, baseUrl);
        if (open !== null) {
          f.open = open;
          f.emitTags = true;
        }
      }
      stack.push(f);
      try {
        el.onEndTag(() => popFrame(f));
      } catch {
        // lol-html throws here for elements with no end-tag event ever
        // coming (self-closing SVG/MathML like <path/>). Pop now: they
        // have no children, so the frame is empty anyway.
        popFrame(f);
      }
    },
    text(t: Text): void {
      const f = top();
      if (!f) return;
      f.textLen += t.text.length;
      // lol-html delivers raw source text (entity references intact), so it
      // is already safe to re-emit — escaping here would double-escape.
      if (f.buf) f.buf.push(t.text);
    },
  };

  const rewriter = new HTMLRewriter()
    .on("meta", {
      element(el: Element): void {
        const prop = el.getAttribute("property") ?? el.getAttribute("name");
        const content = el.getAttribute("content");
        if (!prop || !content) return;
        if (prop === "og:title" || prop === "twitter:title") ogTitle ??= content;
        if (prop === "og:image" || prop === "twitter:image") ogImage ??= content;
      },
    })
    .on("title", {
      text(t: Text): void {
        pageTitle += t.text;
      },
    })
    .on("*", stackHandler)
    .onDocument({
      end(): void {
        while (stack.length) popFrame(stack[stack.length - 1]);
      },
    });

  await rewriter.transform(new Response(html)).text();

  const score = (f: Frame): number =>
    f.textLen * (JUNK_CLASS.test(f.cls) ? 0.3 : 1) +
    (GOOD_CLASS.test(f.cls) ? 400 : 0);

  let winner: Frame | undefined;
  for (const tier of [1, 2, 3]) {
    const pool = candidates.filter((c) => c.tier === tier && c.textLen >= MIN_TEXT);
    if (pool.length) {
      winner = pool.sort((a, b) => score(b) - score(a))[0];
      break;
    }
  }
  if (!winner || !winner.buf) return null;

  const out = winner.buf.join("").trim();
  const textOnly = out.replace(/<[^>]*>/g, "").trim();
  if (textOnly.length < MIN_FINAL) return null;

  return {
    html: out,
    title: ogTitle ?? (pageTitle.trim() || undefined),
    image: ogImage ? absolutize(ogImage, baseUrl) : undefined,
  };
}
