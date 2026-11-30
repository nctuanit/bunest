# Validation

`@bunest/validation` provides production-hardened, zero-external-dep DTO validation powered by Bunest's compile-once native validator (`@bunest/validation/validator`) and transformer (`@bunest/validation/transformer`) as the default (`ValidationPipe`, [ADR-015](/architecture/adrs) & [ADR-009](/architecture/adrs)) with seamless dual-engine coexistence for upstream `class-validator`/`class-transformer` DTOs, plus first-class **`StandardSchemaValidationPipe`** / **`SchemaValidationPipe`** adapters for **Zod, Valibot, TypeBox**, or custom schema validators!

@@component(playground-cta:single-decorator-openapi)

## Enabling `ValidationPipe`

Bind `ValidationPipe` globally, on a controller/method (`@UsePipes`), or on a single parameter (`@Body(new ValidationPipe())`):

@@filename(main.ts)

```ts
import { BunestFactory } from "@bunest/core";
import { ValidationPipe } from "@bunest/validation";
import { AppModule } from "./app.module";

const app = await BunestFactory.create(AppModule);
app.useGlobalPipes(new ValidationPipe());
await app.listen(3000);
```

> info **Opt-In Execution** Validation decorators (`@IsEmail()`, `@MinLength()`) only register metadata—they do **not** validate incoming requests unless a `ValidationPipe` is attached. Endpoints without DTOs or without `ValidationPipe` pay zero validation overhead.

### Async custom constraints

`@ValidatorConstraint({ async: true })` marks a constraint whose `validate()` returns a promise. Attach it to a DTO with `@Validate(ConstraintClass)`. `ValidationPipe` and `await validate(dto)` wait for async results. `validateSync(dto)` skips constraints marked async.

`@ValidateIf()` takes a synchronous predicate. For checks that must run only after the whole DTO passes structural validation, run the external check as a separate application step after the pipe succeeds. Decorator order and `stopAtFirstError` do not guarantee that all structural checks complete before any asynchronous constraint starts.

## Writing Validated DTOs

Use **`@Prop(...)`** from `@bunest/validation` to combine validation constraints, opt-in coercion/transformation (`coerce: true`, `type`, `expose`/`exclude`), and OpenAPI/Swagger metadata (`description`, `example`, `deprecated`, `format`, `nullable`, etc.) in a single decorator—or use stacked `@bunest/validation/validator` + `@bunest/validation/transformer` decorators (existing upstream `class-validator` / `class-transformer` DTOs also continue to work automatically):

@@filename(create-order.dto.ts)
@@tab(Minimalist `@Prop()`)

```ts
import { Prop } from "@bunest/validation";

export class OrderItemDto {
  @Prop({ example: "SKU-001" })
  sku: string;

  @Prop({ int: true, min: 1, coerce: true, example: 2 })
  quantity: number;
}

export class CreateOrderDto {
  @Prop({ email: true, example: "ada@bunest.dev" })
  customerEmail: string;

  @Prop({ minLength: 2, example: "Ada Lovelace" })
  customerName: string;

  @Prop({ nested: () => OrderItemDto, array: true, minItems: 1 })
  items: OrderItemDto[];

  @Prop({ optional: true, example: "WELCOME10" })
  promoCode?: string;
}
```

@@switch
@@tab(Stacked Validators)

```ts
import { Type } from "@bunest/validation/transformer";
import {
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateNested,
} from "@bunest/validation/validator";

export class OrderItemDto {
  @IsString()
  sku: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  quantity: number;
}

export class CreateOrderDto {
  @IsEmail()
  customerEmail: string;

  @IsString()
  @MinLength(2)
  customerName: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => OrderItemDto)
  items: OrderItemDto[];

  @IsOptional()
  @IsString()
  promoCode?: string;
}
```

## Secure-by-Default `ValidationPipeOptions`

