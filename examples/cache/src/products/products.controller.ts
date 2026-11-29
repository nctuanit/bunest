import { Body, Controller, Delete, Get, Param, Patch } from "@bunest/core";
import { ProductsService } from "./products.service";

@Controller("/products", { tag: "products" })
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get(":id", { summary: "Get product with service-level @Cacheable" })
  getProduct(@Param("id") id: string) {
    return this.products.findOne(id);
  }

  @Patch(":id", { summary: "Update product price and refresh @CachePut" })
  updateProduct(
    @Param("id") id: string,
    @Body() body: { price: number },
  ) {
    return this.products.updatePrice(id, body.price);
  }

  @Delete("cache", { summary: "Evict all product cache entries by tag" })
  evictProductCache() {
    return this.products.invalidateAllProducts();
  }
}
