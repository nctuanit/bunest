import { defineRoutes } from "@bunest/core";
import { s } from "@bunest/validation/schema";
import { LinkSchema, ShortenBodySchema } from "./shortener.schemas";
import { ShortenerService } from "./shortener.service";

export const shortenerRoutes = defineRoutes(
  { prefix: "/links", tags: ["links"] },
  (r) => {
    r.get(
      "/",
      {
        summary: "List shortened links",
        responseSchema: s.array(LinkSchema),
      },
      ({ get }) => get(ShortenerService).list(),
    );

    r.post(
      "/",
      {
        summary: "Create a short link",
        httpCode: 201,
        bodySchema: ShortenBodySchema,
        responseSchema: LinkSchema,
      },
      ({ body, get }) =>
        get(ShortenerService).shorten(body.url, body.customCode),
    );

    r.get(
      "/:code",
      {
        summary: "Resolve a short link",
        paramsSchema: s.object({ code: s.string().min(1) }),
        responseSchema: LinkSchema,
      },
      ({ params, get }) => get(ShortenerService).resolve(params.code),
    );
  },
);
