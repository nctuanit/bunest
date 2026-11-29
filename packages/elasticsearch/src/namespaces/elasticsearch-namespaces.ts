import { ensurePrefix, type JsonValue } from "@bunest/core/common";
import type {
  AcknowledgedResponse,
  BulkResponse,
  CatResponse,
  ClusterHealthResponse,
  EsDocument,
  EsExtraField,
  EsObject,
  EsParams,
  EsQueryParams,
  EsQueryParamValue,
  EsResponse,
  EsRestResponse,
  IndicesGetMappingResponse,
  IngestGetPipelineResponse,
  SearchRequest,
  SearchResponse,
  SqlQueryResponse,
  TransportRequestOptions,
  TransportRequestParams,
  TransportResult,
} from "../interfaces/elasticsearch-types.interface";
import type { ElasticsearchTransport } from "../transport/elasticsearch-transport";

export function encodeSegment(value: EsExtraField): string {
  if (Array.isArray(value)) {
    return value.map((v) => encodeURIComponent(String(v))).join(",");
  }
  return encodeURIComponent(String(value));
}

export function splitParams(
  params: EsParams | undefined,
  pathKeys: readonly string[],
  bodyKeys?: readonly string[],
): { querystring: EsQueryParams; body?: EsObject } {
  const querystring: EsQueryParams = {};
  const pathSet = new Set(pathKeys);
  const bodySet = bodyKeys ? new Set(bodyKeys) : null;
  let body: EsObject | undefined;

  if (!params) {
    return { querystring };
  }

  if (params.body !== undefined) {
    body = params.body as EsObject;
  }

  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || k === "body" || pathSet.has(k)) {
      continue;
    }
    if (bodySet && bodySet.has(k)) {
      if (!body) body = {};
      body[k] = v as JsonValue;
    } else {
      querystring[k] = v as EsQueryParamValue;
    }
  }

  return { querystring, body };
}

export function dispatchRequest<
  T = EsRestResponse,
  TOptions extends TransportRequestOptions | undefined = undefined,
>(
  transport: ElasticsearchTransport,
  req: TransportRequestParams,
  options?: TOptions,
): Promise<EsResponse<T, TOptions>>;
export function dispatchRequest<T = EsRestResponse>(
  transport: ElasticsearchTransport,
  req: TransportRequestParams,
  options?: TransportRequestOptions,
): Promise<T | TransportResult<T>>;
export async function dispatchRequest<T = EsRestResponse>(
  transport: ElasticsearchTransport,
  req: TransportRequestParams,
  options?: TransportRequestOptions,
): Promise<T | TransportResult<T>> {
  const res = await transport.request<T>(req, options);
  return options?.meta ? res : res.body;
}

