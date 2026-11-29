import * as vscode from "vscode";
import type { ExtractedRouteEntry } from "@bunest/cli";
import { bunestIcon, httpMethodIcon } from "../ui/icons";
import {
  extractRouteDecoratorMeta,
  readSourceSafe,
  type ExtractedRouteMeta,
} from "../webview/route-schema-extractor";
import type { BunestWorkspaceIndex } from "../workspace/workspace-index";

export class RouteTreeItem extends vscode.TreeItem {
  constructor(
    label: string,
    collapsibleState: vscode.TreeItemCollapsibleState,
    public readonly kind: "controller" | "method-group" | "route",
    public readonly groupKey?: string,
    public readonly route?: ExtractedRouteEntry,
    public readonly meta?: ExtractedRouteMeta,
  ) {
    super(label, collapsibleState);
    if (kind === "controller") {
      this.iconPath = bunestIcon("controller", "symbol-class");
      this.contextValue = "bunestController";
    } else if (kind === "method-group") {
      this.iconPath = httpMethodIcon(groupKey ?? "GET");
      this.contextValue = "bunestMethodGroup";
    } else if (route) {
      const guarded =
        Boolean(meta?.isGuarded) ||
        /guard|auth|role|jwt/i.test(
          `${route.controllerName} ${route.handlerName}`,
        );
      const statusPart =
        meta?.statusCode !== undefined ? `[${meta.statusCode}] ` : "";
      const summaryPart = meta?.summary ? `${meta.summary} · ` : "";
      this.description = `${guarded ? "🔒 " : ""}${statusPart}${summaryPart}${route.handlerName}() → ${route.responseTypeText}`;

      const tooltipLines = [
        `${route.method} ${route.path}${meta?.statusCode !== undefined ? ` (HTTP ${meta.statusCode})` : ""}`,
        ...(meta?.summary ? [`Summary: ${meta.summary}`] : []),
        ...(meta?.tags && meta.tags.length > 0
          ? [`Tags: ${meta.tags.join(", ")}`]
          : []),
        ...(guarded ? ["Auth: Protected"] : []),
        `Controller: ${route.controllerName}.${route.handlerName}()`,
        `Body: ${route.bodyTypeText}`,
        `Response: ${route.responseTypeText}`,
      ];
      this.tooltip = tooltipLines.join("\n");
      this.contextValue = "bunestRoute";
      this.iconPath = httpMethodIcon(route.method);
      if (route.location) {
        this.command = {
          command: "bunest.revealLocation",
          title: "Open Route Handler",
          arguments: [route.location],
        };
      }
    }
  }
}

export class BunestRoutesTreeProvider
  implements vscode.TreeDataProvider<RouteTreeItem>
{
  private readonly onDidChangeEmitter = new vscode.EventEmitter<
    RouteTreeItem | undefined
  >();
  readonly onDidChangeTreeData = this.onDidChangeEmitter.event;

  private filterQuery = "";
  private groupBy: "controller" | "method" = "controller";

  constructor(private readonly index: BunestWorkspaceIndex) {
    index.onDidUpdate(() => this.onDidChangeEmitter.fire(undefined));
  }

  setFilter(query: string): void {
    this.filterQuery = query.trim().toLowerCase();
    this.onDidChangeEmitter.fire(undefined);
  }

  getFilter(): string {
    return this.filterQuery;
  }

  toggleGroupBy(): "controller" | "method" {
    this.groupBy = this.groupBy === "controller" ? "method" : "controller";
    this.onDidChangeEmitter.fire(undefined);
    return this.groupBy;
  }

  getTreeItem(element: RouteTreeItem): vscode.TreeItem {
    return element;
  }

  getChildren(element?: RouteTreeItem): RouteTreeItem[] {
    const rawRoutes = this.index
      .getAllSnapshots()
      .flatMap((s) => s.scan.routes);

    const sourceCache = new Map<string, string | undefined>();
    const getMeta = (r: ExtractedRouteEntry): ExtractedRouteMeta => {
      let src: string | undefined;
      if (r.sourceFile) {
        if (!sourceCache.has(r.sourceFile)) {
          sourceCache.set(r.sourceFile, readSourceSafe(r.sourceFile));
        }
        src = sourceCache.get(r.sourceFile);
      }
      return extractRouteDecoratorMeta(src, r);
    };

    let entries = rawRoutes.map((route) => ({ route, meta: getMeta(route) }));

    if (this.filterQuery) {
      entries = entries.filter(({ route: r, meta }) =>
        `${r.method} ${r.path} ${r.controllerName} ${r.handlerName} ${meta.summary ?? ""} ${meta.tags.join(" ")}`
          .toLowerCase()
          .includes(this.filterQuery),
      );
    }

    if (!element) {
      const grouped = new Map<
        string,
        Array<{ route: ExtractedRouteEntry; meta: ExtractedRouteMeta }>
      >();
      for (const entry of entries) {
        const key =
          this.groupBy === "method"
            ? entry.route.method
            : entry.route.controllerName;
        const list = grouped.get(key) ?? [];
        list.push(entry);
        grouped.set(key, list);
      }
      return [...grouped.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, list]) => {
          const item = new RouteTreeItem(
            key,
            vscode.TreeItemCollapsibleState.Expanded,
            this.groupBy === "method" ? "method-group" : "controller",
            key,
          );
          const groupTags = new Set<string>();
          if (this.groupBy === "controller") {
            for (const entry of list) {
              for (const tag of entry.meta.tags) groupTags.add(tag);
            }
          }
          const tagSuffix =
            groupTags.size > 0 ? ` · ${[...groupTags].join(", ")}` : "";
          item.description = `${list.length} route${list.length === 1 ? "" : "s"}${tagSuffix}`;
          return item;
        });
    }

    if (
      (element.kind === "controller" || element.kind === "method-group") &&
      element.groupKey
    ) {
      return entries
        .filter(({ route: r }) =>
          this.groupBy === "method"
            ? r.method === element.groupKey
            : r.controllerName === element.groupKey,
        )
        .map(
          ({ route: r, meta }) =>
            new RouteTreeItem(
              `${r.method} ${r.path}`,
              vscode.TreeItemCollapsibleState.None,
              "route",
              element.groupKey,
              r,
              meta,
            ),
        );
    }

    return [];
  }
}
