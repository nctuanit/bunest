import { Body, Controller, Get, Post } from "@bunest/core";
import { GuestbookService } from "./guestbook/guestbook.service";

@Controller()
export class AppController {
  constructor(private readonly guestbookService: GuestbookService) {}

  @Get({ render: "index" })
  root() {
    return {
      title: "Bunest MVC Guestbook",
      heading: "Bunest Server-Side Rendering",
      message: "Rendered natively on Bun with automatic HTML escaping.",
      entries: this.guestbookService.findAll(),
    };
  }

  @Post("entries", { redirect: { url: "/", statusCode: 303 } })
  addEntry(@Body() body: { author?: string; text?: string }) {
    this.guestbookService.add(body?.author, body?.text);
    return { url: "/", statusCode: 303 };
  }
}