export class IndicesApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  create<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["index"],
      ["aliases", "mappings", "settings"],
    );
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "PUT",
        path: `/${encodeSegment(params.index)}`,
        querystring,
        body,
      },
      options,
    );
  }

  delete<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "DELETE",
        path: `/${encodeSegment(params.index)}`,
        querystring,
      },
      options,
    );
  }

  async exists(
    params: EsParams,
    options?: TransportRequestOptions,
  ): Promise<boolean | TransportResult<boolean>> {
    const { querystring } = splitParams(params, ["index"]);
    const res = await this.transport.request(
      { method: "HEAD", path: `/${encodeSegment(params.index)}`, querystring },
      { ...options, ignore: [...(options?.ignore ?? []), 404] },
    );
    const exists = res.statusCode >= 200 && res.statusCode < 300;
    return options?.meta ? { ...res, body: exists } : exists;
  }

  get<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path: `/${encodeSegment(params.index)}`, querystring },
      options,
    );
  }

  refresh<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    const path = params.index
      ? `/${encodeSegment(params.index)}/_refresh`
      : "/_refresh";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path, querystring },
      options,
    );
  }

  flush<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    const path = params.index
      ? `/${encodeSegment(params.index)}/_flush`
      : "/_flush";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path, querystring },
      options,
    );
  }

  putMapping<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["index"],
      [
        "properties",
        "dynamic",
        "dynamic_templates",
        "dynamic_date_formats",
        "date_detection",
        "numeric_detection",
        "_source",
        "_routing",
        "_meta",
        "runtime",
      ],
    );
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "PUT",
        path: `/${encodeSegment(params.index)}/_mapping`,
        querystring,
        body,
      },
      options,
    );
  }

  getMapping<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<IndicesGetMappingResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    const path = params.index
      ? `/${encodeSegment(params.index)}/_mapping`
      : "/_mapping";
    return dispatchRequest<IndicesGetMappingResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  putSettings<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(params, ["index"], ["settings"]);
    const path = params.index
      ? `/${encodeSegment(params.index)}/_settings`
      : "/_settings";
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      { method: "PUT", path, querystring, body },
      options,
    );
  }

  getSettings<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index", "name"]);
    let path = params.index
      ? `/${encodeSegment(params.index)}/_settings`
      : "/_settings";
    if (params.name) {
      path += `/${encodeSegment(params.name)}`;
    }
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  stats<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index", "metric"]);
    let path = params.index
      ? `/${encodeSegment(params.index)}/_stats`
      : "/_stats";
    if (params.metric) {
      path += `/${encodeSegment(params.metric)}`;
    }
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  open<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "POST",
        path: `/${encodeSegment(params.index)}/_open`,
        querystring,
      },
      options,
    );
  }

  close<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "POST",
        path: `/${encodeSegment(params.index)}/_close`,
        querystring,
      },
      options,
    );
  }

  forcemerge<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    const path = params.index
      ? `/${encodeSegment(params.index)}/_forcemerge`
      : "/_forcemerge";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path, querystring },
      options,
    );
  }

  clearCache<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    const path = params.index
      ? `/${encodeSegment(params.index)}/_cache/clear`
      : "/_cache/clear";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path, querystring },
      options,
    );
  }

  putAlias<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["index", "name"],
      [
        "filter",
        "index_routing",
        "is_hidden",
        "is_write_index",
        "routing",
        "search_routing",
      ],
    );
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "PUT",
        path: `/${encodeSegment(params.index)}/_alias/${encodeSegment(params.name)}`,
        querystring,
        body,
      },
      options,
    );
  }

  deleteAlias<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index", "name"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "DELETE",
        path: `/${encodeSegment(params.index)}/_alias/${encodeSegment(params.name)}`,
        querystring,
      },
      options,
    );
  }

  getAlias<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index", "name"]);
    const prefix = params.index ? `/${encodeSegment(params.index)}` : "";
    const suffix = params.name ? `/${encodeSegment(params.name)}` : "";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path: `${prefix}/_alias${suffix}`, querystring },
      options,
    );
  }

  async existsAlias(
    params: EsParams,
    options?: TransportRequestOptions,
  ): Promise<boolean | TransportResult<boolean>> {
    const { querystring } = splitParams(params, ["index", "name"]);
    const prefix = params.index ? `/${encodeSegment(params.index)}` : "";
    const suffix = params.name ? `/${encodeSegment(params.name)}` : "";
    const res = await this.transport.request(
      { method: "HEAD", path: `${prefix}/_alias${suffix}`, querystring },
      { ...options, ignore: [...(options?.ignore ?? []), 404] },
    );
    const exists = res.statusCode >= 200 && res.statusCode < 300;
    return options?.meta ? { ...res, body: exists } : exists;
  }

  updateAliases<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(params, [], ["actions"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      { method: "POST", path: "/_aliases", querystring, body },
      options,
    );
  }

  analyze<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["index"],
      [
        "analyzer",
        "attributes",
        "char_filter",
        "explain",
        "field",
        "filter",
        "normalizer",
        "text",
        "tokenizer",
      ],
    );
    const path = params.index
      ? `/${encodeSegment(params.index)}/_analyze`
      : "/_analyze";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path, querystring, body },
      options,
    );
  }

  putIndexTemplate<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["name"],
      [
        "index_patterns",
        "template",
        "composed_of",
        "priority",
        "version",
        "_meta",
        "data_stream",
        "allow_auto_create",
      ],
    );
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "PUT",
        path: `/_index_template/${encodeSegment(params.name)}`,
        querystring,
        body,
      },
      options,
    );
  }

  getIndexTemplate<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["name"]);
    const path = params.name
      ? `/_index_template/${encodeSegment(params.name)}`
      : "/_index_template";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  deleteIndexTemplate<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring } = splitParams(params, ["name"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "DELETE",
        path: `/_index_template/${encodeSegment(params.name)}`,
        querystring,
      },
      options,
    );
  }
}

