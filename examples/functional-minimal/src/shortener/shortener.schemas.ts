import { s } from "@bunest/validation/schema";

export const ShortenBodySchema = s.object({
  url: s.string().url(),
  customCode: s.string().min(3).max(20).optional(),
});

export const LinkSchema = s.object({
  code: s.string(),
  url: s.string().url(),
  hits: s.number(),
});

export interface ShortLink {
  code: string;
  url: string;
  hits: number;
}
