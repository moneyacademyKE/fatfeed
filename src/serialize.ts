import type { Feed } from "./parse";

export function escapeXml(_s: string): string {
  throw new Error("escapeXml: not implemented");
}

export function buildRss(_feed: Feed, _selfUrl: string): string {
  throw new Error("buildRss: not implemented");
}
