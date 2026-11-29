import { Controller, Delete, Get, Inject } from "@bunest/core";
import {
  CACHE_MANAGER,
  Cache,
  CacheInterceptor,
  CacheKey,
  CacheTTL,
  NoCache,
} from "@bunest/cache";

@Controller()
export class AppController {
  public summaryCalls = 0;
  public liveCalls = 0;

  constructor(@Inject(CACHE_MANAGER) private readonly cache: Cache) {}

  @Get("summary", {
    interceptors: [CacheInterceptor],
    summary: "Return HTTP-cached summary",
  })
  @CacheKey("app_summary")
  @CacheTTL(5000)
  getSummary() {
    this.summaryCalls += 1;
    return {
      computedAt: this.summaryCalls,
      items: ["alpha", "beta"],
    };
  }

  @Get("live", {
    interceptors: [CacheInterceptor],
    summary: "Return live data bypassing CacheInterceptor via @NoCache",
  })
  @NoCache()
  getLive() {
    this.liveCalls += 1;
    return { liveTick: this.liveCalls };
  }

  @Delete("cache", { summary: "Clear all cache entries imperatively" })
  async clearAllCache() {
    await this.cache.clear();
    return { cleared: true };
  }
}
