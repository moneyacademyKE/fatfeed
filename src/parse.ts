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
}

export function parseFeed(_xml: string): Feed {
  throw new Error("parseFeed: not implemented");
}
