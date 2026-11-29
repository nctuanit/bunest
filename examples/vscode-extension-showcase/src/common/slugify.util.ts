export function slugifyText(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, "-");
}
