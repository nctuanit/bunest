import { Module, type DynamicModule } from "@bunest/core";
import { InMemoryDisk, StorageModule } from "@bunest/storage";
import { FilesModule } from "./files/files.module";

@Module({})
export class AppModule {
  static register(): DynamicModule {
    return {
      module: AppModule,
      imports: [
        StorageModule.forRoot({
          default: "uploads",
          disks: {
            uploads: new InMemoryDisk(),
          },
        }),
        FilesModule,
      ],
    };
  }
}
