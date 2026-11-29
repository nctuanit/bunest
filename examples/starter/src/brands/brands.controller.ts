import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
} from "@bunest/core";
import { BrandEntity } from "./brand.entity";
import { BrandsService } from "./brands.service";
import { CreateBrandDto } from "./dto/create-brand.dto";

@Controller("/brands", { tag: "brands" })
export class BrandsController {
  constructor(private readonly brandsService: BrandsService) {}

  @Get({ summary: "List all brands with their shoes" })
  findAll(): Promise<BrandEntity[]> {
    return this.brandsService.findAll();
  }

  @Get(":id", {
    summary: "Get a brand by ID",
    responses: { 404: "Brand not found" },
  })
  findOne(@Param("id", ParseIntPipe) id: number): Promise<BrandEntity> {
    return this.brandsService.findOne(id);
  }

  @Post({
    summary: "Create a brand",
    responses: { 409: "Brand already exists" },
  })
  create(@Body() dto: CreateBrandDto): Promise<BrandEntity> {
    return this.brandsService.create(dto);
  }
}