export class ClusterApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  health<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<ClusterHealthResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    const path = params.index
      ? `/_cluster/health/${encodeSegment(params.index)}`
      : "/_cluster/health";
    return dispatchRequest<ClusterHealthResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  state<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["metric", "index"]);
    let path = "/_cluster/state";
    if (params.metric) path += `/${encodeSegment(params.metric)}`;
    if (params.index) path += `/${encodeSegment(params.index)}`;
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  stats<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["node_id"]);
    const path = params.node_id
      ? `/_cluster/stats/nodes/${encodeSegment(params.node_id)}`
      : "/_cluster/stats";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  getSettings<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, []);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path: "/_cluster/settings", querystring },
      options,
    );
  }

  putSettings<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      [],
      ["persistent", "transient"],
    );
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      { method: "PUT", path: "/_cluster/settings", querystring, body },
      options,
    );
  }

  pendingTasks<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, []);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path: "/_cluster/pending_tasks", querystring },
      options,
    );
  }

  allocationExplain<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      [],
      ["index", "shard", "primary", "current_node"],
    );
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "POST",
        path: "/_cluster/allocation/explain",
        querystring,
        body,
      },
      options,
    );
  }
}

export class CatApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  indices<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<CatResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    const path = params.index
      ? `/_cat/indices/${encodeSegment(params.index)}`
      : "/_cat/indices";
    return dispatchRequest<CatResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  health<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<CatResponse, TOptions>> {
    const { querystring } = splitParams(params, []);
    return dispatchRequest<CatResponse, TOptions>(
      this.transport,
      { method: "GET", path: "/_cat/health", querystring },
      options,
    );
  }

  nodes<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<CatResponse, TOptions>> {
    const { querystring } = splitParams(params, []);
    return dispatchRequest<CatResponse, TOptions>(
      this.transport,
      { method: "GET", path: "/_cat/nodes", querystring },
      options,
    );
  }

  shards<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<CatResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    const path = params.index
      ? `/_cat/shards/${encodeSegment(params.index)}`
      : "/_cat/shards";
    return dispatchRequest<CatResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  count<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<CatResponse, TOptions>> {
    const { querystring } = splitParams(params, ["index"]);
    const path = params.index
      ? `/_cat/count/${encodeSegment(params.index)}`
      : "/_cat/count";
    return dispatchRequest<CatResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  aliases<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<CatResponse, TOptions>> {
    const { querystring } = splitParams(params, ["name"]);
    const path = params.name
      ? `/_cat/aliases/${encodeSegment(params.name)}`
      : "/_cat/aliases";
    return dispatchRequest<CatResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  tasks<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<CatResponse, TOptions>> {
    const { querystring } = splitParams(params, []);
    return dispatchRequest<CatResponse, TOptions>(
      this.transport,
      { method: "GET", path: "/_cat/tasks", querystring },
      options,
    );
  }
}

export class IngestApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  putPipeline<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["id"],
      ["description", "processors", "on_failure", "version", "_meta"],
    );
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "PUT",
        path: `/_ingest/pipeline/${encodeSegment(params.id)}`,
        querystring,
        body,
      },
      options,
    );
  }

  getPipeline<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<IngestGetPipelineResponse, TOptions>> {
    const { querystring } = splitParams(params, ["id"]);
    const path = params.id
      ? `/_ingest/pipeline/${encodeSegment(params.id)}`
      : "/_ingest/pipeline";
    return dispatchRequest<IngestGetPipelineResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  deletePipeline<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring } = splitParams(params, ["id"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "DELETE",
        path: `/_ingest/pipeline/${encodeSegment(params.id)}`,
        querystring,
      },
      options,
    );
  }

  simulate<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["id"],
      ["docs", "pipeline"],
    );
    const path = params.id
      ? `/_ingest/pipeline/${encodeSegment(params.id)}/_simulate`
      : "/_ingest/pipeline/_simulate";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path, querystring, body },
      options,
    );
  }
}

