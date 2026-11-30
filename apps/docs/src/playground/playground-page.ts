import { escapeHtml } from "../html.util";
import { withLangBase, type DocsLang } from "../i18n";
import { normalizeBasePath, withBasePath } from "../navigation";
import {
  BUNEST_VERSION,
  DOCS_REPO_URL,
  DOCS_SITE_ORIGIN,
  renderBrandLogoSvg,
} from "../template";
import {
  MATERIAL_UI_ICONS,
  materialFileIconSvg,
  materialFolderIconSvg,
} from "./material-icons";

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
    ? "Viết code TypeScript Bunest trực tiếp trong Monaco Editor One Dark Pro: xem ứng dụng trực tiếp, soi Pipeline 11 bước (ADR-008), Đồ thị DI & Fail-Fast Lab (ADR-012), Hybrid Router và OpenAPI 3.1."
    : "Write live TypeScript Bunest apps in Monaco Editor (One Dark Pro): interact with the embedded live preview, inspect the 11-stage HTTP pipeline (ADR-008), live DI graph & fail-fast lab (ADR-012), Hybrid Router lanes, and OpenAPI 3.1.";

  const backDocs = isVi ? "Quay lại Tài liệu" : "Back to Docs";
  const formatLabel = isVi ? "Định dạng" : "Format";
  const runLabel = isVi ? "Chạy" : "Run";
  const resetLabel = isVi ? "Đặt lại" : "Reset";
  const shareLabel = isVi ? "Chia sẻ" : "Share";
  const sendLabel = isVi ? "Gửi" : "Send";
  const settingsTitle = isVi
    ? "Cài đặt, Tiện ích & 14 gói @bunest/*"
    : "Settings, Extensions & 14 @bunest/* Packages";
  const explorerTitle = isVi ? "Cây thư mục (Explorer)" : "Explorer";
  const extensionsTitle = isVi ? "Tiện ích & Gói @bunest/*" : "Extensions & Packages";
  const headersBodyBtn = "Headers / Body";

  const langSwitchHtml = isVi
    ? `<a id="pg-lang-en" class="pg-lang-switch" href="${escapeHtml(enHref)}" hreflang="en" title="English">EN</a>`
    : `<a id="pg-lang-vi" class="pg-lang-switch" href="${escapeHtml(viHref)}" hreflang="vi" title="Tiếng Việt">VI</a>`;

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect x='2' y='2' width='36' height='36' rx='10' fill='%23E0234E'/%3E%3Cpath d='M12.5 27.5V12.5H20.8C24.2 12.5 26.4 14.1 26.4 16.7C26.4 18.4 25.3 19.6 23.6 20.1C25.8 20.6 27.2 22 27.2 24C27.2 26.4 25 27.5 21.3 27.5H12.5ZM16.3 18.7H20.1C21.7 18.7 22.6 18 22.6 16.9C22.6 15.8 21.7 15.2 20.1 15.2H16.3V18.7ZM16.3 24.7H20.7C22.5 24.7 23.4 24.1 23.4 22.9C23.4 21.7 22.4 21.1 20.6 21.1H16.3V24.7Z' fill='%23FFFFFF'/%3E%3Ccircle cx='30.5' cy='10.5' r='3.2' fill='%23FBBF24'/%3E%3C/svg%3E" />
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
  <link rel="preload" href="${assetUrl("/assets/playground-worker.js")}" as="script" />
  <link rel="preload" href="${assetUrl("/assets/fonts/inter-latin-wght-normal.woff2")}" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="${assetUrl("/assets/playground.css")}" />
