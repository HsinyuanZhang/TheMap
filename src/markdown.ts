import { escapeRawHtml } from './content-format';

/** The two libraries stay out of the opening download; the page fetches them once the map is up, ready for the first text. */
export const loadMarkdown = () => Promise.all([import('marked'), import('dompurify')]);

export async function renderSafeMarkdown(markdown: string): Promise<string> {
  const [{ marked }, { default: DOMPurify }] = await loadMarkdown();
  return DOMPurify.sanitize(await marked.parse(escapeRawHtml(markdown)));
}