Unlike permissive defaults that risk mass-assignment or silent type coercion bugs, Bunest's `new ValidationPipe()` ships with strict, security-first defaults:

| Option                                      | Default | Why                                                                             |
| ------------------------------------------- | ------- | ------------------------------------------------------------------------------- |
| `whitelist`                                 | `true`  | Strips undecorated properties (prevents mass assignment)                        |
| `forbidNonWhitelisted`                      | `true`  | Rejects unexpected fields with HTTP 400 instead of silently ignoring them       |
| `forbidUnknownValues`                       | `true`  | Prevents non-object or decorator-less payloads from passing as empty valid DTOs |
| `transform`                                 | `true`  | Converts plain JSON to a real DTO instance via `plainToInstance()`              |
| `transformOptions.enableImplicitConversion` | `false` | **Explicit transform policy** — never turns `"false"` into `true`               |
| `validationError.target`                    | `false` | Omits full DTO from errors (never echoes passwords/secrets)                     |
| `validationError.value`                     | `false` | Omits raw rejected input from errors (never echoes PII)                         |
| `stopAtFirstError`                          | `false` | Returns all field violations in a single response                               |
| `errorHttpStatusCode`                       | `400`   | Throws `BadRequestException` (overrideable, e.g. `422`)                         |

> warning **Prototype Pollution Guard** Before running `plainToInstance()`, both `ValidationPipe` and `SchemaValidationPipe` scan payloads for dangerous own keys (`__proto__`, `constructor`, `prototype`) using `findDangerousKeys()` and reject them with HTTP 400!

## Normalized HTTP 400 Error Format

Nested objects and array items are automatically flattened into deterministic dot/bracket field paths (`address.zipCode`, `items[0].quantity`). Raw `ValidationError` trees are never leaked directly:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "details": [
    {
      "field": "customerEmail",
      "constraints": {
        "isEmail": "customerEmail must be an email"
      },
      "messages": ["customerEmail must be an email"]
    },
    {
      "field": "items[0].quantity",
      "constraints": {
        "min": "quantity must not be less than 1"
      },
      "messages": ["quantity must not be less than 1"]
    },
    {
      "field": "isAdmin",
      "constraints": {
        "whitelistValidation": "property isAdmin should not exist"
      },
      "messages": ["property isAdmin should not exist"]
    }
  ],
  "timestamp": "2026-11-20T03:00:00.000Z",
  "path": "/orders"
}
```

## Using Zod / Valibot with `SchemaValidationPipe`

Prefer schema-first validation? `SchemaValidationPipe` adapts any `SchemaValidator<T>` implementing `parse`, `parseAsync`, `safeParse`, or `safeParseAsync`—automatically normalizing issues into the **exact same ADR-009 HTTP 400 format** and enforcing prototype-pollution protection!

@@filename(create-user.controller.ts)
@@tab(@bunest/validation DTO)

```ts
import { Body, Controller, Post, UsePipes } from "@bunest/core";
import { ValidationPipe } from "@bunest/validation";
import { CreateUserDto } from "./create-user.dto";

@Controller("users")
export class UsersController {
  @Post()
  @UsePipes(new ValidationPipe())
  create(@Body() dto: CreateUserDto) {
    return dto;
  }
}
```

@@switch
@@tab(Zod / SchemaValidationPipe)

```ts
import { Body, Controller, Post } from "@bunest/core";
import { SchemaValidationPipe } from "@bunest/validation";
import { z } from "zod";

const createUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(3),
});

type CreateUserInput = z.infer<typeof createUserSchema>;

@Controller("users")
export class UsersController {
  @Post()
  create(
    @Body(new SchemaValidationPipe(createUserSchema))
    dto: CreateUserInput,
  ) {
    return dto;
  }
}
```

Schema interoperability follows the [Standard Schema V1 interface](https://standardschema.dev/). Validation and JSON Schema conversion are separate capabilities. Check that a library exposes the capability you need before using the same schema for request validation and OpenAPI generation.
