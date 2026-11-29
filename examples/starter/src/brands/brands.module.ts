import { Module } from "@bunest/core";
import { OrmModule } from "@bunest/orm";
import { BrandEntity } from "./brand.entity";
import { BrandRepository } from "./brand.repository";
import { BrandsController } from "./brands.controller";
import { BrandsService } from "./brands.service";

@Module({
  imports: [OrmModule.forFeature([BrandEntity, BrandRepository])],
  controllers: [BrandsController],
  providers: [BrandsService],
  exports: [BrandsService, BrandRepository],
})
export class BrandsModule {}
