# WebSocket Chat (`websocket-chat`)

Bun-native WebSocket chat server built with `@bunest/core/ws`:

- **Handshake Authentication (`OnGatewayAuthenticate`)**: Validates query string (`?token=...`) or `Authorization: Bearer ...` tokens before upgrading to WebSocket (`401 Unauthorized` on invalid tokens)
- **Room Pub/Sub (`@WebSocketGateway({ path: "/chat" })`)**: Supports `join`, `message`, and `leave` events via `@SubscribeMessage(...)`, `@ConnectedSocket()`, `@MessageBody()`, and `client.to(room).emit(...)`
- **Disconnect Broadcasts (`OnGatewayDisconnect`)**: Notifies remaining room members when a socket disconnects and shuts down cleanly via `app.enableShutdownHooks()`

## Demo Tokens

- `token-alice` (`alice`)
- `token-bob` (`bob`)
- `token-carol` (`carol`)

## Run

```bash
bun run --cwd examples/websocket-chat dev
bun run --cwd examples/websocket-chat test
bun run --cwd examples/websocket-chat typecheck
```
