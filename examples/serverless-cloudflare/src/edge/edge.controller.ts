import { CloudflareKvCacheStore } from "@bunest/cache/cloudflare-kv";
import { Body, Controller, Get, Inject, Param, Post } from "@bunest/core";
import {
  ExecutionCtx,
  ServerlessEnv,
  type ServerlessExecutionContext,
} from "@bunest/core/serverless";
import { D1OrmDriver } from "@bunest/orm/d1";
import { CloudflareR2Disk } from "@bunest/storage/r2";
import { EdgeAuditService } from "./edge-audit.service";
import {
  D1_DRIVER_TOKEN,
  KV_CACHE_TOKEN,
  R2_DISK_TOKEN,
} from "./edge.tokens";

@Controller("/api", { tag: "edge" })
export class EdgeController {
  constructor(
    @Inject(D1_DRIVER_TOKEN) private readonly db: D1OrmDriver,
    @Inject(KV_CACHE_TOKEN) private readonly kv: CloudflareKvCacheStore,
    @Inject(R2_DISK_TOKEN) private readonly bucket: CloudflareR2Disk,
    private readonly audit: EdgeAuditService,
  ) {}

  @Get("health", { summary: "Edge worker health check" })
  health(@ServerlessEnv("APP_NAME") appName?: string) {
    return {
      status: "ok",
      app: appName ?? "Bunest Edge",
      cronRuns: this.audit.cronRuns.length,
      processedJobs: this.audit.processedJobs.length,
    };
  }

  @Get("notes", { summary: "List notes from Cloudflare D1 with KV cache" })
  async listNotes(@ExecutionCtx() ctx: ServerlessExecutionContext) {
    const cached = await this.kv.get<Array<{ id: number; title: string }>>(
      "notes:list",
    );
    if (cached) {
      return { source: "kv", notes: cached };
    }
    const { rows } = await this.db.query<{ id: number; title: string }>(
      "SELECT id, title FROM notes ORDER BY id ASC",
    );
    ctx.waitUntil(this.kv.set("notes:list", rows, 60));
    return { source: "d1", notes: rows };
  }

  @Post("files/:key", { summary: "Upload text object into Cloudflare R2" })
  async putFile(
    @Param("key") key: string,
    @Body() body: { content: string },
  ) {
    const info = await this.bucket.put(key, body.content, {
      contentType: "text/plain",
    });
    return { stored: info.key, size: info.size };
  }

  @Get("files/:key", { summary: "Read object back from Cloudflare R2" })
  async getFile(@Param("key") key: string) {
    const obj = await this.bucket.get(key);
    return { key, content: obj ? await new Response(obj.body).text() : null };
  }
}
