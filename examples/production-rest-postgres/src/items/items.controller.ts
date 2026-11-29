import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Post,
} from "@bunest/core";
import { CreateItemDto } from "./dto/create-item.dto";
import { ItemsService, type ItemResponse } from "./items.service";

@Controller("/items", { tag: "items" })
export class ItemsController {
  constructor(private readonly itemsService: ItemsService) {}

  @Post({ status: HttpStatus.CREATED, summary: "Create a new item" })
  create(@Body() dto: CreateItemDto): Promise<ItemResponse> {
    return this.itemsService.create(dto);
  }

  @Get(":id", { summary: "Get an item by ID" })
  findOne(@Param("id") id: string): Promise<ItemResponse> {
    return this.itemsService.findById(id);
  }
}
