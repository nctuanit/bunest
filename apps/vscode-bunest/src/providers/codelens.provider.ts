import * as vscode from "vscode";
import { extractRouteDecoratorMeta } from "../webview/route-schema-extractor";
import {
  sourceLocationToVscodeRange,
  type BunestWorkspaceIndex,
} from "../workspace/workspace-index";
import {
  findQueryDecoratorsInSource,
  isSqlStatement,
} from "./sql-intellisense.provider";

/**
 * Provides inline CodeLens actions across Bunest TypeScript files:
 * - HTTP Routes: `▶ Send Request` | `📋 Copy URL` | `🔍 Explain`
 * - Custom `@Query(...)` property fields & methods: `▶ Run Query`
 * - Derived Repository methods: `▶ Run SQL` | `SQL: ...`
 * - Events / RPC handlers: `N event refs`
 * - `*.spec.ts` / `*.test.ts`: `▶ Run bun test`
 */
export class BunestCodeLensProvider implements vscode.CodeLensProvider {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.onDidChangeEmitter.event;

  constructor(private readonly index: BunestWorkspaceIndex) {
    index.onDidUpdate(() => this.onDidChangeEmitter.fire());
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const enabled =
      vscode.workspace
        .getConfiguration("bunest")
        .get<boolean>("codelens.enabled") ?? true;
    if (!enabled) return [];

    const filePath = document.uri.fsPath;
    const lenses: vscode.CodeLens[] = [];

    // 1. Test files (`*.spec.ts` / `*.test.ts`) -> `▶ Run bun test`
    if (/\.(?:spec|test)\.tsx?$/i.test(filePath)) {
      lenses.push(
        new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), {
          title: "▶ Run bun test",
          command: "bunest.runBunTest",
          arguments: [filePath],
        }),
      );
      return lenses;
    }

    const ctx = this.index.getContextForFile(filePath);
    const snap = ctx?.snapshot;
    const coveredQueryLines = new Set<number>();
    const sourceText = document.getText();

    if (ctx && snap) {
      // 2. HTTP Route handlers
      for (const route of snap.scan.routes) {
        if (route.location?.filePath !== filePath) continue;
        const range = sourceLocationToVscodeRange(route.location);
        const meta = extractRouteDecoratorMeta(sourceText, route);
        const tooltipParts = [
          meta.summary,
          meta.statusCode !== undefined ? `HTTP ${meta.statusCode}` : undefined,
          meta.tags.length > 0 ? `tags: ${meta.tags.join(", ")}` : undefined,
        ].filter(Boolean);
        lenses.push(
          new vscode.CodeLens(range, {
            title: `▶ Send ${route.method} ${route.path}`,
            command: "bunest.sendRequest",
            arguments: [route],
            ...(tooltipParts.length > 0
              ? { tooltip: tooltipParts.join(" · ") }
              : {}),
          }),
          new vscode.CodeLens(range, {
            title: "📋 Copy URL",
            command: "bunest.copyRouteUrl",
            arguments: [route],
          }),
          new vscode.CodeLens(range, {
            title: "🔍 Explain",
            command: "bunest.explainRoute",
            arguments: [route],
            tooltip:
              "Inspect route pipeline, DI dependency trace, and deterministic quick fixes",
          }),
        );
      }

      // 3. Declarative Repository Queries (Derived & Explicit @Query property fields / methods)
      for (const repo of snap.repositories) {
        if (repo.sourceFile !== filePath) continue;
        for (const m of repo.methods) {
          if (m.customQuery && m.customQuery.sql.trim().length > 0) {
            const decRange = sourceLocationToVscodeRange(
              m.customQuery.decoratorLocation,
            );
            coveredQueryLines.add(decRange.start.line);
            const modeSuffix = m.customQuery.mode
              ? `, mode: "${m.customQuery.mode}"`
              : "";
            lenses.push(
              new vscode.CodeLens(decRange, {
                title: "▶ Run Query",
                command: "bunest.executeRawQuery",
                arguments: [
                  {
                    sql: m.customQuery.sql,
                    title: `${repo.className}.${m.name}()`,
                    cwd: ctx.cwd,
                    repo,
                    method: m,
                  },
                ],
                tooltip: `Execute @Query SQL directly against your database (${repo.dialect}${modeSuffix})`,
              }),
            );
            continue;
          }
          if (!m.derived) continue;
          const range = sourceLocationToVscodeRange(m.location);
          const compactSql =
            m.derived.sqlPreview.length > 72
              ? `${m.derived.sqlPreview.slice(0, 69)}...`
              : m.derived.sqlPreview;
          lenses.push(
            new vscode.CodeLens(range, {
              title: "▶ Run SQL",
              command: "bunest.executeRawQuery",
              arguments: [
                {
                  sql: m.derived.sqlPreview,
                  title: `${repo.className}.${m.name}()`,
                  cwd: ctx.cwd,
                  repo,
                  method: m,
                },
              ],
              tooltip: "Execute compiled SQL directly against your database",
            }),
            new vscode.CodeLens(range, {
              title: `SQL: ${compactSql}`,
              command: "bunest.previewRepositorySql",
              arguments: [repo, m],
            }),
          );
        }
      }

      // 4. Events & RPC reference counts
      for (const ev of snap.scan.events) {
        if (ev.location?.filePath !== filePath) continue;
        const count = snap.scan.callSites.filter(
          (c) => c.kind === "event" && c.key === ev.eventName,
        ).length;
        lenses.push(
          new vscode.CodeLens(sourceLocationToVscodeRange(ev.location), {
            title: `${count} event ref${count === 1 ? "" : "s"} (${ev.eventName})`,
            command: "bunest.revealLocation",
            arguments: [ev.location],
          }),
        );
      }
    }

    // 5. Fallback for @Query(...) property fields / methods in unsaved or unindexed files
    if (sourceText.includes("@Query")) {
      for (const entry of findQueryDecoratorsInSource(sourceText)) {
        if (entry.kind !== "decorator") continue;
        if (!entry.sql.trim() || !isSqlStatement(entry.sql)) continue;
        if (!entry.member) continue;
        const startPos = document.positionAt(entry.decoratorStartOffset);
        if (coveredQueryLines.has(startPos.line)) continue;
        coveredQueryLines.add(startPos.line);

        const endPos = document.positionAt(entry.decoratorEndOffset);
        const paramTypes: Record<string, string> = {};
        for (const f of entry.member.objectParamFields) {
          paramTypes[f.name] = f.tsType;
        }
        const positionalParams = entry.member.params.map((p) => ({
          name: p.name,
          tsType: p.tsType,
        }));
        const title = entry.className
          ? `${entry.className}.${entry.member.methodName}()`
          : `${entry.member.methodName}()`;
        const modeSuffix = entry.mode ? ` (mode: "${entry.mode}")` : "";

        lenses.push(
          new vscode.CodeLens(new vscode.Range(startPos, endPos), {
            title: "▶ Run Query",
            command: "bunest.executeRawQuery",
            arguments: [
              {
                sql: entry.sql,
                title,
                cwd: ctx?.cwd,
                ...(Object.keys(paramTypes).length > 0 ? { paramTypes } : {}),
                ...(positionalParams.length > 0 ? { positionalParams } : {}),
              },
            ],
            tooltip: `Execute @Query SQL directly against your database${modeSuffix}`,
          }),
        );
      }
    }

    return lenses;
  }
}
