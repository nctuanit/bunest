import * as vscode from "vscode";
import {
  resolveClassMacroMembers,
  type AnalyzedQueryMethod,
  type SourceLocation,
} from "@bunest/cli";
import {
  compileSqlForDialect,
  extractSqlPlaceholders,
  isWriteSqlStatement,
  type SqlDialect,
} from "../sql/raw-query-runner";
import {
  extractRouteDecoratorMeta,
} from "../webview/route-schema-extractor";
import type { BunestWorkspaceIndex } from "../workspace/workspace-index";
import {
  findQueryDecoratorsInSource,
  isSqlStatement,
  parseObjectTypeProperties,
} from "./sql-intellisense.provider";

function isPosNearLocation(
  line1: number,
  col1: number,
  loc: SourceLocation,
): boolean {
  if (line1 < loc.line || line1 > loc.endLine) return false;
  if (line1 === loc.line && col1 < loc.column) return false;
  if (line1 === loc.endLine && col1 > loc.endColumn) return false;
  return true;
}

function inferDisplayQueryMode(
  sql: string,
  methodName: string,
  opts: {
    readonly mode?: string;
    readonly single?: boolean;
    readonly isWriteSql?: boolean;
    readonly hasReturning?: boolean;
  },
): string {
  if (opts.mode && opts.mode !== "auto") {
    return opts.mode;
  }
  if (opts.single) {
    return "auto (inferred: one)";
  }
  const hasReturning =
    opts.hasReturning ?? /\b(?:RETURNING|OUTPUT|THEN\s+RETURN)\b/i.test(sql);
  const isWrite = opts.isWriteSql ?? isWriteSqlStatement(sql);
  if (isWrite && !hasReturning) {
    return "auto (inferred: execute)";
  }
  if (/^count/i.test(methodName)) {
    return "auto (inferred: count)";
  }
  if (/^exists/i.test(methodName)) {
    return "auto (inferred: exists)";
  }
  if (/^(?:findOne|findFirst|getOne|fetchOne|selectOne)/i.test(methodName)) {
    return "auto (inferred: one)";
  }
  return "auto (inferred: many)";
}

function resolveNamedParamTypeMap(
  method: AnalyzedQueryMethod,
): Map<string, string> {
  const map = new Map<string, string>();
  if (method.customQuery?.namedParams) {
    for (const np of method.customQuery.namedParams) {
      map.set(np.name, np.tsType);
    }
  }
  if (map.size === 0 && method.params.length === 1) {
    const first = method.params[0]!;
    for (const field of parseObjectTypeProperties(first.tsType)) {
      map.set(field.name, field.tsType);
    }
  }
  for (const p of method.params) {
    if (p.sqlParamName && !map.has(p.sqlParamName)) {
      map.set(p.sqlParamName, p.tsType);
    }
    const clean = p.name.replace(/^_+/, "") || p.name;
    if (!map.has(clean) && !p.tsType.trim().startsWith("{")) {
      map.set(clean, p.tsType);
    }
  }
  return map;
}