export class TasksApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  get<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["task_id"]);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "GET",
        path: `/_tasks/${encodeSegment(params.task_id)}`,
        querystring,
      },
      options,
    );
  }

  list<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams = {}, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, []);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path: "/_tasks", querystring },
      options,
    );
  }

  cancel<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["task_id"]);
    const path = params.task_id
      ? `/_tasks/${encodeSegment(params.task_id)}/_cancel`
      : "/_tasks/_cancel";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path, querystring },
      options,
    );
  }
}

export class NodesApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  info<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams = {}, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["node_id", "metric"]);
    let path = "/_nodes";
    if (params.node_id) path += `/${encodeSegment(params.node_id)}`;
    if (params.metric) path += `/${encodeSegment(params.metric)}`;
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  stats<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["node_id", "metric"]);
    let path = params.node_id
      ? `/_nodes/${encodeSegment(params.node_id)}/stats`
      : "/_nodes/stats";
    if (params.metric) path += `/${encodeSegment(params.metric)}`;
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }
}

export class SnapshotApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  createRepository<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["repository"],
      ["type", "settings", "verify"],
    );
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "PUT",
        path: `/_snapshot/${encodeSegment(params.repository)}`,
        querystring,
        body,
      },
      options,
    );
  }

  getRepository<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["repository"]);
    const path = params.repository
      ? `/_snapshot/${encodeSegment(params.repository)}`
      : "/_snapshot";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  create<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["repository", "snapshot"],
      [
        "indices",
        "ignore_unavailable",
        "include_global_state",
        "metadata",
        "partial",
      ],
    );
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "PUT",
        path: `/_snapshot/${encodeSegment(params.repository)}/${encodeSegment(params.snapshot)}`,
        querystring,
        body,
      },
      options,
    );
  }

  get<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["repository", "snapshot"]);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "GET",
        path: `/_snapshot/${encodeSegment(params.repository)}/${encodeSegment(params.snapshot)}`,
        querystring,
      },
      options,
    );
  }

  delete<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring } = splitParams(params, ["repository", "snapshot"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "DELETE",
        path: `/_snapshot/${encodeSegment(params.repository)}/${encodeSegment(params.snapshot)}`,
        querystring,
      },
      options,
    );
  }

  restore<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["repository", "snapshot"],
      [
        "indices",
        "ignore_unavailable",
        "include_global_state",
        "rename_pattern",
        "rename_replacement",
      ],
    );
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "POST",
        path: `/_snapshot/${encodeSegment(params.repository)}/${encodeSegment(params.snapshot)}/_restore`,
        querystring,
        body,
      },
      options,
    );
  }
}

export class SecurityApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  authenticate<TOptions extends TransportRequestOptions | undefined = undefined>(options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path: "/_security/_authenticate" },
      options,
    );
  }

  createApiKey<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      [],
      ["name", "expiration", "role_descriptors", "metadata"],
    );
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path: "/_security/api_key", querystring, body },
      options,
    );
  }

  getApiKey<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, []);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path: "/_security/api_key", querystring },
      options,
    );
  }

  invalidateApiKey<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      [],
      ["id", "ids", "name", "owner", "realm_name", "username"],
    );
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "DELETE", path: "/_security/api_key", querystring, body },
      options,
    );
  }
}

