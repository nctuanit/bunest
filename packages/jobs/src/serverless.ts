/**
 * Lightweight serverless/Edge entrypoint for `@bunest/jobs` (ADR-021).
 *
 * Exports passive queue & cron primitives (`QueueModule`, `ScheduleModule`,
 * `@Cron`, `@Processor`, `@Process`, `WorkerHost`, `Queue`, `QueueRegistry`,
 * `SchedulerRegistry`, and core types) without pulling in `BullMQAdapter`,
 * `QueueDashboardModule`, `RedisQueueDriver`, `redis-lua.scripts`,
 * `FlowProducer`, `SqlSchedulerLockDriver`, or `WorkerModule`.
 */

export {
  JOBS_ENQUEUE_CHANNEL,
  JOBS_PROCESS_CHANNEL,
  JOB_CLS_METADATA_KEY,
  JobTimeoutError,
  Queue,
} from "./queues/queue";
export {
  QueueExplorer,
  QueueModule,
  QueueRegistry,
} from "./queues/queue.module";
export { WorkerHost } from "./queues/hosts/worker-host.class";
export {
  InjectQueue,
  OnQueueEvent,
  OnWorkerEvent,
  Process,
  Processor,
} from "./queues/decorators";
export {
  JOB_REF,
  QUEUE_DRIVER,
  QUEUE_MODULE_OPTIONS,
  QUEUE_REGISTRY,
  getQueueOptionsToken,
  getQueueToken,
} from "./queues/tokens";
export type {
  BackoffOptions,
  BulkJobInput,
  DefaultJobOptions,
  GroupConcurrencyConfig,
  GroupConcurrencyOptions,
  Job,
  JobEnqueueDiagnosticEvent,
  JobHandler,
  JobOptions,
  JobProcessDiagnosticEvent,
  JobStatus,
  ProcessorOptions,
  QueueConfig,
  QueueCounts,
  QueueDequeueOptions,
  QueueDriver,
  QueueEventListener,
  QueueModuleAsyncOptions,
  QueueModuleOptions,
  QueueModuleOptionsFactory,
  QueueRateLimiterOptions,
  RegisterQueueConfigAsyncOptions,
} from "./queues/interfaces";

export { ScheduleModule } from "./scheduler/schedule.module";
export {
  SchedulerRegistry,
  type SchedulerJobKind,
} from "./scheduler/scheduler.registry";
export {
  Cron,
  Interval,
  Timeout,
} from "./scheduler/decorators/schedule.decorators";
export { CronExpression } from "./scheduler/enums/cron-expression.enum";
export type {
  CronEngine,
  CronOptions,
  CronTime,
  IntervalOptions,
  ScheduleModuleAsyncOptions,
  ScheduleModuleOptions,
  ScheduleModuleOptionsFactory,
  TimeoutOptions,
} from "./scheduler/interfaces/scheduler.interface";
