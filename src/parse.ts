import { XMLParser } from "fast-xml-parser";

export interface FeedItem {
  title?: string;
  link?: string;
  guid?: string;
  published?: string;
  author?: string;
  descriptionHtml?: string;
  categories: string[];
}

export interface Feed {
  title: string;
  link: string;
  description: string;
  items: FeedItem[];
  /** Free-form pipeline note, rendered as an XML comment by buildRss. */
  comment?: string;
}

type Node = Record<string, unknown>;

const PARSER = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
});

const asArray = <T,>(v: T | T[] | undefined): T[] =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];

const text = (v: unknown): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v === "string") return v.length ? v : undefined;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "object" && !Array.isArray(v)) {
    const t = (v as Node)["#text"];
    if (typeof t === "string" && t.length) return t;
    if (typeof t === "number") return String(t);
  }
  return undefined;
};

const categories = (raw: unknown): string[] =>
  asArray(raw as unknown)
    .map((c) => {
      if (typeof c === "string") return c;
      if (c && typeof c === "object") {
        const o = c as Node;
        const term = o["@_term"];
        if (typeof term === "string" && term.length) return term;
        return text(o);
      }
      return undefined;
    })
    .filter((c): c is string => !!c && c.length > 0);

const atomAuthor = (raw: unknown): string | undefined => {
  for (const a of asArray(raw as unknown)) {
    const name = a && typeof a === "object" ? text((a as Node).name) : undefined;
    if (name) return name;
  }
  return undefined;
};

const atomLink = (raw: unknown): string | undefined => {
  const links = asArray(raw as Node | Node[] | undefined).filter(
    (l): l is Node => !!l && typeof l === "object",
  );
  const alternate = links.find(
    (l) => l["@_rel"] === "alternate" && typeof l["@_href"] === "string",
  );
  const first = alternate ?? links[0];
  const href = first?.["@_href"];
  return typeof href === "string" ? href : undefined;
};

function parseRss(doc: Node): Feed {
  const rss = doc.rss as Node;
  const ch = (rss.channel ?? {}) as Node;
  const items = asArray(ch.item as Node | Node[] | undefined).map((it) => {
    const item = it as Node;
    return {
      title: text(item.title),
      link: text(item.link),
      guid: text(item.guid),
      published: text(item.pubDate),
      author: text(item["dc:creator"]) ?? text(item.author),
      descriptionHtml: text(item["content:encoded"]) ?? text(item.description),
      categories: categories(item.category),
    } satisfies FeedItem;
  });
  return {
    title: text(ch.title) ?? "",
    link: text(ch.link) ?? "",
    description: text(ch.description) ?? "",
    items,
  };
}

function parseAtom(doc: Node): Feed {
  const feed = doc.feed as Node;
  const entries = asArray(feed.entry as Node | Node[] | undefined).map((en) => {
    const e = en as Node;
    return {
      title: text(e.title),
      link: atomLink(e.link),
      guid: text(e.id),
      published: text(e.updated) ?? text(e.published),
      author: atomAuthor(e.author),
      descriptionHtml: text(e.content) ?? text(e.summary),
      categories: categories(e.category),
    } satisfies FeedItem;
  });
  return {
    title: text(feed.title) ?? "",
    link: atomLink(feed.link) ?? "",
    description: text(feed.subtitle) ?? "",
    items: entries,
  };
}

export function parseFeed(xml: string): Feed {
  if (!xml || !xml.trim()) throw new Error("parseFeed: empty input");
  let doc: Node;
  try {
    doc = PARSER.parse(xml) as Node;
  } catch (err) {
    throw new Error(`parseFeed: invalid XML (${(err as Error).message})`);
  }
  if (doc.rss && typeof doc.rss === "object") return parseRss(doc);
  if (doc.feed && typeof doc.feed === "object") return parseAtom(doc);
  if (doc["rdf:RDF"]) {
    // RSS 1.0 (RDF): items live at the root, fields borrow from both worlds.
    const rdf = doc["rdf:RDF"] as Node;
    const root = (rdf.channel ?? {}) as Node;
    const items = asArray(rdf.item as Node | Node[] | undefined).map((it) => {
      const item = it as Node;
      return {
        title: text(item.title),
        link: text(item.link),
        guid: text(item["dc:identifier"]),
        published: text(item["dc:date"]),
        author: text(item["dc:creator"]),
        descriptionHtml: text(item["content:encoded"]) ?? text(item.description),
        categories: categories(item["dc:subject"]),
      } satisfies FeedItem;
    });
    return {
      title: text(root.title) ?? "",
      link: text(root.link) ?? "",
      description: text(root.description) ?? "",
      items,
    };
  }
  throw new Error("parseFeed: not an RSS/Atom/RDF feed");
}