export class SqlApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  query<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<SqlQueryResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      [],
      [
        "query",
        "cursor",
        "fetch_size",
        "filter",
        "params",
        "time_zone",
        "columnar",
      ],
    );
    return dispatchRequest<SqlQueryResponse, TOptions>(
      this.transport,
      { method: "POST", path: "/_sql", querystring, body },
      options,
    );
  }

  clearCursor<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(params, [], ["cursor"]);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path: "/_sql/close", querystring, body },
      options,
    );
  }

  translate<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      [],
      ["query", "fetch_size", "filter", "params"],
    );
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path: "/_sql/translate", querystring, body },
      options,
    );
  }
}

export class EsqlApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  query<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<SqlQueryResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      [],
      ["query", "filter", "params", "columnar", "locale"],
    );
    return dispatchRequest<SqlQueryResponse, TOptions>(
      this.transport,
      { method: "POST", path: "/_query", querystring, body },
      options,
    );
  }

  asyncQuery<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      [],
      [
        "query",
        "filter",
        "params",
        "wait_for_completion_timeout",
        "keep_alive",
      ],
    );
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path: "/_query/async", querystring, body },
      options,
    );
  }

  asyncQueryGet<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["id"]);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "GET",
        path: `/_query/async/${encodeSegment(params.id)}`,
        querystring,
      },
      options,
    );
  }

  asyncQueryDelete<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["id"]);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "DELETE",
        path: `/_query/async/${encodeSegment(params.id)}`,
        querystring,
      },
      options,
    );
  }
}

export class AsyncSearchApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  submit<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring, body } = splitParams(
      params,
      ["index"],
      ["query", "aggs", "size", "from", "sort", "_source"],
    );
    const path = params.index
      ? `/${encodeSegment(params.index)}/_async_search`
      : "/_async_search";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "POST", path, querystring, body },
      options,
    );
  }

  get<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["id"]);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "GET",
        path: `/_async_search/${encodeSegment(params.id)}`,
        querystring,
      },
      options,
    );
  }

  status<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["id"]);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "GET",
        path: `/_async_search/status/${encodeSegment(params.id)}`,
        querystring,
      },
      options,
    );
  }

  delete<TOptions extends TransportRequestOptions | undefined = undefined>(params: EsParams, options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["id"]);
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      {
        method: "DELETE",
        path: `/_async_search/${encodeSegment(params.id)}`,
        querystring,
      },
      options,
    );
  }
}

export class IlmApi {
  constructor(private readonly transport: ElasticsearchTransport) {}

  putLifecycle<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring, body } = splitParams(params, ["policy"], ["policy"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "PUT",
        path: `/_ilm/policy/${encodeSegment(params.policy)}`,
        querystring,
        body: params.body ?? params,
      },
      options,
    );
  }

  getLifecycle<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams = {},
    options?: TOptions,
  ): Promise<EsResponse<EsRestResponse, TOptions>> {
    const { querystring } = splitParams(params, ["policy"]);
    const path = params.policy
      ? `/_ilm/policy/${encodeSegment(params.policy)}`
      : "/_ilm/policy";
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path, querystring },
      options,
    );
  }

  deleteLifecycle<TOptions extends TransportRequestOptions | undefined = undefined>(
    params: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<AcknowledgedResponse, TOptions>> {
    const { querystring } = splitParams(params, ["policy"]);
    return dispatchRequest<AcknowledgedResponse, TOptions>(
      this.transport,
      {
        method: "DELETE",
        path: `/_ilm/policy/${encodeSegment(params.policy)}`,
        querystring,
      },
      options,
    );
  }

  getStatus<TOptions extends TransportRequestOptions | undefined = undefined>(options?: TOptions): Promise<EsResponse<EsRestResponse, TOptions>> {
    return dispatchRequest<EsRestResponse, TOptions>(
      this.transport,
      { method: "GET", path: "/_ilm/status" },
      options,
    );
  }
}

