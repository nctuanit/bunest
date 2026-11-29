import {
  Column,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
} from "@bunest/orm";
import { ShoeEntity } from "../shoes/shoe.entity";

@Entity("brands")
export class BrandEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ unique: true })
  name: string;

  @Column()
  country: string;

  @OneToMany(() => ShoeEntity, (shoe) => shoe.brand)
  shoes: ShoeEntity[];
}
