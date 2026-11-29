import { ClsModule, Module, type DynamicModule } from "@bunest/core";
import {
  InMemoryBroker,
  InMemoryClientProxy,
  MicroserviceModule,
  Transport,
  type MicroserviceDeadLetterContext,
} from "@bunest/microservices";
import { ResilienceModule } from "@bunest/resilience";
import { IdempotencyModule } from "@bunest/resilience/idempotency";
import { InventoryRpcController } from "./inventory/inventory-rpc.controller";
import { OrdersHttpController } from "./orders/orders-http.controller";
import {
  AUDIT_LOG_TOKEN,
  DEAD_LETTERS_TOKEN,
  ORDERS_RPC_CLIENT,
  type AuditEntry,
} from "./orders/orders.types";
import { PaymentGatewayService } from "./payments/payments.service";

export interface BrokerMicroservicesOptions {
  readonly broker?: InMemoryBroker;
  readonly rpcClient?: InMemoryClientProxy;
  readonly auditLog?: AuditEntry[];
  readonly deadLetters?: MicroserviceDeadLetterContext[];
}

@Module({})
export class AppModule {
  static register(options: BrokerMicroservicesOptions = {}): DynamicModule {
    const broker = options.broker ?? new InMemoryBroker();
    const rpcClient =
      options.rpcClient ??
      new InMemoryClientProxy({ channel: "orders-bus", broker });
    const auditLog = options.auditLog ?? [];
    const deadLetters = options.deadLetters ?? [];

    return {
      module: AppModule,
      imports: [
        ClsModule.forRoot({ global: true }),
        ResilienceModule.forRoot(),
        IdempotencyModule.forRoot(),
        MicroserviceModule.forRoot({
          transport: Transport.IN_MEMORY,
          options: {
            channel: "orders-bus",
            broker,
            deadLetterHandler: (ctx) => {
              deadLetters.push(ctx);
            },
          },
        }),
      ],
      controllers: [OrdersHttpController, InventoryRpcController],
      providers: [
        PaymentGatewayService,
        { provide: ORDERS_RPC_CLIENT, useValue: rpcClient },
        { provide: AUDIT_LOG_TOKEN, useValue: auditLog },
        { provide: DEAD_LETTERS_TOKEN, useValue: deadLetters },
      ],
    };
  }
}
