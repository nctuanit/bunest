import { escapeHtml } from "../html.util";
import { withLangBase, type DocsLang } from "../i18n";
import { normalizeBasePath, withBasePath } from "../navigation";
import {
  BUNEST_VERSION,
  DOCS_REPO_URL,
  DOCS_SITE_ORIGIN,
  renderBrandLogoSvg,
} from "../template";

export function renderPlaygroundHtml(
  basePath = "",
  lang: DocsLang = "en",
): string {
  const base = normalizeBasePath(basePath);
  const langBase = withLangBase(base, lang);
  const assetUrl = (p: string) => withBasePath(p, base);
  const docsHomeHref = withBasePath("/", langBase);
  const enHref = withBasePath("/playground", base);
  const viHref = withBasePath("/vi/playground", base);
  const canonicalUrl = `${DOCS_SITE_ORIGIN}${lang === "vi" ? viHref : enHref}`;

  const isVi = lang === "vi";
  const title = isVi
    ? "Playground Tương Tác | Bunest — Viết code & X-Ray Pipeline trực tiếp"
    : "Interactive X-Ray Playground | Bunest — Write & Inspect Live Bunest Code";
  const description = isVi
    ? "Viết code TypeScript Bunest trực tiếp trong Monaco Editor One Dark Pro: xem Browser Demo trực tiếp, soi Pipeline 11 bước (ADR-008), Đồ thị DI & Fail-Fast Lab (ADR-012), Hybrid Router và OpenAPI 3.1."
    : "Write live TypeScript Bunest apps in Monaco Editor (One Dark Pro): interact with the embedded Browser Demo, inspect the 11-stage HTTP pipeline (ADR-008), live DI graph & fail-fast lab (ADR-012), Hybrid Router lanes, and OpenAPI 3.1.";

  const backDocs = isVi ? "Tài liệu" : "Docs";
  const formatLabel = isVi ? "Định dạng code" : "Format code";
  const runLabel = isVi ? "Chạy" : "Run";
  const resetLabel = isVi ? "Khôi phục mặc định" : "Reset preset";
  const shareLabel = isVi ? "Chia sẻ" : "Share";
  const sendLabel = isVi ? "Gửi" : "Send";
  const headersBodyBtn = "Headers / Body";

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}" />
  <link rel="canonical" href="${escapeHtml(canonicalUrl)}" />
  <link rel="alternate" hreflang="en" href="${escapeHtml(`${DOCS_SITE_ORIGIN}${enHref}`)}" />
  <link rel="alternate" hreflang="vi" href="${escapeHtml(`${DOCS_SITE_ORIGIN}${viHref}`)}" />
  <link rel="alternate" hreflang="x-default" href="${escapeHtml(`${DOCS_SITE_ORIGIN}${enHref}`)}" />
  <script>
    (function() {
      try {
        var saved = localStorage.getItem('bunest-docs-theme');
        var theme = saved || 'dark';
        document.documentElement.setAttribute('data-theme', theme);
      } catch (e) {
        document.documentElement.setAttribute('data-theme', 'dark');
      }
    })();
  </script>
  <link rel="stylesheet" href="${assetUrl("/assets/styles.css")}" />
  <link rel="stylesheet" href="${assetUrl("/assets/playground.css")}" />
