import { BunestFactory } from "@bunest/core";
import { AppModule } from "./app.module";

const port = Number(Bun.env.PORT ?? 3000);
const app = await BunestFactory.create(
  AppModule.register({ baseUrl: `http://localhost:${port}/storage` }),
);
app.enableShutdownHooks();

await app.listen(port);
console.log(
  `Bunest storage-signed-uploads listening on http://localhost:${port}`,
);
