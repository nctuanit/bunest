import { Body, Controller, Get, Post } from "@bunest/core";
import { DigestService } from "../digest/digest.service";

@Controller("/api", { tag: "vercel" })
export class VercelController {
  constructor(private readonly digest: DigestService) {}

  @Get("hello", { summary: "Vercel Bun 1.x greeting" })
  hello() {
    return {
      runtime: "vercel-bun",
      digestsSent: this.digest.sentDigests.length,
    };
  }

  @Post("echo", { summary: "Echo JSON payload" })
  echo(@Body() payload: Record<string, unknown>) {
    return { received: payload };
  }
}