</head>
<body class="pg-body" data-base-path="${escapeHtml(base)}" data-lang="${lang}">
  <div id="bn-playground-root" class="pg-shell">
    <!-- Calm, Airy 46px Studio Topbar -->
    <header class="pg-topbar">
      <div class="pg-topbar-left">
        <a class="pg-brand" href="${escapeHtml(docsHomeHref)}" title="Bunest v${escapeHtml(BUNEST_VERSION)} — ${escapeHtml(backDocs)}">
          ${renderBrandLogoSvg()}
          <span class="pg-brand-name">Bunest</span>
        </a>
        <span class="pg-brand-slash" aria-hidden="true">/</span>
        <div class="pg-preset-picker">
          <svg class="pg-preset-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/></svg>
          <select id="pg-preset-select" class="pg-preset-select" aria-label="${isVi ? "Chọn dự án mẫu" : "Select interactive preset"}"></select>
          <svg class="pg-preset-caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
        </div>
        <span id="pg-preset-desc" class="pg-preset-desc"></span>
      </div>

      <div class="pg-topbar-right">
        <span id="pg-status-pill" class="pg-status-pill is-booting"><span class="pg-status-dot"></span><span>${isVi ? "Đang khởi tạo…" : "Booting…"}</span></span>

        <div class="pg-action-cluster">
          <button type="button" id="pg-live-toggle" class="pg-btn pg-live-toggle is-on" aria-pressed="true" title="${isVi ? "Tự động biên dịch & tải lại khi gõ" : "Auto-compile & hot-reload while typing"}">
            <span class="pg-live-dot"></span>
            <span>Live</span>
          </button>
          <button type="button" id="pg-run-btn" class="pg-btn pg-btn-primary" title="${escapeHtml(runLabel)} (Ctrl+S / Ctrl+Enter)">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
            <span>${escapeHtml(runLabel)}</span>
          </button>
          <button type="button" id="pg-share-btn" class="pg-btn pg-btn-subtle" title="${isVi ? "Sao chép link chia sẻ" : "Copy shareable URL"}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
            <span class="pg-share-text">${escapeHtml(shareLabel)}</span>
          </button>
        </div>

        <span class="pg-topbar-sep" aria-hidden="true"></span>

        <div class="pg-meta-cluster">
          <div class="pg-lang-pill" role="group" aria-label="${isVi ? "Ngôn ngữ" : "Language"}">
            <a id="pg-lang-en" class="pg-lang-opt${lang === "en" ? " is-active" : ""}" href="${escapeHtml(enHref)}" hreflang="en">EN</a>
            <a id="pg-lang-vi" class="pg-lang-opt${lang === "vi" ? " is-active" : ""}" href="${escapeHtml(viHref)}" hreflang="vi">VI</a>
          </div>
          <a class="pg-icon-action" href="${escapeHtml(docsHomeHref)}" aria-label="${escapeHtml(backDocs)}" title="${escapeHtml(backDocs)}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>
          </a>
          <a class="pg-icon-action" href="${escapeHtml(DOCS_REPO_URL)}" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"/></svg>
          </a>
          <button type="button" class="pg-icon-action bn-theme-toggle" data-theme-toggle aria-label="${isVi ? "Chuyển One Dark / One Light" : "Toggle One Dark / One Light"}" title="One Dark / One Light">
            <svg class="bn-icon-sun" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
            <svg class="bn-icon-moon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
          </button>
        </div>
      </div>
    </header>

    <!-- Mobile Pane Switcher (visible only < 900px) -->
    <div class="pg-mobile-switch" role="tablist" aria-label="Workspace view">
      <button type="button" id="pg-mob-code" class="pg-mob-btn is-active" role="tab" aria-selected="true">${isVi ? "Code Editor" : "Code Editor"}</button>
      <button type="button" id="pg-mob-preview" class="pg-mob-btn" role="tab" aria-selected="false">${isVi ? "Preview & X-Ray" : "Preview & X-Ray"}</button>
    </div>

    <!-- Main Floating-Card IDE Workspace -->
    <div class="pg-workspace" id="pg-split">
      <!-- Left Floating Studio Card: VS Code One Dark Pro Workbench -->
      <section class="pg-card pg-pane-left" aria-label="Monaco TypeScript Code Editor">
        <div class="pg-ide-body">
          <!-- Slim 38px VS Code Activity Bar -->
          <nav class="pg-activity-bar" aria-label="Editor Activity">
            <div class="pg-activity-top">
              <button type="button" id="pg-explorer-toggle" class="pg-act-btn" aria-pressed="false" title="${isVi ? "Bật/tắt Cây thư mục (Explorer)" : "Toggle File Explorer"}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>
              </button>
              <button type="button" id="pg-ext-toggle" class="pg-act-btn" aria-expanded="false" aria-controls="pg-ext-drawer" title="${isVi ? "Extensions & 14 gói @bunest/*" : "Extensions & 14 @bunest/* packages"}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19.439 7.85c-.049.322.059.648.289.878l1.568 1.568c.47.47.706 1.087.706 1.704s-.235 1.233-.706 1.704l-1.611 1.611a.98.98 0 0 1-.837.276c-.47-.07-.802-.48-.968-.925a2.501 2.501 0 1 0-3.214 3.214c.446.166.855.497.925.968a.979.979 0 0 1-.276.837l-1.61 1.61a2.404 2.404 0 0 1-1.705.707 2.402 2.402 0 0 1-1.704-.706l-1.568-1.568a1.026 1.026 0 0 0-.877-.29c-.493.074-.84.504-1.02.968a2.5 2.5 0 1 1-3.237-3.237c.464-.18.894-.527.967-1.02a1.026 1.026 0 0 0-.289-.877l-1.568-1.568A2.402 2.402 0 0 1 1.998 12c0-.617.236-1.234.706-1.704L4.23 8.77c.24-.24.581-.353.917-.303.515.077.877.528 1.073 1.01a2.5 2.5 0 1 0 3.259-3.259c-.482-.196-.933-.558-1.01-1.073-.05-.336.062-.676.303-.917l1.525-1.525A2.402 2.402 0 0 1 12 1.998c.617 0 1.234.236 1.704.706l1.568 1.568c.23.23.556.338.877.29.493-.074.84-.504 1.02-.968a2.5 2.5 0 1 1 3.237 3.237c-.464.18-.894.527-.967 1.02Z"/></svg>
              </button>
            </div>
            <div class="pg-activity-bottom">
              <button type="button" id="pg-format-btn" class="pg-act-btn" title="${escapeHtml(formatLabel)} (Alt+Shift+F)">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="21" y1="6" x2="3" y2="6"/><line x1="15" y1="12" x2="3" y2="12"/><line x1="17" y1="18" x2="3" y2="18"/></svg>
              </button>
              <button type="button" id="pg-reset-btn" class="pg-act-btn" title="${escapeHtml(resetLabel)}" aria-label="${escapeHtml(resetLabel)}">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
              </button>
            </div>
          </nav>

          <!-- Collapsible VS Code File Explorer Sidebar -->
          <aside id="pg-explorer" class="pg-explorer is-collapsed" aria-label="Workspace Files">
            <div class="pg-explorer-head">
              <span>EXPLORER</span>
              <button type="button" id="pg-explorer-add" class="pg-explorer-add" title="${isVi ? "Tạo file mới" : "New file"}">+</button>
            </div>
            <div class="pg-explorer-folder">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg>
              <span>bunest-app</span>
            </div>
            <div id="pg-file-tree" class="pg-file-tree" role="tree"></div>
          </aside>

          <!-- Monaco Editor Main Column -->
          <div class="pg-editor-col">
            <div class="pg-pane-header pg-editor-header">
              <div id="pg-file-tabs" class="pg-file-tabs" role="tablist"></div>
            </div>
            <div id="pg-quick-patches" class="pg-quick-patches" hidden></div>
            <div id="pg-editor-host" class="pg-editor-host"></div>
            <div id="pg-error-drawer" class="pg-error-drawer" hidden></div>
          </div>
        </div>

        <!-- Crisp 24px VS Code Status Bar -->
        <footer class="pg-editor-footer">
          <div class="pg-footer-left">
            <span class="pg-footer-brand">Bunest v${escapeHtml(BUNEST_VERSION)}</span>
            <span class="pg-footer-badge" id="pg-bc-badge">LIVE APP</span>
            <span class="pg-footer-item" id="pg-cursor-pos">Ln 1, Col 1</span>
          </div>
          <div class="pg-footer-right">
            <span class="pg-footer-item pg-footer-meta" id="pg-compile-meta">TS 5.9 + TSX</span>
            <span class="pg-footer-item pg-footer-hint">Spaces: 2</span>
            <span class="pg-footer-item pg-footer-hint">UTF-8</span>
          </div>
        </footer>
      </section>

      <div class="pg-divider" id="pg-divider" role="separator" aria-orientation="vertical" title="${isVi ? "Kéo để đổi kích thước • Nhấp đúp để đặt lại 50/50" : "Drag to resize • Double-click to reset 50/50"}">
        <span class="pg-divider-grip" aria-hidden="true"></span>
      </div>

      <!-- Right Floating Studio Card: Live Browser & X-Ray Inspector -->
      <section class="pg-card pg-pane-right" aria-label="Live Browser Preview and Bunest X-Ray Inspector">
        <div class="pg-pane-header pg-tabs-header">
          <div class="pg-tabs-list" role="tablist">
            <button type="button" class="pg-tab-btn is-active" data-pg-tab="preview" role="tab" aria-selected="true">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="18" rx="2"/><line x1="2" y1="9" x2="22" y2="9"/></svg>
              <span>Browser</span>
            </button>
            <button type="button" class="pg-tab-btn" data-pg-tab="pipeline" role="tab" aria-selected="false">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>
              <span>Pipeline</span>
            </button>
            <button type="button" class="pg-tab-btn" data-pg-tab="graph" role="tab" aria-selected="false">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
              <span>DI Graph</span>
            </button>
            <button type="button" class="pg-tab-btn" data-pg-tab="routes" role="tab" aria-selected="false">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z"/></svg>
              <span>Routes</span>
              <span class="pg-tab-count" data-pg-tab-count="routes">0</span>
            </button>
            <button type="button" class="pg-tab-btn" data-pg-tab="openapi" role="tab" aria-selected="false">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
              <span>OpenAPI</span>
              <span class="pg-tab-count" data-pg-tab-count="openapi">0</span>
            </button>
            <button type="button" class="pg-tab-btn" data-pg-tab="console" role="tab" aria-selected="false">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>
              <span>Console</span>
              <span class="pg-tab-count" data-pg-tab-count="console">0</span>
            </button>
          </div>
          <button type="button" id="pg-expand-preview" class="pg-pane-expand" aria-pressed="false" title="${isVi ? "Phóng to / Thu gọn khung xem trước" : "Maximize / Restore right pane"}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
          </button>
        </div>

        <div class="pg-tab-panels">
          <!-- Tab 0: Full-Height Embedded Live Browser Demo -->
          <div id="pg-panel-preview" class="pg-panel pg-panel-preview" role="tabpanel">
            <div class="pg-browser-chrome">
              <div class="pg-browser-nav">
                <button type="button" id="pg-browser-back" class="pg-browser-nav-btn" disabled title="${isVi ? "Quay lại" : "Back"}" aria-label="Back">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                </button>
                <button type="button" id="pg-browser-fwd" class="pg-browser-nav-btn" disabled title="${isVi ? "Tiến tới" : "Forward"}" aria-label="Forward">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                </button>
                <button type="button" id="pg-browser-reload" class="pg-browser-nav-btn" title="${isVi ? "Tải lại preview" : "Reload live preview"}" aria-label="Reload">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
                </button>
              </div>
              <form id="pg-browser-url-form" class="pg-browser-url-bar">
                <svg class="pg-browser-lock" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                <span class="pg-browser-origin">bunest.local</span>
                <input type="text" id="pg-browser-url" class="pg-browser-url-input" value="/" spellcheck="false" aria-label="Browser preview URL path" />
              </form>
              <div class="pg-viewport-switch" role="group" aria-label="Preview viewport">
                <button type="button" id="pg-vp-desktop" class="pg-vp-btn is-active" title="Desktop viewport" aria-pressed="true">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
                </button>
                <button type="button" id="pg-vp-mobile" class="pg-vp-btn" title="Mobile viewport (390px)" aria-pressed="false">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
                </button>
              </div>
              <button type="button" id="pg-browser-xray-pill" class="pg-browser-xray-pill" hidden title="${isVi ? "Mở Pipeline X-Ray cho request vừa chạy" : "Inspect last request in 11-Stage Pipeline X-Ray"}"></button>
            </div>
            <div id="pg-preview-stage" class="pg-preview-stage">
              <iframe id="pg-preview-iframe" class="pg-preview-iframe" sandbox="allow-scripts allow-forms" title="Bunest Live Browser Demo"></iframe>
            </div>
          </div>

          <!-- Tab 1: HTTP Request Runner + 11-Stage Pipeline X-Ray -->
          <div id="pg-panel-pipeline" class="pg-panel pg-panel-scroll" role="tabpanel" hidden>
            <div class="pg-runner-card">
              <div id="pg-scenarios" class="pg-scenarios"></div>
              <div class="pg-http-bar">
                <select id="pg-http-method" class="pg-select pg-method-select" aria-label="HTTP Method">
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                  <option value="PUT">PUT</option>
                  <option value="PATCH">PATCH</option>
                  <option value="DELETE">DELETE</option>
                  <option value="OPTIONS">OPTIONS</option>
                </select>
                <input type="text" id="pg-http-path" class="pg-path-input" value="/" spellcheck="false" aria-label="Request path" />
                <button type="button" id="pg-toggle-extras" class="pg-btn pg-btn-subtle pg-btn-sm" aria-expanded="false">${escapeHtml(headersBodyBtn)}</button>
                <button type="button" id="pg-http-send" class="pg-btn pg-btn-primary pg-btn-sm">${escapeHtml(sendLabel)}</button>
              </div>
              <div id="pg-http-extras" class="pg-http-extras" hidden>
                <div class="pg-extra-col">
                  <label for="pg-http-headers">Headers (Key: Value)</label>
                  <textarea id="pg-http-headers" class="pg-extra-textarea" spellcheck="false" placeholder="x-api-key: bunest-demo"></textarea>
                </div>
                <div class="pg-extra-col">
                  <label for="pg-http-body">Request Body (JSON)</label>
                  <textarea id="pg-http-body" class="pg-extra-textarea" spellcheck="false" placeholder='{ "title": "Hello Bunest" }'></textarea>
                </div>
              </div>
            </div>
            <div id="pg-pipeline-content" class="pg-pipeline-content"></div>
          </div>

          <div id="pg-panel-graph" class="pg-panel pg-panel-scroll" role="tabpanel" hidden></div>
          <div id="pg-panel-routes" class="pg-panel pg-panel-scroll" role="tabpanel" hidden></div>
          <div id="pg-panel-openapi" class="pg-panel pg-panel-scroll" role="tabpanel" hidden></div>
          <div id="pg-panel-console" class="pg-panel pg-panel-scroll" role="tabpanel" hidden></div>
        </div>
      </section>
    </div>

    <!-- Slide-over Extensions, File Templates & @bunest/* Packages Drawer -->
    <aside id="pg-ext-drawer" class="pg-ext-drawer" hidden aria-label="Playground Extensions and Packages">
      <div class="pg-ext-head">
        <div>
          <strong>${isVi ? "Extensions & Gói Mở Rộng" : "Extensions & Runtime Packages"}</strong>
          <span>${isVi ? "TS 5.9 / TSX, Bunest IDE & 14 gói @bunest/*" : "TS 5.9 / TSX, Bunest IDE & 14 @bunest/* packages"}</span>
        </div>
        <button type="button" id="pg-ext-close" class="pg-icon-action" aria-label="Close Extensions">&times;</button>
      </div>
      <div id="pg-ext-body" class="pg-ext-body"></div>
    </aside>

    <!-- Subtle Action Toast -->
    <div id="pg-toast" class="pg-toast" role="status" aria-live="polite" hidden></div>
  </div>

  <script type="module" src="${assetUrl("/assets/playground.js")}"></script>
</body>
</html>`;
}
