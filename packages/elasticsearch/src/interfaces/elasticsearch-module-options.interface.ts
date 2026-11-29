import type { FactoryDependency, ModuleMetadata, Type } from "@bunest/core";
import type { ClientOptions } from "./elasticsearch-types.interface";

export type ElasticsearchModuleOptions = ClientOptions;

export interface ElasticsearchOptionsFactory {
  createElasticsearchOptions():
    Promise<ElasticsearchModuleOptions> | ElasticsearchModuleOptions;
}

export interface ElasticsearchModuleAsyncOptions extends Pick<
  ModuleMetadata,
  "imports"
> {
  useExisting?: Type<ElasticsearchOptionsFactory>;
  useClass?: Type<ElasticsearchOptionsFactory>;
  useFactory?: (
    ...args: never[]
  ) => Promise<ElasticsearchModuleOptions> | ElasticsearchModuleOptions;
  inject?: FactoryDependency[];
}