function buildCustomQueryHoverMarkdown(opts: {
  readonly className: string;
  readonly memberName: string;
  readonly sql: string;
  readonly dialect: SqlDialect;
  readonly mode?: string;
  readonly single?: boolean;
  readonly mapRows?: boolean;
  readonly isWriteSql: boolean;
  readonly isModifying: boolean;
  readonly hasReturning?: boolean;
  readonly declarationKind?: "method" | "property";
  readonly namedPlaceholders: readonly string[];
  readonly positionalCount: number;
  readonly namedParamTypes: ReadonlyMap<string, string>;
  readonly positionalParams: readonly { readonly name: string; readonly tsType: string }[];
  readonly cwd?: string;
}): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  md.isTrusted = true;
  md.appendMarkdown(
    `### Bunest \`@Query\` — \`${opts.className}.${opts.memberName}\`\n\n`,
  );
  md.appendMarkdown(`\`\`\`sql\n${opts.sql}\n\`\`\`\n`);

  const compiledMain = compileSqlForDialect(opts.sql, opts.dialect).compiledSql;
  if (compiledMain.trim() !== opts.sql.trim()) {
    md.appendMarkdown(
      `**Compiled SQL (${opts.dialect}):** \`${compiledMain}\`\n\n`,
    );
  }
  if (opts.dialect !== "postgres") {
    const compiledPg = compileSqlForDialect(opts.sql, "postgres").compiledSql;
    if (compiledPg.trim() !== compiledMain.trim()) {
      md.appendMarkdown(`**Postgres dialect:** \`${compiledPg}\`\n\n`);
    }
  }

  const modeDisplay = inferDisplayQueryMode(opts.sql, opts.memberName, {
    mode: opts.mode,
    single: opts.single,
    isWriteSql: opts.isWriteSql,
    hasReturning: opts.hasReturning,
  });
  md.appendMarkdown(`- **Mode:** \`${modeDisplay}\`\n`);
  if (opts.mapRows === false) {
    md.appendMarkdown(`- **Row mapping:** \`mapRows: false\` (raw rows)\n`);
  }

  if (opts.isWriteSql) {
    const needsHint =
      opts.declarationKind === "method" &&
      !opts.isModifying &&
      !opts.mode &&
      !opts.hasReturning;
    md.appendMarkdown(
      `- **Write query:** Yes${needsHint ? " (`@Modifying` or `{ mode: \"execute\" }` recommended)" : ""}\n`,
    );
  } else {
    md.appendMarkdown(`- **Write query:** No\n`);
  }

  if (opts.namedPlaceholders.length > 0) {
    const formatted = opts.namedPlaceholders.map((p) => {
      const t = opts.namedParamTypes.get(p);
      return t ? `\`:${p}\` (\`${t}\`)` : `\`:${p}\``;
    });
    md.appendMarkdown(`- **Parameters (named):** ${formatted.join(", ")}\n`);
  } else if (opts.positionalCount > 0) {
    const formatted: string[] = [];
    for (let i = 0; i < opts.positionalCount; i++) {
      const p = opts.positionalParams[i];
      formatted.push(
        p ? `\`$${i + 1}\` → \`${p.name}: ${p.tsType}\`` : `\`$${i + 1}\``,
      );
    }
    md.appendMarkdown(
      `- **Parameters (positional):** ${formatted.join(", ")}\n`,
    );
  } else {
    md.appendMarkdown(`- **Parameters:** none\n`);
  }

  if (opts.sql.trim().length > 0) {
    const paramTypesObj: Record<string, string> = {};
    for (const [k, v] of opts.namedParamTypes) {
      paramTypesObj[k] = v;
    }
    const cmdArgs = encodeURIComponent(
      JSON.stringify([
        {
          sql: opts.sql,
          title: `${opts.className}.${opts.memberName}()`,
          cwd: opts.cwd,
          ...(Object.keys(paramTypesObj).length > 0
            ? { paramTypes: paramTypesObj }
            : {}),
          ...(opts.positionalParams.length > 0
            ? { positionalParams: opts.positionalParams }
            : {}),
        },
      ]),
    );
    md.appendMarkdown(
      `\n[▶ Run Query Directly](command:bunest.executeRawQuery?${cmdArgs})\n`,
    );
  }

  return md;
}

/**
 * Rich Hover Previews for:
 * - Declarative Repository Derived Queries (multi-dialect Compiled SQL: SQLite / Postgres / MySQL)
 * - Custom `@Query()` property fields & methods (compiled SQL, mode, typed params, clickable Run Query action)
 * - Class Macros (`@Data`, `@Value`, `@Builder`, `@SuperBuilder`, `@WithLogger`, `@Delegate`, `@FieldNameConstants` -> Generated Members table)
 * - Config / `.env` keys (with automatic redaction for sensitive keys!)
 * - HTTP Route handlers (full path + params/query/body/response contract)
 * - Events & RPC patterns
 */
