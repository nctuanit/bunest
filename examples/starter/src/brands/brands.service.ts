import { ConflictException, Injectable, NotFoundException } from "@bunest/core";
import { InjectRepository, type OrmRepository } from "@bunest/orm";
import { BrandEntity } from "./brand.entity";
import { BrandRepository } from "./brand.repository";
import { CreateBrandDto } from "./dto/create-brand.dto";

@Injectable()
export class BrandsService {
  constructor(
    private readonly brandRepo: BrandRepository,
    // Used for eager `relations: { shoes: true }` queries
    @InjectRepository(BrandEntity)
    private readonly brandOrmRepo: OrmRepository<BrandEntity>,
  ) {}

  findAll(): Promise<BrandEntity[]> {
    return this.brandOrmRepo.find({
      relations: { shoes: true },
      order: { name: "ASC" },
    });
  }

  async findOne(id: number): Promise<BrandEntity> {
    const brand = await this.brandOrmRepo.findOne({
      where: { id },
      relations: { shoes: true },
    });
    if (!brand) {
      throw new NotFoundException(`Brand #${id} not found`);
    }
    return brand;
  }

  findByName(name: string): Promise<BrandEntity | null> {
    return this.brandRepo.findByName(name);
  }

  async create(dto: CreateBrandDto): Promise<BrandEntity> {
    if (await this.brandRepo.existsByName(dto.name)) {
      throw new ConflictException(`Brand "${dto.name}" already exists`);
    }
    return this.brandRepo.save({
      name: dto.name,
      country: dto.country,
    });
  }
}
