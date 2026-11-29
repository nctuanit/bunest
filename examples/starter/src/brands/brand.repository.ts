import { CrudRepository, Repository } from "@bunest/orm";
import { BrandEntity } from "./brand.entity";

@Repository(BrandEntity)
export abstract class BrandRepository extends CrudRepository<BrandEntity, number> {
  abstract findByName(name: string): Promise<BrandEntity | null>;

  abstract existsByName(name: string): Promise<boolean>;
}
