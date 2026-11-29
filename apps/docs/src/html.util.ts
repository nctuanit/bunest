export function escapeHtml(input: string): string {
  return Bun.escapeHTML(input);
}
