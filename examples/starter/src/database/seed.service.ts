import { Injectable, Logger, type OnApplicationBootstrap } from "@bunest/core";
import { BrandsService } from "../brands/brands.service";
import { ShoesService } from "../shoes/shoes.service";

@Injectable()
export class SeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly brandsService: BrandsService,
    private readonly shoesService: ShoesService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const existing = await this.shoesService.findAll();
    if (existing.length > 0) return;

    const nike = await this.brandsService.create({ name: "Nike", country: "USA" });
    const adidas = await this.brandsService.create({ name: "Adidas", country: "Germany" });
    const newBalance = await this.brandsService.create({ name: "New Balance", country: "USA" });
    const converse = await this.brandsService.create({ name: "Converse", country: "USA" });
    const asics = await this.brandsService.create({ name: "Asics", country: "Japan" });

    const catalog = [
      {
        sku: "NIKE-AF1-42",
        name: "Nike Air Force 1 '07 White",
        brandId: nike.id,
        category: "Lifestyle",
        size: 42,
        price: 120,
        stock: 15,
      },
      {
        sku: "ADI-UB23-41",
        name: "Adidas Ultraboost Light",
        brandId: adidas.id,
        category: "Running",
        size: 41,
        price: 190,
        stock: 8,
      },
      {
        sku: "NB-550-42",
        name: "New Balance 550 White Green",
        brandId: newBalance.id,
        category: "Lifestyle",
        size: 42,
        price: 130,
        stock: 10,
      },
      {
        sku: "CONV-70-40",
        name: "Converse Chuck 70 High Black",
        brandId: converse.id,
        category: "Classic",
        size: 40,
        price: 90,
        stock: 20,
      },
      {
        sku: "ASICS-K14-43",
        name: "Asics Gel-Kayano 14 Silver",
        brandId: asics.id,
        category: "Running",
        size: 43,
        price: 165,
        stock: 5,
      },
    ];

    for (const item of catalog) {
      await this.shoesService.create(item);
    }
    this.logger.log(`Seeded 5 brands and ${catalog.length} sneakers`);
  }
}
