import { Module } from "@bunest/core";
import { AppController } from "./app.controller";
import { GuestbookService } from "./guestbook/guestbook.service";

@Module({
  controllers: [AppController],
  providers: [GuestbookService],
})
export class AppModule {}