export class RestNamespaceApi {
  constructor(
    protected readonly transport: ElasticsearchTransport,
    readonly basePath: string,
  ) {}

  request<
    T = EsRestResponse,
    TOptions extends TransportRequestOptions | undefined = undefined,
  >(
    method: string,
    subPath = "",
    params?: EsParams,
    options?: TOptions,
  ): Promise<EsResponse<T, TOptions>> {
    const normalizedSub = subPath ? ensurePrefix(subPath, "/") : "";
    const { querystring, body } = splitParams(params, []);
    return dispatchRequest<T, TOptions>(
      this.transport,
      {
        method,
        path: `${this.basePath}${normalizedSub}`,
        querystring,
        body,
      },
      options,
    );
  }
}

export interface BulkHelperOptions<T extends object = EsDocument> {
  datasource: Iterable<T> | AsyncIterable<T>;
  onDocument: (doc: T) => EsObject | EsObject[];
  flushBytes?: number;
  refreshOnCompletion?: boolean | string;
  onDrop?: (doc: T) => void;
}

export interface BulkHelperResult {
  total: number;
  failed: number;
  retry: number;
  successful: number;
  time: number;
  bytes: number;
  aborted: boolean;
}

export class ElasticsearchHelpers {
  constructor(private readonly transport: ElasticsearchTransport) {}

  async bulk<T extends object = EsDocument>(
    options: BulkHelperOptions<T>,
  ): Promise<BulkHelperResult> {
    const started = performance.now();
    const flushBytes = options.flushBytes ?? 5 * 1024 * 1024;
    let total = 0;
    let successful = 0;
    let failed = 0;
    let bytes = 0;
    let batch: Array<EsObject | T> = [];
    let batchBytes = 0;

    const flush = async () => {
      if (batch.length === 0) return;
      const toSend = batch;
      batch = [];
      batchBytes = 0;
      const res = await this.transport.request<BulkResponse>({
        method: "POST",
        path: "/_bulk",
        body: toSend,
        ndjson: true,
        querystring: options.refreshOnCompletion
          ? { refresh: options.refreshOnCompletion }
          : undefined,
      });
      const items = res.body?.items ?? [];
      for (const item of items) {
        const opResult = Object.values(item)[0] as EsObject | undefined;
        if (opResult?.error) {
          failed += 1;
        } else {
          successful += 1;
        }
      }
    };

    for await (const doc of options.datasource) {
      total += 1;
      const actionOrPair = options.onDocument(doc);
      if (Array.isArray(actionOrPair)) {
        for (const entry of actionOrPair) {
          const line = JSON.stringify(entry);
          batchBytes += Buffer.byteLength(line, "utf8") + 1;
          bytes += Buffer.byteLength(line, "utf8") + 1;
          batch.push(entry);
        }
      } else {
        const actionLine = JSON.stringify(actionOrPair);
        const docLine = JSON.stringify(doc);
        const size =
          Buffer.byteLength(actionLine, "utf8") +
          Buffer.byteLength(docLine, "utf8") +
          2;
        batchBytes += size;
        bytes += size;
        batch.push(actionOrPair, doc);
      }

      if (batchBytes >= flushBytes) {
        await flush();
      }
    }

    await flush();

    return {
      total,
      failed,
      retry: 0,
      successful,
      time: Math.round(performance.now() - started),
      bytes,
      aborted: false,
    };
  }