</head>
<body class="pg-body" data-base-path="${escapeHtml(base)}" data-lang="${lang}">
  <div id="bn-playground-root" class="pg-shell">
    <!-- 38px VS Code Title Bar with Centered Command-Center Preset Picker -->
    <header class="pg-topbar">
      <div class="pg-topbar-left">
        <a class="pg-brand" href="${escapeHtml(docsHomeHref)}" title="Bunest v${escapeHtml(BUNEST_VERSION)} — ${escapeHtml(backDocs)}">
          ${renderBrandLogoSvg()}
          <span class="pg-brand-name">Bunest</span>
        </a>
        <span class="pg-topbar-sep" aria-hidden="true"></span>
        <span class="pg-workspace-label">Playground</span>
      </div>

      <div class="pg-topbar-center">
        <div class="pg-preset-picker" title="${isVi ? "Chọn dự án mẫu tương tác" : "Switch interactive workspace preset"}">
          <span class="pg-preset-search-icon">${MATERIAL_UI_ICONS.search(14)}</span>
          <select id="pg-preset-select" class="pg-preset-select" aria-label="${isVi ? "Chọn dự án mẫu" : "Select interactive preset"}"></select>
          <span class="pg-preset-caret">${MATERIAL_UI_ICONS.chevronDown(15)}</span>
        </div>
      </div>

      <div class="pg-topbar-right">
        <span id="pg-status-pill" class="pg-status-pill is-booting"><span>${isVi ? "Đang khởi tạo…" : "Booting…"}</span></span>
        <button type="button" id="pg-run-btn" class="pg-btn pg-btn-primary" title="${escapeHtml(runLabel)} (Ctrl+S / Ctrl+Enter)">
          ${MATERIAL_UI_ICONS.play(14)}
          <span>${escapeHtml(runLabel)}</span>
        </button>
        <button type="button" id="pg-share-btn" class="pg-btn pg-btn-ghost" title="${isVi ? "Sao chép link chia sẻ" : "Copy shareable URL"}">
          ${MATERIAL_UI_ICONS.share(13)}
          <span class="pg-share-text">${escapeHtml(shareLabel)}</span>
        </button>
        ${langSwitchHtml}
        <button type="button" class="pg-icon-action bn-theme-toggle" data-theme-toggle aria-label="${isVi ? "Chuyển One Dark / One Light" : "Toggle One Dark / One Light"}" title="${isVi ? "Chuyển giao diện Sáng / Tối" : "Toggle One Dark / One Light"}">
          ${MATERIAL_UI_ICONS.lightMode(16)}
          ${MATERIAL_UI_ICONS.darkMode(16)}
        </button>
      </div>
    </header>

    <!-- Mobile Pane Switcher (visible only <= 900px) -->
    <div class="pg-mobile-switch" role="tablist" aria-label="${isVi ? "Chế độ hiển thị" : "Workspace view"}">
      <button type="button" id="pg-mob-code" class="pg-mob-btn is-active" role="tab" aria-selected="true">${isVi ? "Mã nguồn" : "Code"}</button>
      <button type="button" id="pg-mob-preview" class="pg-mob-btn" role="tab" aria-selected="false">${isVi ? "Xem trước" : "Preview"}</button>
    </div>

    <!-- Authentic VS Code Workbench: Activity Bar + Explorer Sidebar + Split Workspace -->
    <div class="pg-workbench">
      <!-- 46px VS Code Activity Bar -->
      <nav class="pg-activity-bar" aria-label="Workbench Activity Bar">
        <div class="pg-act-group">
          <button type="button" id="pg-explorer-toggle" class="pg-act-btn" aria-pressed="false" aria-label="${escapeHtml(explorerTitle)}" title="${escapeHtml(explorerTitle)}">
            ${MATERIAL_UI_ICONS.files(20)}
          </button>
          <button type="button" id="pg-ext-toggle" class="pg-act-btn" aria-expanded="false" aria-controls="pg-ext-drawer" aria-label="${escapeHtml(extensionsTitle)}" title="${escapeHtml(extensionsTitle)}">
            ${MATERIAL_UI_ICONS.extension(20)}
          </button>
        </div>
        <div class="pg-act-group pg-act-bottom">
          <button type="button" class="pg-act-btn" data-pg-action="format" aria-label="${escapeHtml(formatLabel)}" title="${escapeHtml(formatLabel)} (Alt+Shift+F)">
            ${MATERIAL_UI_ICONS.format(19)}
          </button>
          <button type="button" class="pg-act-btn" data-pg-action="reset" aria-label="${escapeHtml(resetLabel)}" title="${isVi ? "Khôi phục mã nguồn mẫu" : "Reset preset to default"}">
            ${MATERIAL_UI_ICONS.reset(19)}
          </button>
          <button type="button" id="pg-settings-btn" class="pg-act-btn" aria-expanded="false" aria-controls="pg-ext-drawer" aria-label="${escapeHtml(settingsTitle)}" title="${escapeHtml(settingsTitle)}">
            ${MATERIAL_UI_ICONS.settings(19)}
          </button>
        </div>
      </nav>

      <!-- Collapsible VS Code Explorer Sidebar -->
      <aside id="pg-explorer" class="pg-explorer is-collapsed" aria-label="Workspace Files">
        <div class="pg-explorer-head">
          <span>${isVi ? "TỆP TIN" : "EXPLORER"}</span>
          <button type="button" id="pg-explorer-add" class="pg-explorer-add" aria-label="${isVi ? "Tạo tệp mới" : "New File"}" title="${isVi ? "Tạo tệp mới" : "New File"}">
            ${MATERIAL_UI_ICONS.addFile(15)}
          </button>
        </div>
        <button type="button" id="pg-explorer-folder" class="pg-explorer-folder" aria-expanded="true">
          <span class="pg-folder-chevron">${MATERIAL_UI_ICONS.chevronDown(14)}</span>
          <span id="pg-folder-icon" class="pg-folder-icon">${materialFolderIconSvg(true, 15)}</span>
          <span class="pg-folder-label">BUNEST-APP</span>
        </button>
        <div id="pg-file-tree" class="pg-file-tree" role="tree"></div>
      </aside>

      <!-- Edge-to-Edge Split Editor & Live Preview Workspace -->
      <div class="pg-workspace" id="pg-split">
        <!-- Left Pane: VS Code Editor Tabs + Breadcrumbs + Monaco Editor -->
        <section class="pg-pane-left" aria-label="Monaco TypeScript Code Editor">
          <div class="pg-pane-header pg-editor-header">
            <div id="pg-file-tabs" class="pg-file-tabs" role="tablist"></div>
            <button type="button" id="pg-add-file-btn" class="pg-file-add" aria-label="${isVi ? "Thêm tệp mới" : "New file"}" title="${isVi ? "Thêm tệp mới (.ts, .tsx, .html, .css, .json, .env, .sql...)" : "New file (.ts, .tsx, .html, .css, .json, .env, .sql...)"}">
              ${MATERIAL_UI_ICONS.add(16)}
            </button>
          </div>

          <div class="pg-breadcrumb" aria-label="Editor breadcrumbs">
            <span class="pg-bc-seg">bunest-app</span>
            <span class="pg-bc-sep">${MATERIAL_UI_ICONS.chevronRight(13)}</span>
            <span id="pg-bc-icon" class="pg-bc-icon">${materialFileIconSvg("app.controller.ts", 14)}</span>
            <span id="pg-bc-file" class="pg-bc-file">app.controller.ts</span>
          </div>

          <div class="pg-editor-col">
            <div id="pg-quick-patches" class="pg-quick-patches" hidden></div>
            <div id="pg-editor-host" class="pg-editor-host"></div>
            <div id="pg-error-drawer" class="pg-error-drawer" hidden></div>
          </div>
        </section>

        <div class="pg-divider" id="pg-divider" role="separator" aria-orientation="vertical" title="${isVi ? "Kéo để đổi kích thước • Nhấp đúp để đặt lại" : "Drag to resize • Double-click to reset"}"></div>

        <!-- Right Pane: Live Preview & Bunest Inspector -->
        <section class="pg-pane-right" aria-label="Live Preview and Bunest Inspector">
          <div class="pg-pane-header pg-tabs-header">
            <div class="pg-tabs-list" role="tablist">
              <button type="button" class="pg-tab-btn is-active" data-pg-tab="preview" role="tab" aria-selected="true">
                ${MATERIAL_UI_ICONS.preview(14)}
                <span>${isVi ? "Xem trước" : "Preview"}</span>
              </button>
              <button type="button" class="pg-tab-btn" data-pg-tab="pipeline" role="tab" aria-selected="false">
                ${MATERIAL_UI_ICONS.pipeline(14)}
                <span>Pipeline</span>
              </button>
              <button type="button" class="pg-tab-btn" data-pg-tab="inspect" role="tab" aria-selected="false">
                ${MATERIAL_UI_ICONS.inspect(14)}
                <span>${isVi ? "Kiểm tra" : "Inspect"}</span>
              </button>
              <button type="button" class="pg-tab-btn" data-pg-tab="console" role="tab" aria-selected="false">
                ${MATERIAL_UI_ICONS.terminal(14)}
                <span>Console</span>
                <span class="pg-tab-count" data-pg-tab-count="console" hidden>0</span>
              </button>
            </div>
            <button type="button" id="pg-expand-preview" class="pg-pane-expand" aria-pressed="false" aria-label="${isVi ? "Phóng to / Thu gọn khung xem trước" : "Maximize / Restore right pane"}" title="${isVi ? "Phóng to / Thu gọn khung xem trước" : "Maximize / Restore right pane"}">
              ${MATERIAL_UI_ICONS.expand(14)}
            </button>
          </div>

          <div class="pg-tab-panels">
            <!-- Tab 0: Full-Height Embedded Live Preview -->
            <div id="pg-panel-preview" class="pg-panel pg-panel-preview" role="tabpanel">
              <div class="pg-browser-chrome">
                <div class="pg-browser-nav">
                  <button type="button" id="pg-browser-back" class="pg-browser-nav-btn" hidden disabled title="${isVi ? "Quay lại" : "Back"}" aria-label="${isVi ? "Quay lại" : "Back"}">
                    ${MATERIAL_UI_ICONS.arrowBack(15)}
                  </button>
                  <button type="button" id="pg-browser-fwd" class="pg-browser-nav-btn" hidden disabled title="${isVi ? "Tiến tới" : "Forward"}" aria-label="${isVi ? "Tiến tới" : "Forward"}">
                    ${MATERIAL_UI_ICONS.arrowForward(15)}
                  </button>
                  <button type="button" id="pg-browser-reload" class="pg-browser-nav-btn" title="${isVi ? "Tải lại bản xem trước" : "Reload live preview"}" aria-label="${isVi ? "Tải lại" : "Reload"}">
                    ${MATERIAL_UI_ICONS.refresh(15)}
                  </button>
                </div>
                <form id="pg-browser-url-form" class="pg-browser-url-bar">
                  <span class="pg-browser-origin">bunest.local</span>
                  <input type="text" id="pg-browser-url" class="pg-browser-url-input" value="/" spellcheck="false" aria-label="Browser preview URL path" />
                </form>
                <button type="button" id="pg-vp-toggle" class="pg-browser-nav-btn" aria-pressed="false" aria-label="${isVi ? "Chuyển khung di động (390px)" : "Toggle mobile preview (390px)"}" title="${isVi ? "Khung di động (390px)" : "Mobile viewport (390px)"}">
                  ${MATERIAL_UI_ICONS.smartphone(15)}
                </button>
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
                  <button type="button" id="pg-toggle-extras" class="pg-btn pg-btn-ghost pg-btn-sm" aria-expanded="false">${escapeHtml(headersBodyBtn)}</button>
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

            <!-- Tab 2: Unified Inspect (DI Graph / Routes / OpenAPI) -->
            <div id="pg-panel-inspect" class="pg-panel pg-panel-inspect" role="tabpanel" hidden>
              <div class="pg-subtabs" role="tablist" aria-label="${isVi ? "Công cụ kiểm tra" : "Inspector views"}">
                <button type="button" class="pg-subtab-btn is-active" data-pg-subtab="graph" role="tab" aria-selected="true">${isVi ? "Đồ thị DI" : "DI Graph"}</button>
                <button type="button" class="pg-subtab-btn" data-pg-subtab="routes" role="tab" aria-selected="false">
                  <span>Routes</span>
                  <span class="pg-subtab-count" data-pg-tab-count="routes">0</span>
                </button>
                <button type="button" class="pg-subtab-btn" data-pg-subtab="openapi" role="tab" aria-selected="false">
                  <span>OpenAPI</span>
                  <span class="pg-subtab-count" data-pg-tab-count="openapi">0</span>
                </button>
              </div>
              <div class="pg-subpanels">
                <div id="pg-panel-graph" class="pg-panel pg-panel-scroll" role="tabpanel"></div>
                <div id="pg-panel-routes" class="pg-panel pg-panel-scroll" role="tabpanel" hidden></div>
                <div id="pg-panel-openapi" class="pg-panel pg-panel-scroll" role="tabpanel" hidden></div>
              </div>
            </div>

            <!-- Tab 3: Console -->
            <div id="pg-panel-console" class="pg-panel pg-panel-scroll" role="tabpanel" hidden></div>
          </div>
        </section>
      </div>
    </div>

    <!-- Authentic Quiet 22px VS Code Status Bar -->
    <footer class="pg-statusbar" aria-label="Editor Status Bar">
      <div class="pg-sb-left">
        <a class="pg-sb-remote" href="${escapeHtml(docsHomeHref)}" title="Bunest v${escapeHtml(BUNEST_VERSION)} — ${escapeHtml(backDocs)}">
          ${MATERIAL_UI_ICONS.bolt(12)}
          <span>Bunest v${escapeHtml(BUNEST_VERSION)}</span>
        </a>
        <button type="button" id="pg-status-live" class="pg-sb-item pg-sb-btn is-on" aria-pressed="true" title="${isVi ? "Bật/tắt tự động biên dịch khi gõ" : "Toggle live auto-reload while typing"}">
          ${MATERIAL_UI_ICONS.sync(12)}
          <span>${isVi ? "Live: Bật" : "Live: On"}</span>
        </button>
        <span id="pg-isolate-pill" class="pg-sb-item pg-sb-muted pg-sb-hide-sm" title="${isVi ? "Trạng thái Worker Isolate (kiến trúc Cloudflare Workers)" : "Edge Worker Isolate telemetry"}">Isolate: Warm</span>
        <span id="pg-bc-badge" class="pg-sb-item pg-sb-muted">LIVE APP</span>
      </div>

      <div class="pg-sb-right">
        <span id="pg-cursor-pos" class="pg-sb-item">Ln 1, Col 1</span>
        <span class="pg-sb-item pg-sb-hide-sm">Spaces: 2</span>
        <span class="pg-sb-item pg-sb-hide-sm">UTF-8</span>
        <span id="pg-lang-mode" class="pg-sb-item">TypeScript</span>
      </div>
    </footer>

    <!-- Unified Tools, Extensions & Settings Slide-Over Drawer -->
    <div id="pg-drawer-backdrop" class="pg-drawer-backdrop" hidden></div>
    <aside id="pg-ext-drawer" class="pg-ext-drawer" hidden aria-label="${escapeHtml(settingsTitle)}">
      <div class="pg-ext-head">
        <div>
          <strong>${isVi ? "Cài đặt & Tiện ích" : "Settings & Extensions"}</strong>
          <span>Bunest v${escapeHtml(BUNEST_VERSION)} · TS 5.9 + TSX</span>
        </div>
        <button type="button" id="pg-ext-close" class="pg-icon-action" aria-label="${isVi ? "Đóng" : "Close"}">
          ${MATERIAL_UI_ICONS.close(16)}
        </button>
      </div>

      <div class="pg-drawer-actions">
        <button type="button" id="pg-live-toggle" class="pg-drawer-toggle is-on" aria-pressed="true" title="${isVi ? "Tự động biên dịch & tải lại khi gõ" : "Auto-compile & hot-reload while typing"}">
          <span class="pg-drawer-toggle-label">
            <strong>${isVi ? "Tự động tải lại (Live)" : "Live Auto-Reload"}</strong>
            <span>${isVi ? "Biên dịch & cập nhật khi gõ" : "Auto-compile & reload as you type"}</span>
          </span>
          <span class="pg-toggle-track" aria-hidden="true"><span class="pg-toggle-thumb"></span></span>
        </button>

        <div class="pg-drawer-action-row">
          <button type="button" id="pg-format-btn" class="pg-drawer-action" title="${escapeHtml(formatLabel)} (Alt+Shift+F)">
            ${MATERIAL_UI_ICONS.format(14)}
            <span>${escapeHtml(formatLabel)}</span>
          </button>
          <button type="button" id="pg-reset-btn" class="pg-drawer-action" title="${isVi ? "Khôi phục mã nguồn mẫu" : "Reset preset to default"}">
            ${MATERIAL_UI_ICONS.reset(14)}
            <span>${escapeHtml(resetLabel)}</span>
          </button>
          <a class="pg-drawer-action" href="${escapeHtml(DOCS_REPO_URL)}" target="_blank" rel="noopener noreferrer" title="GitHub">
            ${MATERIAL_UI_ICONS.github(14)}
            <span>GitHub</span>
          </a>
        </div>
      </div>

      <div id="pg-ext-body" class="pg-ext-body"></div>

      <div class="pg-drawer-foot">
        <span id="pg-compile-meta" class="pg-drawer-meta">TS 5.9 + TSX</span>
        <span class="pg-drawer-meta">One Dark Pro · Material Icons</span>
      </div>
    </aside>

    <!-- Subtle Action Toast -->
    <div id="pg-toast" class="pg-toast" role="status" aria-live="polite" hidden></div>
  </div>

  <script type="module" src="${assetUrl("/assets/playground.js")}"></script>
</body>
</html>`;
}
