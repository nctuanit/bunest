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
    ? "Viết code TypeScript Bunest trực tiếp trên trình duyệt: soi Pipeline 11 bước (ADR-008), Đồ thị DI & Fail-Fast Lab (ADR-012), Hybrid Router và OpenAPI 3.1 trực tiếp."
    : "Write live TypeScript Bunest apps in your browser: inspect the 11-stage HTTP pipeline (ADR-008), live DI graph & fail-fast lab (ADR-012), Hybrid Router lanes, and OpenAPI 3.1.";

  const backDocs = isVi ? "← Quay về Tài liệu" : "← Back to Docs";
  const presetLabel = isVi ? "Ví dụ tương tác" : "Interactive Tour";
  const liveLabel = isVi ? "Live" : "Live";
  const formatLabel = isVi ? "Định dạng" : "Format";
  const runLabel = isVi ? "Chạy lại" : "Run";
  const resetLabel = isVi ? "Khôi phục" : "Reset";
  const shareLabel = isVi ? "Chia sẻ URL" : "Share URL";
  const sendLabel = isVi ? "Gửi" : "Send";
  const headersBodyBtn = isVi ? "Headers / Body" : "Headers / Body";
  const tabPreview = "Browser Demo";
  const tabPipeline = isVi ? "X-Ray Pipeline" : "Pipeline X-Ray";
  const tabGraph = isVi ? "Đồ thị DI" : "DI Graph";
  const tabRoutes = "Routes";
  const tabOpenApi = "OpenAPI 3.1";
  const tabConsole = "Console";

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
        var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        var theme = saved || (prefersDark ? 'dark' : 'light');
        document.documentElement.setAttribute('data-theme', theme);
      } catch (e) {}
    })();
  </script>
  <link rel="stylesheet" href="${assetUrl("/assets/styles.css")}" />
  <link rel="stylesheet" href="${assetUrl("/assets/playground.css")}" />
