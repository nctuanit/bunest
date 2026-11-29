import { CloudflareKvCacheStore } from "@bunest/cache/cloudflare-kv";
import { Module } from "@bunest/core";
import { QueueModule } from "@bunest/jobs/serverless";
import { D1OrmDriver } from "@bunest/orm/d1";
import { CloudflareR2Disk } from "@bunest/storage/r2";
import { EdgeAuditService } from "./edge-audit.service";
import { EdgeController } from "./edge.controller";
import {
  D1_DRIVER_TOKEN,
  KV_CACHE_TOKEN,
  R2_DISK_TOKEN,
} from "./edge.tokens";
import { NotificationsProcessor } from "./notifications.processor";

@Module({
  imports: [QueueModule.registerQueue({ name: "notifications" })],
  controllers: [EdgeController],
  providers: [
    {
      provide: D1_DRIVER_TOKEN,
      useFactory: () => new D1OrmDriver({ binding: "DB" }),
    },
    {
      provide: KV_CACHE_TOKEN,
      useFactory: () => new CloudflareKvCacheStore({ binding: "CACHE" }),
    },
    {
      provide: R2_DISK_TOKEN,
      useFactory: () => new CloudflareR2Disk({ binding: "BUCKET" }),
    },
    EdgeAuditService,
    NotificationsProcessor,
  ],
  exports: [EdgeAuditService],
})
export class EdgeModule {}
