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
  <link rel="stylesheet" href="${assetUrl("/assets/playground.css")}" />
</head>
<body class="pg-body" data-base-path="${escapeHtml(base)}" data-lang="${lang}">
  <div id="bn-playground-root" class="pg-shell">
    <!-- Minimalist 44px Flat Studio Topbar -->
    <header class="pg-topbar">
      <div class="pg-topbar-left">
        <a class="pg-brand" href="${escapeHtml(docsHomeHref)}" title="Bunest v${escapeHtml(BUNEST_VERSION)} — ${escapeHtml(backDocs)}">
          ${renderBrandLogoSvg()}
          <span class="pg-brand-name">Bunest</span>
        </a>
        <span class="pg-brand-slash" aria-hidden="true">/</span>
        <div class="pg-preset-picker">
          <select id="pg-preset-select" class="pg-preset-select" aria-label="${isVi ? "Chọn dự án mẫu" : "Select interactive preset"}"></select>
          <svg class="pg-preset-caret" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
        </div>
      </div>

      <div class="pg-topbar-right">
        <span id="pg-status-pill" class="pg-status-pill is-booting"><span>${isVi ? "Đang khởi tạo…" : "Booting…"}</span></span>
        <button type="button" id="pg-run-btn" class="pg-btn pg-btn-primary" title="${escapeHtml(runLabel)} (Ctrl+S / Ctrl+Enter)">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>
          <span>${escapeHtml(runLabel)}</span>
        </button>
        <button type="button" id="pg-share-btn" class="pg-btn pg-btn-ghost" title="${isVi ? "Sao chép link chia sẻ" : "Copy shareable URL"}">
          <span class="pg-share-text">${escapeHtml(shareLabel)}</span>
        </button>
        <button type="button" id="pg-ext-toggle" class="pg-icon-action" aria-expanded="false" aria-controls="pg-ext-drawer" aria-label="${escapeHtml(settingsTitle)}" title="${escapeHtml(settingsTitle)}">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"/></svg>
        </button>
        ${langSwitchHtml}
        <button type="button" class="pg-icon-action bn-theme-toggle" data-theme-toggle aria-label="${isVi ? "Chuyển One Dark / One Light" : "Toggle One Dark / One Light"}" title="${isVi ? "Chuyển giao diện Sáng / Tối" : "Toggle One Dark / One Light"}">
          <svg class="bn-icon-sun" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
          <svg class="bn-icon-moon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
        </button>
      </div>
    </header>

    <!-- Mobile Pane Switcher (visible only <= 900px) -->
    <div class="pg-mobile-switch" role="tablist" aria-label="${isVi ? "Chế độ hiển thị" : "Workspace view"}">
      <button type="button" id="pg-mob-code" class="pg-mob-btn is-active" role="tab" aria-selected="true">${isVi ? "Mã nguồn" : "Code"}</button>
      <button type="button" id="pg-mob-preview" class="pg-mob-btn" role="tab" aria-selected="false">${isVi ? "Xem trước" : "Preview"}</button>
    </div>

    <!-- Edge-to-Edge Hairline Split Workspace -->
    <div class="pg-workspace" id="pg-split">
      <!-- Left Pane: File Tabs + Monaco Editor -->
      <section class="pg-pane-left" aria-label="Monaco TypeScript Code Editor">
        <div class="pg-pane-header pg-editor-header">
          <button type="button" id="pg-explorer-toggle" class="pg-tab-icon-btn" aria-pressed="false" aria-label="${isVi ? "Bật/tắt Cây thư mục" : "Toggle File Explorer"}" title="${isVi ? "Cây thư mục (Explorer)" : "Toggle File Explorer"}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/></svg>
          </button>
          <div id="pg-file-tabs" class="pg-file-tabs" role="tablist"></div>
        </div>

        <div class="pg-ide-body">
          <aside id="pg-explorer" class="pg-explorer is-collapsed" aria-label="Workspace Files">
            <div class="pg-explorer-head">
              <span>${isVi ? "TỆP TIN" : "EXPLORER"}</span>
              <button type="button" id="pg-explorer-add" class="pg-explorer-add" title="${isVi ? "Tạo tệp mới" : "New file"}">+</button>
            </div>
            <div class="pg-explorer-folder">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
              <span>bunest-app</span>
            </div>
            <div id="pg-file-tree" class="pg-file-tree" role="tree"></div>
          </aside>

          <div class="pg-editor-col">
            <div id="pg-quick-patches" class="pg-quick-patches" hidden></div>
            <div id="pg-editor-host" class="pg-editor-host"></div>
            <div id="pg-error-drawer" class="pg-error-drawer" hidden></div>
          </div>
        </div>
      </section>

      <div class="pg-divider" id="pg-divider" role="separator" aria-orientation="vertical" title="${isVi ? "Kéo để đổi kích thước • Nhấp đúp để đặt lại 50/50" : "Drag to resize • Double-click to reset 50/50"}"></div>

      <!-- Right Pane: Live Preview & Inspector -->
      <section class="pg-pane-right" aria-label="Live Preview and Bunest Inspector">
        <div class="pg-pane-header pg-tabs-header">
          <div class="pg-tabs-list" role="tablist">
            <button type="button" class="pg-tab-btn is-active" data-pg-tab="preview" role="tab" aria-selected="true">${isVi ? "Xem trước" : "Preview"}</button>
            <button type="button" class="pg-tab-btn" data-pg-tab="pipeline" role="tab" aria-selected="false">Pipeline</button>
            <button type="button" class="pg-tab-btn" data-pg-tab="inspect" role="tab" aria-selected="false">${isVi ? "Kiểm tra" : "Inspect"}</button>
            <button type="button" class="pg-tab-btn" data-pg-tab="console" role="tab" aria-selected="false">
              <span>Console</span>
              <span class="pg-tab-count" data-pg-tab-count="console" hidden>0</span>
            </button>
          </div>
          <button type="button" id="pg-expand-preview" class="pg-pane-expand" aria-pressed="false" aria-label="${isVi ? "Phóng to / Thu gọn khung xem trước" : "Maximize / Restore right pane"}" title="${isVi ? "Phóng to / Thu gọn khung xem trước" : "Maximize / Restore right pane"}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>
          </button>
        </div>

        <div class="pg-tab-panels">
          <!-- Tab 0: Full-Height Embedded Live Preview -->
          <div id="pg-panel-preview" class="pg-panel pg-panel-preview" role="tabpanel">
            <div class="pg-browser-chrome">
              <div class="pg-browser-nav">
                <button type="button" id="pg-browser-back" class="pg-browser-nav-btn" hidden disabled title="${isVi ? "Quay lại" : "Back"}" aria-label="${isVi ? "Quay lại" : "Back"}">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
                </button>
                <button type="button" id="pg-browser-fwd" class="pg-browser-nav-btn" hidden disabled title="${isVi ? "Tiến tới" : "Forward"}" aria-label="${isVi ? "Tiến tới" : "Forward"}">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
                </button>
                <button type="button" id="pg-browser-reload" class="pg-browser-nav-btn" title="${isVi ? "Tải lại bản xem trước" : "Reload live preview"}" aria-label="${isVi ? "Tải lại" : "Reload"}">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>
                </button>
              </div>
              <form id="pg-browser-url-form" class="pg-browser-url-bar">
                <span class="pg-browser-origin">bunest.local</span>
                <input type="text" id="pg-browser-url" class="pg-browser-url-input" value="/" spellcheck="false" aria-label="Browser preview URL path" />
              </form>
              <button type="button" id="pg-vp-toggle" class="pg-browser-nav-btn" aria-pressed="false" aria-label="${isVi ? "Chuyển khung di động (390px)" : "Toggle mobile preview (390px)"}" title="${isVi ? "Khung di động (390px)" : "Mobile viewport (390px)"}">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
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

    <!-- Unified Tools, Extensions & Settings Slide-Over Drawer -->
    <div id="pg-drawer-backdrop" class="pg-drawer-backdrop" hidden></div>
    <aside id="pg-ext-drawer" class="pg-ext-drawer" hidden aria-label="${escapeHtml(settingsTitle)}">
      <div class="pg-ext-head">
        <div>
          <strong>${isVi ? "Cài đặt & Tiện ích" : "Settings & Extensions"}</strong>
          <span>Bunest v${escapeHtml(BUNEST_VERSION)} · TS 5.9 + TSX</span>
        </div>
        <button type="button" id="pg-ext-close" class="pg-icon-action" aria-label="${isVi ? "Đóng" : "Close"}">&times;</button>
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
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="21" y1="6" x2="3" y2="6"/><line x1="15" y1="12" x2="3" y2="12"/><line x1="17" y1="18" x2="3" y2="18"/></svg>
            <span>${escapeHtml(formatLabel)}</span>
          </button>
          <button type="button" id="pg-reset-btn" class="pg-drawer-action" title="${isVi ? "Khôi phục mã nguồn mẫu" : "Reset preset to default"}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
            <span>${escapeHtml(resetLabel)}</span>
          </button>
          <a class="pg-drawer-action" href="${escapeHtml(DOCS_REPO_URL)}" target="_blank" rel="noopener noreferrer" title="GitHub">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"/></svg>
            <span>GitHub</span>
          </a>
        </div>
      </div>

      <div id="pg-ext-body" class="pg-ext-body"></div>

      <div class="pg-drawer-foot">
        <span id="pg-compile-meta" class="pg-drawer-meta">TS 5.9 + TSX</span>
        <span id="pg-cursor-pos" class="pg-drawer-meta">Ln 1, Col 1</span>
      </div>
    </aside>

    <!-- Subtle Action Toast -->
    <div id="pg-toast" class="pg-toast" role="status" aria-live="polite" hidden></div>
  </div>

  <script type="module" src="${assetUrl("/assets/playground.js")}"></script>
</body>
</html>`;
}