export class BunestHoverProvider implements vscode.HoverProvider {
  constructor(private readonly index: BunestWorkspaceIndex) {}

  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position,
  ): vscode.Hover | undefined {
    const ctx = this.index.getContextForFile(document.uri.fsPath);
    const snap = ctx?.snapshot;
    const filePath = document.uri.fsPath;
    const line1 = position.line + 1;
    const col1 = position.character + 1;

    if (ctx && snap) {
      // 1. Declarative Repository Methods & Property-Field `@Query` (Compiled SQL Preview)
      for (const repo of snap.repositories) {
        if (repo.sourceFile !== filePath) continue;
        for (const m of repo.methods) {
          const onCustomDecorator =
            m.customQuery !== undefined &&
            isPosNearLocation(line1, col1, m.customQuery.decoratorLocation);
          const onMemberSpan =
            m.customQuery !== undefined &&
            line1 >= m.customQuery.decoratorLocation.line &&
            line1 <=
              Math.max(
                m.location.endLine,
                document.positionAt(m.methodEnd).line + 1,
              );
          if (
            !onCustomDecorator &&
            !onMemberSpan &&
            !isPosNearLocation(line1, col1, m.location)
          ) {
            continue;
          }

          if (m.derived) {
            const md = new vscode.MarkdownString();
            md.isTrusted = true;
            md.appendMarkdown(
              `### Bunest Declarative Query — \`${repo.className}.${m.name}\`\n\n`,
            );
            md.appendMarkdown(
              `**Compiled SQL (${repo.dialect}):**\n\`\`\`sql\n${m.derived.sqlPreview}\n\`\`\`\n`,
            );
            if (repo.dialect !== "postgres") {
              md.appendMarkdown(
                `**Postgres dialect:** \`${m.derived.sqlByDialect.postgres}\`\n\n`,
              );
            }
            if (m.derived.kind === "findPage") {
              md.appendMarkdown(
                `- **Pagination:** Offset \`Page<T>\` (\`Pageable\`)\n`,
              );
            } else if (m.derived.kind === "findCursor") {
              md.appendMarkdown(
                `- **Pagination:** Keyset \`CursorPage<T>\` (\`CursorPageable\`)\n`,
              );
            }
            if (m.projectedFields && m.projectedFields.length > 0) {
              md.appendMarkdown(
                `- **@Projection:** ${m.projectedFields.map((f) => `\`${f}\``).join(", ")}\n`,
              );
            }
            if (m.derived.activeScopes && m.derived.activeScopes.length > 0) {
              md.appendMarkdown(
                `- **Active scopes:** ${m.derived.activeScopes.map((s) => `\`${s}\``).join(", ")}\n`,
              );
            }
            if (m.ignoreAllScopes) {
              md.appendMarkdown(
                `- **@IgnoreScope:** all repository scopes disabled\n`,
              );
            } else if (m.ignoredScopes && m.ignoredScopes.length > 0) {
              md.appendMarkdown(
                `- **@IgnoreScope:** ${m.ignoredScopes.map((s) => `\`${s}\``).join(", ")}\n`,
              );
            }
            md.appendMarkdown(
              `**Expected Signature:** \`(${m.derived.expectedParams.map((p) => `${p.name}: ${p.tsType}`).join(", ")}): ${m.derived.expectedReturnType}\``,
            );
            return new vscode.Hover(md);
          }

          if (m.customQuery) {
            const namedParamTypes = resolveNamedParamTypeMap(m);
            const md = buildCustomQueryHoverMarkdown({
              className: repo.className,
              memberName: m.name,
              sql: m.customQuery.sql,
              dialect: repo.dialect,
              mode: m.customQuery.mode,
              single: m.customQuery.single,
              mapRows: m.customQuery.mapRows,
              isWriteSql: m.customQuery.isWriteSql,
              isModifying: m.customQuery.isModifying,
              hasReturning: m.customQuery.hasReturning,
              declarationKind: m.declarationKind,
              namedPlaceholders: m.customQuery.namedPlaceholders,
              positionalCount: m.customQuery.positionalCount,
              namedParamTypes,
              positionalParams: m.params.map((p) => ({
                name: p.name,
                tsType: p.tsType,
              })),
              cwd: ctx.cwd,
            });
            return new vscode.Hover(md);
          }
        }
      }

      // 2. Class Macros Hover (IntelliJ Lombok-style Generated Members Preview)
      for (const macro of snap.scan.classMacros) {
        if (macro.sourceFile !== filePath) continue;
        const lineDiff = macro.location.line - line1;
        // Trigger on the class name OR on any decorator lines directly above the class
        const onClassOrDecorators =
          isPosNearLocation(line1, col1, macro.location) ||
          (lineDiff >= 0 &&
            lineDiff <= macro.decorators.length + 2 &&
            document.lineAt(position.line).text.trim().startsWith("@"));
        if (!onClassOrDecorators) continue;

        const members = resolveClassMacroMembers(macro, {
          bunestConfig: ctx.bunestConfig,
        });
        if (members.length === 0) continue;

        const md = new vscode.MarkdownString();
        md.appendMarkdown(
          `### Bunest Class Macros — \`${macro.className}\`\n\n`,
        );
        md.appendMarkdown(
          `**Active decorators:** ${macro.decorators.map((d) => `\`@${d}\``).join(", ")}\n\n`,
        );
        if (macro.expandedPresets && macro.expandedPresets.length > 0) {
          md.appendMarkdown(
            `**Expanded presets:** ${macro.expandedPresets.map((p) => `\`@${p}\``).join(", ")}\n\n`,
          );
        }
        md.appendMarkdown(`| Kind | Signature | Source |\n|---|---|---|\n`);
        for (const mem of members.slice(0, 25)) {
          md.appendMarkdown(
            `| \`${mem.kind}\` | \`${mem.signature.replace(/\|/g, "\\|")}\` | ${mem.sourceDecorator} |\n`,
          );
        }
        if (members.length > 25) {
          md.appendMarkdown(
            `\n_…and ${members.length - 25} more generated members._\n`,
          );
        }
        return new vscode.Hover(md);
      }

      // 3. HTTP Route Handler Hover
      const docText = document.getText();
      for (const route of snap.scan.routes) {
        if (route.location?.filePath !== filePath) continue;
        const meta = extractRouteDecoratorMeta(docText, route);
        const onRouteDecorators =
          meta.decoratorStartLine1 !== undefined &&
          line1 >= meta.decoratorStartLine1 &&
          line1 <= route.location.endLine;
        if (!onRouteDecorators && !isPosNearLocation(line1, col1, route.location)) {
          continue;
        }
        const md = new vscode.MarkdownString();
        md.appendMarkdown(
          `### Bunest HTTP Route — \`${route.method} ${route.path}\`${meta.deprecated ? " *(deprecated)*" : ""}\n\n`,
        );
        if (meta.summary) {
          md.appendMarkdown(`**${meta.summary}**\n\n`);
        }
        if (meta.description) {
          md.appendMarkdown(`${meta.description}\n\n`);
        }
        md.appendMarkdown(
          `- **Controller:** \`${route.controllerName}.${route.handlerName}()\`\n`,
        );
        if (meta.statusCode !== undefined) {
          md.appendMarkdown(`- **Status:** \`${meta.statusCode}\`\n`);
        }
        if (meta.tags.length > 0) {
          md.appendMarkdown(
            `- **Tags:** ${meta.tags.map((t) => `\`${t}\``).join(", ")}\n`,
          );
        }
        if (meta.version) {
          md.appendMarkdown(`- **Version:** \`${meta.version}\`\n`);
        }
        if (meta.isGuarded) {
          md.appendMarkdown(`- **Auth / Guards:** Protected\n`);
        }
        md.appendMarkdown(`- **Params:** \`${route.paramsTypeText}\`\n`);
        md.appendMarkdown(`- **Query:** \`${route.queryTypeText}\`\n`);
        md.appendMarkdown(`- **Body:** \`${route.bodyTypeText}\`\n`);
        md.appendMarkdown(`- **Response:** \`${route.responseTypeText}\`\n`);
        return new vscode.Hover(md);
      }

      // 4. Call-site Hovers (Config / .env with redaction, Events, RPC, Tokens)
      const cs = snap.scan.callSites.find(
        (c) =>
          c.location.filePath === filePath &&
          isPosNearLocation(line1, col1, c.location),
      );
      if (cs) {
        const md = new vscode.MarkdownString();
        if (cs.kind === "config") {
          const envInfo = this.index.readEnvPreview(ctx.cwd, cs.key);
          const ns = snap.scan.configNamespaces.find(
            (n) => n.namespace === cs.key.split(".")[0],
          );
          md.appendMarkdown(`### Bunest Config — \`${cs.key}\`\n\n`);
          if (envInfo) {
            md.appendMarkdown(
              `- **Source:** \`${envInfo.file}\`\n- **Value:** \`${envInfo.value}\`${envInfo.redacted ? " *(redacted by default)*" : ""}\n`,
            );
          }
          if (ns) {
            md.appendMarkdown(`- **Namespace Type:** \`${ns.typeText}\`\n`);
          }
          return new vscode.Hover(md);
        }
        if (cs.kind === "event") {
          const ev = snap.scan.events.find((e) => e.eventName === cs.key);
          const refCount = snap.scan.callSites.filter(
            (x) => x.kind === "event" && x.key === cs.key,
          ).length;
          md.appendMarkdown(`### Bunest Event — \`${cs.key}\`\n\n`);
          md.appendMarkdown(
            `- **Payload:** \`${ev?.payloadTypeText ?? "unknown"}\`\n`,
          );
          md.appendMarkdown(`- **Workspace references:** ${refCount}\n`);
          return new vscode.Hover(md);
        }
        if (cs.kind === "messagePattern" || cs.kind === "eventPattern") {
          const mp = snap.scan.messagePatterns.find(
            (m) => m.patternKey === cs.key,
          );
          const ep = snap.scan.eventPatterns.find(
            (e) => e.patternKey === cs.key,
          );
          md.appendMarkdown(`### Bunest RPC Pattern — \`${cs.key}\`\n\n`);
          if (mp) {
            md.appendMarkdown(
              `- **Request:** \`${mp.requestTypeText}\`\n- **Response:** \`${mp.responseTypeText}\`\n`,
            );
          } else if (ep) {
            md.appendMarkdown(`- **Payload:** \`${ep.payloadTypeText}\`\n`);
          }
          return new vscode.Hover(md);
        }
        if (cs.kind === "token") {
          const tok = snap.scan.tokens.find((t) => t.token === cs.key);
          if (tok) {
            md.appendMarkdown(`### Bunest DI Token — \`${tok.token}\`\n\n`);
            md.appendMarkdown(`- **Resolved Type:** \`${tok.valueTypeText}\`\n`);
            return new vscode.Hover(md);
          }
        }
      }
    }

    // 5. Fallback Hover for `@Query(...)` property fields / methods in unsaved or unindexed files
    const sourceText = document.getText();
    if (sourceText.includes("@Query")) {
      const offset =
        typeof document.offsetAt === "function"
          ? document.offsetAt(position)
          : (() => {
              let off = 0;
              for (let l = 0; l < position.line; l++) {
                off += document.lineAt(l).text.length + 1;
              }
              return off + position.character;
            })();

      for (const entry of findQueryDecoratorsInSource(sourceText)) {
        if (entry.kind !== "decorator") continue;
        if (!entry.sql.trim() || !isSqlStatement(entry.sql)) continue;
        const member = entry.member;
        if (!member) continue;
        if (
          offset < entry.decoratorStartOffset ||
          offset > member.memberEndOffset
        ) {
          continue;
        }
        const ph = extractSqlPlaceholders(entry.sql);
        const namedParamTypes = new Map<string, string>();
        for (const f of member.objectParamFields) {
          namedParamTypes.set(f.name, f.tsType);
        }
        for (const p of member.params) {
          if (p.sqlParamName && !namedParamTypes.has(p.sqlParamName)) {
            namedParamTypes.set(p.sqlParamName, p.tsType);
          }
          const clean = p.name.replace(/^_+/, "") || p.name;
          if (!namedParamTypes.has(clean) && !p.tsType.trim().startsWith("{")) {
            namedParamTypes.set(clean, p.tsType);
          }
        }
        const md = buildCustomQueryHoverMarkdown({
          className: entry.className ?? "Repository",
          memberName: member.methodName,
          sql: entry.sql,
          dialect: "sqlite",
          mode: entry.mode,
          isWriteSql: isWriteSqlStatement(entry.sql),
          isModifying:
            member.hasModifyingDecorator ||
            entry.mode === "execute" ||
            entry.mode === "changes" ||
            entry.mode === "runResult" ||
            entry.mode === "void",
          declarationKind: member.declarationKind,
          namedPlaceholders: ph.named,
          positionalCount: ph.positionalCount,
          namedParamTypes,
          positionalParams: member.params.map((p) => ({
            name: p.name,
            tsType: p.tsType,
          })),
          cwd: ctx?.cwd,
        });
        return new vscode.Hover(md);
      }
    }

    return undefined;
  }
}
