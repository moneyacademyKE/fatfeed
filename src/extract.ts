export interface Extracted {
  html: string;
  title?: string;
  image?: string;
}

export async function extractArticle(_html: string, _baseUrl: string): Promise<Extracted | null> {
  throw new Error("extractArticle: not implemented");
}
