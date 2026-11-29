import {
  Body,
  Controller,
  Delete,
  Get,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from "@bunest/core";
import { CreateShoeDto } from "./dto/create-shoe.dto";
import { UpdateShoeDto } from "./dto/update-shoe.dto";
import { ShoeEntity } from "./shoe.entity";
import { ShoesService } from "./shoes.service";

@Controller("/shoes", { tag: "shoes" })
export class ShoesController {
  constructor(private readonly shoesService: ShoesService) {}

  @Get({ summary: "List or search shoes" })
  findAll(
    @Query("brandId") brandId?: string,
    @Query("category") category?: string,
    @Query("q") q?: string,
    @Query("minPrice") minPrice?: string,
    @Query("maxPrice") maxPrice?: string,
  ): Promise<Array<ShoeEntity | (ShoeEntity & { brandName: string })>> {
    return this.shoesService.findAll({
      brandId: brandId ? Number(brandId) : undefined,
      category: category?.trim() || undefined,
      q: q?.trim() || undefined,
      minPrice: minPrice ? Number(minPrice) : undefined,
      maxPrice: maxPrice ? Number(maxPrice) : undefined,
    });
  }

  @Get(":id", {
    summary: "Get a shoe by ID",
    responses: { 404: "Shoe not found" },
  })
  findOne(@Param("id", ParseIntPipe) id: number): Promise<ShoeEntity> {
    return this.shoesService.findOne(id);
  }

  @Post({
    summary: "Create a shoe",
    responses: { 404: "Brand not found", 409: "SKU already exists" },
  })
  create(@Body() dto: CreateShoeDto): Promise<ShoeEntity> {
    return this.shoesService.create(dto);
  }

  @Patch(":id", {
    summary: "Update a shoe",
    responses: { 404: "Shoe or brand not found" },
  })
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateShoeDto,
  ): Promise<ShoeEntity> {
    return this.shoesService.update(id, dto);
  }

  @Delete(":id", {
    summary: "Delete a shoe",
    status: HttpStatus.NO_CONTENT,
    responses: { 404: "Shoe not found" },
  })
  remove(@Param("id", ParseIntPipe) id: number): Promise<void> {
    return this.shoesService.remove(id);
  }
}