</head>
<body class="pg-body" data-base-path="${escapeHtml(base)}" data-lang="${lang}">
  <header class="pg-header">
    <div class="pg-header-left">
      <a class="pg-brand" href="${escapeHtml(docsHomeHref)}">
        ${renderBrandLogoSvg()}
        <span>Bunest</span>
        <span class="pg-brand-badge">PLAYGROUND</span>
      </a>
      <a class="pg-back-link" href="${escapeHtml(docsHomeHref)}">${escapeHtml(backDocs)}</a>
    </div>

    <div class="pg-header-right">
      <div class="bn-lang-switch" role="group" aria-label="${isVi ? "Ngôn ngữ" : "Language"}">
        <a id="pg-lang-en" class="bn-lang-btn${lang === "en" ? " is-active" : ""}" href="${escapeHtml(enHref)}" hreflang="en">EN</a>
        <a id="pg-lang-vi" class="bn-lang-btn${lang === "vi" ? " is-active" : ""}" href="${escapeHtml(viHref)}" hreflang="vi">VI</a>
      </div>
      <span class="bn-header-pill" title="100% self-hosted in-browser sandbox">
        <span class="bn-pill-dot"></span>
        <span>v${escapeHtml(BUNEST_VERSION)} &bull; In-Browser Sandbox</span>
      </span>
      <a class="bn-icon-btn" href="${escapeHtml(DOCS_REPO_URL)}" target="_blank" rel="noopener noreferrer" aria-label="GitHub">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"/></svg>
      </a>
      <button type="button" class="bn-icon-btn bn-theme-toggle" data-theme-toggle aria-label="${isVi ? "Chuyển chế độ sáng/tối" : "Toggle light/dark mode"}">
        <svg class="bn-icon-sun" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
        <svg class="bn-icon-moon" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
      </button>
    </div>
  </header>

  <div id="bn-playground-root" style="display:contents">
    <div class="pg-toolbar">
      <div class="pg-toolbar-left">
        <div class="pg-preset-wrap">
          <label class="pg-preset-label" for="pg-preset-select">${escapeHtml(presetLabel)}</label>
          <select id="pg-preset-select" class="pg-select"></select>
        </div>
        <span id="pg-preset-desc" class="pg-preset-desc"></span>
      </div>
      <div class="pg-toolbar-right">
        <span id="pg-status-pill" class="pg-status-pill is-booting"><span class="pg-status-dot"></span><span>${isVi ? "Đang khởi tạo…" : "Booting…"}</span></span>
        <button type="button" id="pg-live-toggle" class="pg-btn pg-live-toggle is-on" aria-pressed="true" title="${isVi ? "Tự động biên dịch & làm mới Browser Demo khi đang gõ" : "Auto-compile & hot-reload Browser Demo while typing"}"><span class="pg-live-dot"></span><span>${escapeHtml(liveLabel)}</span></button>
        <button type="button" id="pg-format-btn" class="pg-btn" title="${isVi ? "Định dạng code trong Monaco" : "Format document in Monaco"}">${escapeHtml(formatLabel)}</button>
        <button type="button" id="pg-run-btn" class="pg-btn pg-btn-primary" title="Ctrl+S / Ctrl+Enter">${escapeHtml(runLabel)}</button>
        <button type="button" id="pg-reset-btn" class="pg-btn">${escapeHtml(resetLabel)}</button>
        <button type="button" id="pg-share-btn" class="pg-btn">${escapeHtml(shareLabel)}</button>
      </div>
    </div>

    <div class="pg-workspace" id="pg-split">
      <!-- Left Pane: Multi-File Self-Hosted Monaco TypeScript Editor -->
      <section class="pg-pane-left" aria-label="Monaco TypeScript Code Editor">
        <div id="pg-quick-patches" class="pg-quick-patches" hidden></div>
        <div id="pg-file-tabs" class="pg-file-tabs" role="tablist"></div>
        <div id="pg-editor-host" class="pg-editor-host"></div>
        <div id="pg-error-drawer" class="pg-error-drawer" hidden></div>
        <div class="pg-editor-footer">
          <span id="pg-cursor-pos">Ln 1, Col 1</span>
          <span>Monaco TypeScript &bull; @bunest/* IntelliSense &bull; Ctrl+S / Ctrl+Enter</span>
          <span id="pg-compile-meta"></span>
        </div>
      </section>

      <div class="pg-divider" id="pg-divider" role="separator" aria-orientation="vertical" title="Drag to resize"></div>

      <!-- Right Pane: HTTP Request Runner + Live Browser Demo & 5 X-Ray Inspector Tabs -->
      <section class="pg-pane-right" aria-label="Live Browser Preview and Bunest X-Ray Inspector">
        <div class="pg-runner-box">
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
            <button type="button" id="pg-toggle-extras" class="pg-btn pg-btn-sm" aria-expanded="false">${escapeHtml(headersBodyBtn)}</button>
            <button type="button" id="pg-http-send" class="pg-btn pg-btn-primary">${escapeHtml(sendLabel)}</button>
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

        <div class="pg-tabs-bar" role="tablist">
          <button type="button" class="pg-tab-btn is-active" data-pg-tab="preview" role="tab" aria-selected="true">${escapeHtml(tabPreview)}</button>
          <button type="button" class="pg-tab-btn" data-pg-tab="pipeline" role="tab" aria-selected="false">${escapeHtml(tabPipeline)}</button>
          <button type="button" class="pg-tab-btn" data-pg-tab="graph" role="tab" aria-selected="false">${escapeHtml(tabGraph)}</button>
          <button type="button" class="pg-tab-btn" data-pg-tab="routes" role="tab" aria-selected="false">${escapeHtml(tabRoutes)} <span class="pg-tab-count" data-pg-tab-count="routes">0</span></button>
          <button type="button" class="pg-tab-btn" data-pg-tab="openapi" role="tab" aria-selected="false">${escapeHtml(tabOpenApi)} <span class="pg-tab-count" data-pg-tab-count="openapi">0</span></button>
          <button type="button" class="pg-tab-btn" data-pg-tab="console" role="tab" aria-selected="false">${escapeHtml(tabConsole)} <span class="pg-tab-count" data-pg-tab-count="console">0</span></button>
        </div>

        <div class="pg-tab-panels">
          <div id="pg-panel-preview" class="pg-panel pg-panel-preview" role="tabpanel">
            <div class="pg-browser-chrome">
              <div class="pg-browser-nav">
                <button type="button" id="pg-browser-back" class="pg-browser-nav-btn" disabled title="${isVi ? "Quay lại" : "Back"}" aria-label="Back">&larr;</button>
                <button type="button" id="pg-browser-fwd" class="pg-browser-nav-btn" disabled title="${isVi ? "Tiến tới" : "Forward"}" aria-label="Forward">&rarr;</button>
                <button type="button" id="pg-browser-reload" class="pg-browser-nav-btn" title="${isVi ? "Tải lại trang preview" : "Reload live preview"}" aria-label="Reload">&#8635;</button>
              </div>
              <form id="pg-browser-url-form" class="pg-browser-url-bar">
                <span class="pg-browser-origin">http://bunest.local</span>
                <input type="text" id="pg-browser-url" class="pg-browser-url-input" value="/" spellcheck="false" aria-label="Browser preview URL path" />
              </form>
              <button type="button" id="pg-browser-xray-pill" class="pg-browser-xray-pill" hidden title="${isVi ? "Mở Pipeline X-Ray cho request vừa chạy" : "Inspect last request in 11-Stage Pipeline X-Ray"}"></button>
            </div>
            <iframe id="pg-preview-iframe" class="pg-preview-iframe" sandbox="allow-scripts allow-forms" title="Bunest Live Browser Demo"></iframe>
          </div>
          <div id="pg-panel-pipeline" class="pg-panel" role="tabpanel" hidden></div>
          <div id="pg-panel-graph" class="pg-panel" role="tabpanel" hidden></div>
          <div id="pg-panel-routes" class="pg-panel" role="tabpanel" hidden></div>
          <div id="pg-panel-openapi" class="pg-panel" role="tabpanel" hidden></div>
          <div id="pg-panel-console" class="pg-panel" role="tabpanel" hidden></div>
        </div>
      </section>
    </div>
  </div>

  <script type="module" src="${assetUrl("/assets/playground.js")}"></script>
</body>
</html>`;
}
