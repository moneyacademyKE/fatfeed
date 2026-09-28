export type ArticleFetcher = (url: string) => Promise<Response | null>;

export interface FattenOpts {
  maxItems?: number;
  concurrency?: number;
}

export interface FattenResult {
  rss: string;
  total: number;
  fattened: number;
  failed: number;
}

export async function fattenFeed(
  _feedXml: string,
  _feedUrl: string,
  _selfUrl: string,
  _fetchArticle: ArticleFetcher,
  _opts?: FattenOpts,
): Promise<FattenResult> {
  throw new Error("fattenFeed: not implemented");
}
