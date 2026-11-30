import type {
  PlaygroundDevtoolsGraph,
  PlaygroundPartialGraph,
} from "./protocol";

export interface RenderedGraphNode {
  readonly id: string;
  readonly label: string;
  readonly kind: "module" | "controller" | "provider";
  readonly moduleName: string;
  readonly scope?: string;
  readonly initTimeMs?: number;
  readonly isExported?: boolean;
  readonly isGlobal?: boolean;
  readonly isError?: boolean;
  readonly dependencies: readonly string[];
  readonly routeCount?: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface RenderedGraphEdge {
  readonly from: string;
  readonly to: string;
  readonly type: "import" | "re-export" | "provides" | "provider-dependency";
  readonly isError?: boolean;
}

export interface GraphLayout {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly RenderedGraphNode[];
  readonly edges: readonly RenderedGraphEdge[];
}

function esc(s: string): string {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function trunc(s: string, max = 22): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function layoutLiveDevtoolsGraph(
  graph: PlaygroundDevtoolsGraph,
): GraphLayout {
  const colW = 196;
  const colGap = 86;
  const nodeH = 56;
  const rowGap = 20;
  const padX = 28;
  const padY = 42;

  const nodes: RenderedGraphNode[] = [];
  const edges: RenderedGraphEdge[] = [];

  const modX = padX;
  const ctrlX = padX + colW + colGap;
  const provX = padX + (colW + colGap) * 2;

  const modIdByRaw = new Map<string, string>();
  graph.modules.forEach((m, idx) => {
    const id = `mod:${m.id}`;
    modIdByRaw.set(m.id, id);
    nodes.push({
      id,
      label: m.name,
      kind: "module",
      moduleName: m.name,
      isGlobal: m.isGlobal,
      initTimeMs: m.initTimeMs,
      dependencies: m.imports,
      x: modX,
      y: padY + idx * (nodeH + rowGap),
      w: colW,
      h: nodeH,
    });
  });

  const ctrlIdByName = new Map<string, string>();
  graph.controllers.forEach((c, idx) => {
    const id = `ctrl:${c.moduleId}:${c.name}`;
    ctrlIdByName.set(c.name, id);
    nodes.push({
      id,
      label: c.name,
      kind: "controller",
      moduleName: c.moduleName,
      scope: c.scope,
      initTimeMs: c.initTimeMs,
      routeCount: c.routeCount,
      dependencies: [],
      x: ctrlX,
      y: padY + idx * (nodeH + rowGap),
      w: colW,
      h: nodeH,
    });
    const modNodeId = modIdByRaw.get(c.moduleId);
    if (modNodeId) {
      edges.push({ from: modNodeId, to: id, type: "provides" });
    }
  });

  const provIdByRaw = new Map<string, string>();
  const provIdByToken = new Map<string, string>();
  // Filter out noisy internal core framework tokens so user architecture shines clearly
  const visibleProviders = graph.providers.filter(
    (p) =>
      p.token !== "ModuleRef" &&
      p.token !== "DiscoveryService" &&
      p.token !== "MetadataScanner" &&
      p.token !== "Reflector" &&
      p.token !== "SerializedGraph" &&
      !p.token.startsWith("Symbol(bunest:"),
  );

  visibleProviders.forEach((p, idx) => {
    const id = `prov:${p.id}`;
    provIdByRaw.set(p.id, id);
    if (!provIdByToken.has(p.token)) {
      provIdByToken.set(p.token, id);
    }
    nodes.push({
      id,
      label: p.token,
      kind: "provider",
      moduleName: p.moduleName,
      scope: p.scope,
      isExported: p.isExported,
      initTimeMs: p.initTimeMs,
      dependencies: p.dependencies,
      x: provX,
      y: padY + idx * (nodeH + rowGap),
      w: colW,
      h: nodeH,
    });
    const modNodeId = modIdByRaw.get(p.moduleId);
    if (modNodeId) {
      edges.push({ from: modNodeId, to: id, type: "provides" });
    }
  });

  for (const e of graph.edges) {
    if (e.type === "import" || e.type === "re-export") {
      const from = modIdByRaw.get(e.from);
      const to = modIdByRaw.get(e.to);
      if (from && to && from !== to) {
        edges.push({ from, to, type: e.type });
      }
    } else if (e.type === "provider-dependency") {
      const from = provIdByRaw.get(e.from);
      const to = provIdByToken.get(e.to);
      if (from && to && from !== to) {
        edges.push({ from, to, type: "provider-dependency" });
      }
    }
  }

  // Link controllers to providers based on serializedGraph or shared module providers
  if (graph.serializedGraph?.edges) {
    for (const se of Object.values(graph.serializedGraph.edges)) {
      const src = graph.serializedGraph.nodes[se.source];
      const dst = graph.serializedGraph.nodes[se.target];
      if (!src || !dst) continue;
      if (src.metadata?.type === "controller" && dst.metadata?.type === "provider") {
        const fromId = ctrlIdByName.get(src.label);
        const toId = provIdByToken.get(dst.label);
        if (fromId && toId) {
          edges.push({ from: fromId, to: toId, type: "provider-dependency" });
        }
      }
    }
  }

  const maxRows = Math.max(
    graph.modules.length,
    graph.controllers.length,
    visibleProviders.length,
    1,
  );
  const width = padX * 2 + colW * 3 + colGap * 2;
  const height = Math.max(250, padY + maxRows * (nodeH + rowGap) + 28);
  return { width, height, nodes, edges };
}

export function layoutPartialErrorGraph(
  partial: PlaygroundPartialGraph,
): GraphLayout {
  const colW = 196;
  const colGap = 86;
  const nodeH = 56;
  const rowGap = 20;
  const padX = 28;
  const padY = 42;

  const mods = partial.nodes.filter((n) => n.kind === "module");
  const ctrls = partial.nodes.filter((n) => n.kind === "controller");
  const provs = partial.nodes.filter((n) => n.kind === "provider");

  const nodes: RenderedGraphNode[] = [];
  const pushCol = (
    list: readonly PlaygroundPartialGraph["nodes"][number][],
    colIdx: number,
  ): void => {
    list.forEach((n, idx) => {
      nodes.push({
        id: n.id,
        label: n.name,
        kind: n.kind,
        moduleName: n.moduleName,
        scope: n.scope,
        isError: n.isError,
        dependencies: partial.edges
          .filter((e) => e.from === n.id && e.type === "provider-dependency")
          .map((e) => e.to.replace(/^[^:]+:/, "")),
        x: padX + colIdx * (colW + colGap),
        y: padY + idx * (nodeH + rowGap),
        w: colW,
        h: nodeH,
      });
    });
  };

  pushCol(mods, 0);
  pushCol(ctrls, 1);
  pushCol(provs, 2);

  const maxRows = Math.max(mods.length, ctrls.length, provs.length, 1);
  const width = padX * 2 + colW * 3 + colGap * 2;
  const height = Math.max(250, padY + maxRows * (nodeH + rowGap) + 28);
  return {
    width,
    height,
    nodes,
    edges: partial.edges.map((e) => ({
      from: e.from,
      to: e.to,
      type: e.type,
      isError: e.isError,
    })),
  };
}

export function renderDiGraphSvg(
  layout: GraphLayout,
  selectedId: string | null,
  colLabels: { modules: string; controllers: string; providers: string },
): string {
  const nodeMap = new Map(layout.nodes.map((n) => [n.id, n]));
  const colW = 196;
  const colGap = 86;
  const padX = 28;

  const colHeaders = `
    <text x="${padX}" y="22" class="pg-svg-col-label">${esc(colLabels.modules)}</text>
    <text x="${padX + colW + colGap}" y="22" class="pg-svg-col-label">${esc(colLabels.controllers)}</text>
    <text x="${padX + (colW + colGap) * 2}" y="22" class="pg-svg-col-label">${esc(colLabels.providers)}</text>
  `;

  const edgesSvg = layout.edges
    .map((e) => {
      const a = nodeMap.get(e.from);
      const b = nodeMap.get(e.to);
      if (!a || !b) return "";

      let pathD: string;
      if (Math.abs(a.x - b.x) < 10) {
        // Same-column curved arc on the right edge (e.g. Provider -> Provider or Module -> Module)
        const xRight = a.x + a.w;
        const y1 = a.y + a.h / 2;
        const y2 = b.y + b.h / 2;
        const bulge = 36 + Math.min(34, Math.abs(y2 - y1) * 0.16);
        pathD = `M ${xRight} ${y1} C ${xRight + bulge} ${y1}, ${xRight + bulge} ${y2}, ${xRight} ${y2}`;
      } else {
        const goRight = b.x > a.x;
        const x1 = goRight ? a.x + a.w : a.x;
        const y1 = a.y + a.h / 2;
        const x2 = goRight ? b.x : b.x + b.w;
        const y2 = b.y + b.h / 2;
        const midX = (x1 + x2) / 2;
        pathD = `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`;
      }

      const cls = e.isError
        ? "pg-svg-edge is-error"
        : e.type === "provider-dependency"
          ? "pg-svg-edge is-inject"
          : e.type === "import" || e.type === "re-export"
            ? "pg-svg-edge is-import"
            : "pg-svg-edge is-owns";
      const marker = e.isError
        ? "url(#pg-arrow-err)"
        : e.type === "provider-dependency"
          ? "url(#pg-arrow-inject)"
          : "url(#pg-arrow-muted)";

      return `<path d="${pathD}" class="${cls}" marker-end="${marker}" />`;
    })
    .join("");

  const nodesSvg = layout.nodes
    .map((n) => {
      const isSel = n.id === selectedId;
      const scopeTag =
        n.scope && n.scope !== "SINGLETON"
          ? `<span class="pg-svg-scope">${esc(n.scope)}</span>`
          : "";
      const subParts: string[] = [];
      if (n.kind === "module") {
        subParts.push(n.isGlobal ? "@Global Module" : "@Module");
      } else if (n.kind === "controller") {
        subParts.push(
          n.routeCount !== undefined
            ? `${n.routeCount} route${n.routeCount === 1 ? "" : "s"}`
            : "@Controller",
        );
      } else {
        subParts.push(n.scope ?? "SINGLETON");
        if (n.isExported) subParts.push("exported");
      }
      if (n.initTimeMs !== undefined && n.initTimeMs > 0) {
        subParts.push(`${n.initTimeMs.toFixed(2)}ms`);
      }

      const cls = [
        "pg-svg-node",
        `kind-${n.kind}`,
        n.scope === "REQUEST" ? "scope-request" : "",
        n.isError ? "is-error" : "",
        isSel ? "is-selected" : "",
      ]
        .filter(Boolean)
        .join(" ");

      void scopeTag;
      return `<g class="${cls}" data-graph-node="${esc(n.id)}" tabindex="0" role="button" aria-label="${esc(n.label)}">
        <rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="10" />
        <text x="${n.x + 12}" y="${n.y + 23}" class="pg-svg-node-title">${esc(trunc(n.label, 22))}</text>
        <text x="${n.x + 12}" y="${n.y + 42}" class="pg-svg-node-sub">${esc(trunc(subParts.join(" • "), 28))}</text>
      </g>`;
    })
    .join("");

  return `<svg class="pg-di-svg" viewBox="0 0 ${layout.width} ${layout.height}" width="100%" height="${layout.height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <marker id="pg-arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="currentColor" opacity="0.45" />
      </marker>
      <marker id="pg-arrow-inject" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#3b82f6" />
      </marker>
      <marker id="pg-arrow-err" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#ef4444" />
      </marker>
    </defs>
    ${colHeaders}
    <g class="pg-svg-edges">${edgesSvg}</g>
    <g class="pg-svg-nodes">${nodesSvg}</g>
  </svg>`;
}
