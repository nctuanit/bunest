import { BunestFactory } from "@bunest/core";
import { GatewayModule } from "./gateway/gateway.module";
import { PostsSubgraphModule } from "./posts-subgraph/posts-subgraph.module";
import { UsersSubgraphModule } from "./users-subgraph/users-subgraph.module";

async function bootstrap(): Promise<void> {
  const usersPort = Number(Bun.env.USERS_PORT ?? 4001);
  const postsPort = Number(Bun.env.POSTS_PORT ?? 4002);
  const gatewayPort = Number(Bun.env.PORT ?? 3000);

  const usersApp = await BunestFactory.create(UsersSubgraphModule);
  usersApp.enableShutdownHooks();
  const usersInfo = await usersApp.listen(usersPort);

  const postsApp = await BunestFactory.create(PostsSubgraphModule);
  postsApp.enableShutdownHooks();
  const postsInfo = await postsApp.listen(postsPort);

  const gatewayApp = await BunestFactory.create(
    GatewayModule.register({
      usersUrl: `http://127.0.0.1:${usersInfo.port}/graphql`,
      postsUrl: `http://127.0.0.1:${postsInfo.port}/graphql`,
    }),
  );
  gatewayApp.enableShutdownHooks();
  const gatewayInfo = await gatewayApp.listen(gatewayPort);

  console.log(`Users subgraph:   ${usersInfo.url}graphql`);
  console.log(`Posts subgraph:   ${postsInfo.url}graphql`);
  console.log(`Apollo Gateway:   ${gatewayInfo.url}graphql`);
}

await bootstrap();