  async *scrollDocuments<TDocument = EsDocument>(
    params: SearchRequest & { scroll?: string },
  ): AsyncGenerator<TDocument, void, void> {
    const scrollTtl = params.scroll ?? "1m";
    const { querystring, body } = splitParams(
      { ...params, scroll: scrollTtl },
      ["index"],
      [
        "query",
        "aggs",
        "aggregations",
        "from",
        "size",
        "sort",
        "_source",
        "highlight",
      ],
    );
    const searchPath = params.index
      ? `/${encodeSegment(params.index)}/_search`
      : "/_search";

    let res = await dispatchRequest<SearchResponse<TDocument>>(this.transport, {
      method: "POST",
      path: searchPath,
      querystring,
      body,
    });

    let scrollId: string | undefined = res._scroll_id;
    try {
      while (res.hits?.hits && res.hits.hits.length > 0) {
        for (const hit of res.hits.hits) {
          if (hit._source !== undefined) {
            yield hit._source;
          }
        }
        if (!scrollId) break;
        res = await dispatchRequest<SearchResponse<TDocument>>(this.transport, {
          method: "POST",
          path: "/_search/scroll",
          body: { scroll: scrollTtl, scroll_id: scrollId },
        });
        scrollId = res._scroll_id ?? scrollId;
      }
    } finally {
      if (scrollId) {
        await this.transport
          .request({
            method: "DELETE",
            path: "/_search/scroll",
            body: { scroll_id: scrollId },
          })
          .catch(() => {});
      }
    }
  }

  async *scrollSearch<TDocument = EsDocument>(
    params: SearchRequest & { scroll?: string },
  ): AsyncGenerator<
    { documents: TDocument[]; total: number; scrollId?: string },
    void,
    void
  > {
    const scrollTtl = params.scroll ?? "1m";
    const { querystring, body } = splitParams(
      { ...params, scroll: scrollTtl },
      ["index"],
      [
        "query",
        "aggs",
        "aggregations",
        "from",
        "size",
        "sort",
        "_source",
        "highlight",
      ],
    );
    const searchPath = params.index
      ? `/${encodeSegment(params.index)}/_search`
      : "/_search";

    let res = await dispatchRequest<SearchResponse<TDocument>>(this.transport, {
      method: "POST",
      path: searchPath,
      querystring,
      body,
    });
    let scrollId: string | undefined = res._scroll_id;
    try {
      while (res.hits?.hits && res.hits.hits.length > 0) {
        const total =
          typeof res.hits.total === "number"
            ? res.hits.total
            : (res.hits.total?.value ?? res.hits.hits.length);
        const documents = res.hits.hits
          .map((h: { _source?: TDocument }) => h._source)
          .filter(
            (s: TDocument | undefined): s is TDocument => s !== undefined,
          );
        yield { documents, total, scrollId };
        if (!scrollId) break;
        res = await dispatchRequest<SearchResponse<TDocument>>(this.transport, {
          method: "POST",
          path: "/_search/scroll",
          body: { scroll: scrollTtl, scroll_id: scrollId },
        });
        scrollId = res._scroll_id ?? scrollId;
      }
    } finally {
      if (scrollId) {
        await this.transport
          .request({
            method: "DELETE",
            path: "/_search/scroll",
            body: { scroll_id: scrollId },
          })
          .catch(() => {});
      }
    }
  }

  async search<TDocument = EsDocument>(
    params: SearchRequest,
  ): Promise<TDocument[]> {
    const { querystring, body } = splitParams(
      params,
      ["index"],
      [
        "query",
        "aggs",
        "aggregations",
        "from",
        "size",
        "sort",
        "_source",
        "highlight",
      ],
    );
    const searchPath = params.index
      ? `/${encodeSegment(params.index)}/_search`
      : "/_search";
    const res = await dispatchRequest<SearchResponse<TDocument>>(
      this.transport,
      {
        method: "POST",
        path: searchPath,
        querystring,
        body,
      },
    );
    return (res.hits?.hits ?? [])
      .map((h: { _source?: TDocument }) => h._source)
      .filter((s: TDocument | undefined): s is TDocument => s !== undefined);
  }
}
