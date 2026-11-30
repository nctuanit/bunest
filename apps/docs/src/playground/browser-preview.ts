/**
 * Live Browser Preview HTML builder and sandboxed iframe network bridge.
 *
 * Allows any Bunest route returning HTML/CSS/JS (or JSON/SVG/text) to run
 * interactively inside an embedded `<iframe sandbox="allow-scripts allow-forms">`
 * while transparently routing `fetch()`, `<a href>`, and `<form>` submissions
 * straight into the live in-browser Bunest Web Worker.
 */
import type { PlaygroundRouteDiagnostic } from "./protocol";

export interface PreviewBridgeFetchMessage {
  readonly __bunestPreview: string;
  readonly kind: "fetch";
  readonly reqId: number;
  readonly method: string;
  readonly path: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
}

export interface PreviewBridgeNavigateMessage {
  readonly __bunestPreview: string;
  readonly kind: "navigate";
  readonly method: string;
  readonly path: string;
  readonly headers?: Record<string, string>;
  readonly body?: string;
}

export interface PreviewBridgeConsoleMessage {
  readonly __bunestPreview: string;
  readonly kind: "console";
  readonly level: "log" | "info" | "warn" | "error";
  readonly message: string;
}

export type PreviewBridgeMessage =
  | PreviewBridgeFetchMessage
  | PreviewBridgeNavigateMessage
  | PreviewBridgeConsoleMessage;

export interface PreviewBridgeFetchReply {
  readonly __bunestPreviewReply: string;
  readonly reqId: number;
  readonly ok: boolean;
  readonly status: number;
  readonly statusText: string;
  readonly headers: Record<string, string>;
  readonly bodyText: string;
  readonly error?: string;
}

function escapeHtml(raw: string): string {
  return String(raw)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function safeInlineScript(js: string): string {
  return js.replace(/<\/script/gi, "<\\/script");
}

function getHeaderCaseInsensitive(
  headers: Readonly<Record<string, string>>,
  name: string,
): string {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return "";
}

/**
 * Generates the self-contained script injected at the very top of `<head>`
 * inside the Browser Preview iframe to bridge `fetch()`, `<a>`, `<form>`,
 * and `console.*` directly to the live Bunest Web Worker.
 */
export function buildPreviewBridgeScript(channelToken: string): string {
  const tokenJson = JSON.stringify(channelToken);
  return safeInlineScript(`(function() {
  var TOKEN = ${tokenJson};
  var VIRTUAL_ORIGIN = "http://bunest.local";
  var pending = Object.create(null);
  var seq = 0;

  function toAppPath(raw) {
    if (typeof raw !== "string") return null;
    var trimmed = raw.trim();
    if (!trimmed || trimmed.charAt(0) === "#") return null;
    if (/^(mailto:|tel:|javascript:|data:|blob:)/i.test(trimmed)) return null;
    try {
      var u = new URL(trimmed, VIRTUAL_ORIGIN + "/");
      if (u.origin !== VIRTUAL_ORIGIN) return null;
      return u.pathname + u.search;
    } catch (e) {
      return null;
    }
  }

  function serializeHeaders(input) {
    var out = {};
    if (!input) return out;
    if (typeof Headers !== "undefined" && input instanceof Headers) {
      input.forEach(function(v, k) { out[k] = v; });
      return out;
    }
    if (Array.isArray(input)) {
      for (var i = 0; i < input.length; i++) {
        var pair = input[i];
        if (pair && pair.length >= 2) out[String(pair[0])] = String(pair[1]);
      }
      return out;
    }
    if (typeof input === "object") {
      var keys = Object.keys(input);
      for (var j = 0; j < keys.length; j++) {
        out[keys[j]] = String(input[keys[j]]);
      }
    }
    return out;
  }

  function serializeBody(body, headers) {
    if (body === undefined || body === null) return undefined;
    if (typeof body === "string") return body;
    if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
      if (!headers["content-type"] && !headers["Content-Type"]) {
        headers["content-type"] = "application/x-www-form-urlencoded;charset=UTF-8";
      }
      return body.toString();
    }
    if (typeof FormData !== "undefined" && body instanceof FormData) {
      var obj = {};
      body.forEach(function(v, k) { obj[k] = typeof v === "string" ? v : (v && v.name) || ""; });
      if (!headers["content-type"] && !headers["Content-Type"]) {
        headers["content-type"] = "application/json";
      }
      return JSON.stringify(obj);
    }
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) {
      return new TextDecoder().decode(body);
    }
    return String(body);
  }

  window.addEventListener("message", function(ev) {
    var data = ev.data;
    if (!data || data.__bunestPreviewReply !== TOKEN) return;
    var entry = pending[data.reqId];
    if (!entry) return;
    delete pending[data.reqId];
    if (!data.ok) {
      entry.reject(new TypeError(data.error || "Bunest preview request failed"));
      return;
    }
    var status = typeof data.status === "number" ? data.status : 200;
    var noBody = status === 204 || status === 205 || status === 304;
    var res = new Response(noBody ? null : (data.bodyText || ""), {
      status: status,
      statusText: data.statusText || "",
      headers: data.headers || {}
    });
    entry.resolve(res);
  });

  var nativeFetch = typeof window.fetch === "function" ? window.fetch.bind(window) : null;
  window.fetch = function(input, init) {
    var rawUrl = typeof input === "string" ? input : (input && typeof input.url === "string" ? input.url : String(input));
    var appPath = toAppPath(rawUrl);
    if (!appPath) {
      return nativeFetch ? nativeFetch(input, init) : Promise.reject(new TypeError("External fetch unavailable in sandbox: " + rawUrl));
    }
    var method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
    var headers = serializeHeaders((init && init.headers) || (input && input.headers));
    var body = serializeBody(init && init.body, headers);
    var reqId = ++seq;
    return new Promise(function(resolve, reject) {
      pending[reqId] = { resolve: resolve, reject: reject };
      window.parent.postMessage({
        __bunestPreview: TOKEN,
        kind: "fetch",
        reqId: reqId,
        method: method,
        path: appPath,
        headers: headers,
        body: body
      }, "*");
    });
  };

  document.addEventListener("click", function(ev) {
    if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
    var el = ev.target;
    while (el && el.tagName !== "A") el = el.parentElement;
    if (!el || !el.getAttribute) return;
    var target = el.getAttribute("target");
    if (target && target !== "_self") return;
    var href = el.getAttribute("href");
    var appPath = toAppPath(href || "");
    if (!appPath) return;
    ev.preventDefault();
    window.parent.postMessage({
      __bunestPreview: TOKEN,
      kind: "navigate",
      method: "GET",
      path: appPath
    }, "*");
  });

  document.addEventListener("submit", function(ev) {
    if (ev.defaultPrevented) return;
    var form = ev.target;
    if (!form || form.tagName !== "FORM") return;
    var action = form.getAttribute("action") || "/";
    var appPath = toAppPath(action);
    if (!appPath) return;
    ev.preventDefault();
    var method = (form.getAttribute("method") || "GET").toUpperCase();
    var fd = new FormData(form);
    if (method === "GET") {
      var qs = new URLSearchParams();
      fd.forEach(function(v, k) { qs.append(k, String(v)); });
      var sep = appPath.indexOf("?") >= 0 ? "&" : "?";
      window.parent.postMessage({
        __bunestPreview: TOKEN,
        kind: "navigate",
        method: "GET",
        path: qs.toString() ? appPath + sep + qs.toString() : appPath
      }, "*");
      return;
    }
    var payload = {};
    fd.forEach(function(v, k) { payload[k] = String(v); });
    window.parent.postMessage({
      __bunestPreview: TOKEN,
      kind: "navigate",
      method: method,
      path: appPath,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    }, "*");
  });

  ["log", "info", "warn", "error"].forEach(function(level) {
    var orig = console[level];
    console[level] = function() {
      try {
        var parts = [];
        for (var i = 0; i < arguments.length; i++) {
          var a = arguments[i];
          if (typeof a === "string") parts.push(a);
          else {
            try { parts.push(JSON.stringify(a)); } catch (e) { parts.push(String(a)); }
          }
        }
        window.parent.postMessage({
          __bunestPreview: TOKEN,
          kind: "console",
          level: level,
          message: "[browser] " + parts.join(" ")
        }, "*");
      } catch (e) {}
      if (typeof orig === "function") return orig.apply(console, arguments);
    };
  });

  window.addEventListener("error", function(ev) {
    window.parent.postMessage({
      __bunestPreview: TOKEN,
      kind: "console",
      level: "error",
      message: "[browser] " + (ev.message || "Script error")
    }, "*");
  });
})();`);
}

function injectBridgeIntoHtml(
  html: string,
  channelToken: string,
  theme: "dark" | "light" = "dark",
): string {
  const themeInit = `try{document.documentElement.setAttribute("data-theme",${JSON.stringify(theme)});}catch(e){}`;
  const injection = `<base href="http://bunest.local/" />\n<script>${themeInit}${buildPreviewBridgeScript(channelToken)}</script>`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (m) => `${m}\n${injection}`);
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${injection}</head>`);
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8" />${injection}</head><body>${html}</body></html>`;
}

function highlightJsonHtml(raw: string): string {
  let pretty = raw;
  try {
    pretty = JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return escapeHtml(raw);
  }
  const escaped = escapeHtml(pretty);
  return escaped.replace(
    /(&quot;(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\&])*&quot;)(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
    (match, str, colon, boolOrNull) => {
      if (str) {
        return colon
          ? `<span class="jk">${str}</span>${colon}`
          : `<span class="js">${str}</span>`;
      }
      if (boolOrNull) return `<span class="jb">${match}</span>`;
      return `<span class="jn">${match}</span>`;
    },
  );
}

export interface BuildPreviewDocParams {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly bodyText: string;
  readonly routes: readonly PlaygroundRouteDiagnostic[];
  readonly theme: "dark" | "light";
  readonly channelToken: string;
  readonly lang: "en" | "vi";
}

export function buildPreviewSrcDoc(params: BuildPreviewDocParams): string {
  const ct = getHeaderCaseInsensitive(params.headers, "content-type").toLowerCase();

  // 1. Real HTML responses: render the user's live web app directly with the network bridge
  if (
    ct.includes("text/html") ||
    ct.includes("application/xhtml") ||
    (!ct && /^\s*(<!doctype\s+html|<html\b)/i.test(params.bodyText))
  ) {
    return injectBridgeIntoHtml(params.bodyText, params.channelToken, params.theme);
  }

  const isDark = params.theme === "dark";
  const isVi = params.lang === "vi";
  const bg = isDark ? "#282c34" : "#fafafa";
  const card = isDark ? "#21252b" : "#ffffff";
  const border = isDark ? "rgba(255,255,255,0.08)" : "rgba(56,58,66,0.12)";
  const text = isDark ? "#d7dae0" : "#383a42";
  const muted = isDark ? "#7f848e" : "#84868f";
  const tone =
    params.status >= 200 && params.status < 300
      ? isDark ? "#98c379" : "#50a14f"
      : params.status >= 300 && params.status < 400
        ? isDark ? "#61afef" : "#4078f2"
        : params.status >= 400 && params.status < 500
          ? isDark ? "#e5c07b" : "#c18401"
          : isDark ? "#e06c75" : "#e45649";

  // 2. SVG preview
  if (ct.includes("image/svg+xml")) {
    return injectBridgeIntoHtml(
      `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>
        body{margin:0;min-height:100vh;display:grid;place-items:center;background:${bg};color:${text};font-family:system-ui,sans-serif;}
      </style></head><body>${params.bodyText}</body></html>`,
      params.channelToken,
    );
  }

  // 3. JSON / API / Plain-Text live browser view with clickable GET route explorer
  const isJson =
    ct.includes("application/json") ||
    ct.includes("+json") ||
    /^\s*[{[]/.test(params.bodyText);
  const bodyBlock = isJson
    ? `<pre class="json">${highlightJsonHtml(params.bodyText || "{}")}</pre>`
    : `<pre class="plain">${escapeHtml(params.bodyText || (isVi ? "(Nội dung rỗng)" : "(Empty response body)"))}</pre>`;

  const getRoutes = params.routes
    .filter((r) => r.method.toUpperCase() === "GET")
    .slice(0, 8);
  const routeLinksHtml =
    getRoutes.length > 0
      ? `<section class="card">
          <div class="card-head">${isVi ? "Các route GET đang chạy trong app này" : "Live GET routes in this Bunest app"}</div>
          <div class="route-pills">
            ${getRoutes
              .map((r) => {
                const samplePath = r.fullPath.replace(/:([A-Za-z0-9_]+)\??/g, "1");
                return `<a class="route-pill" href="${escapeHtml(samplePath)}"><span class="m">GET</span><code>${escapeHtml(samplePath)}</code></a>`;
              })
              .join("")}
          </div>
        </section>`
      : "";

  const headerRows = Object.entries(params.headers)
    .map(
      ([k, v]) =>
        `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`,
    )
    .join("");

  const htmlHint = isVi
    ? `Mẹo: Trả về <code>new Response("&lt;h1&gt;Xin chào!&lt;/h1&gt;", { headers: { "content-type": "text/html" } })</code> ở bất kỳ route <code>@Get</code> nào để hiển thị giao diện web tương tác ngay trong khung trình duyệt này!`
    : `Tip: Return <code>new Response("&lt;h1&gt;Hello!&lt;/h1&gt;", { headers: { "content-type": "text/html" } })</code> from any <code>@Get</code> route to render a full interactive web app right inside this live browser!`;

  const rawHtml = `<!DOCTYPE html>
<html lang="${params.lang}">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 20px; background: ${bg}; color: ${text}; font: 13px/1.55 "Inter", "Segoe UI Variable", -apple-system, BlinkMacSystemFont, sans-serif; -webkit-font-smoothing: antialiased; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 14px; }
  .status { padding: 2px 9px; border-radius: 6px; font-weight: 700; font-size: 11.5px; color: ${isDark ? "#181a1f" : "#ffffff"}; background: ${tone}; font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace; }
  .method { padding: 2px 8px; border-radius: 6px; font-weight: 700; font-size: 11px; font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace; background: ${isDark ? "rgba(97,175,239,.15)" : "rgba(64,120,242,.12)"}; color: ${isDark ? "#61afef" : "#4078f2"}; }
  .path { font-family: "JetBrains Mono", "Cascadia Code", ui-monospace, monospace; font-size: 12.5px; font-weight: 600; color: ${text}; }
  .ct { margin-left: auto; font-size: 11px; color: ${muted}; font-family: "JetBrains Mono", ui-monospace, monospace; }
  .card { background: ${card}; border: 1px solid ${border}; border-radius: 10px; overflow: hidden; margin-bottom: 12px; }
  .card-head { padding: 8px 14px; border-bottom: 1px solid ${border}; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: ${muted}; }
  pre { margin: 0; padding: 14px; overflow: auto; font: 12.5px/1.6 "JetBrains Mono", "Cascadia Code", ui-monospace, Menlo, Consolas, monospace; }
  .jk { color: ${isDark ? "#e06c75" : "#e45649"}; }
  .js { color: ${isDark ? "#98c379" : "#50a14f"}; }
  .jn { color: ${isDark ? "#d19a66" : "#986801"}; }
  .jb { color: ${isDark ? "#c678dd" : "#a626a4"}; font-weight: 600; }
  .route-pills { display: flex; flex-wrap: wrap; gap: 7px; padding: 12px 14px; }
  .route-pill { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 7px; border: 1px solid ${border}; background: ${bg}; text-decoration: none; color: ${text}; font-size: 12px; transition: border-color .14s; }
  .route-pill:hover { border-color: ${isDark ? "#61afef" : "#4078f2"}; }
  .route-pill .m { font-size: 10px; font-weight: 800; color: ${isDark ? "#98c379" : "#50a14f"}; font-family: ui-monospace, monospace; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 6px 14px; border-bottom: 1px solid ${border}; font-family: "JetBrains Mono", ui-monospace, monospace; }
  th { color: ${muted}; width: 180px; font-weight: 600; }
  tr:last-child th, tr:last-child td { border-bottom: none; }
  .tip { padding: 10px 14px; border-radius: 9px; border: 1px dashed ${border}; color: ${muted}; font-size: 12px; }
  .tip code { color: ${isDark ? "#e5c07b" : "#c18401"}; font-family: "JetBrains Mono", ui-monospace, monospace; }
</style>
</head>
<body>
  <div class="bar">
    <span class="status">${params.status}</span>
    <span class="method">${escapeHtml(params.method)}</span>
    <code class="path">${escapeHtml(params.path)}</code>
    <span class="ct">${escapeHtml(ct || "application/json")}</span>
  </div>
  <section class="card">
    <div class="card-head">${isVi ? "Phản hồi trực tiếp từ Bunest" : "Live Bunest Response"}</div>
    ${bodyBlock}
  </section>
  ${routeLinksHtml}
  ${headerRows ? `<section class="card"><div class="card-head">Response Headers</div><table><tbody>${headerRows}</tbody></table></section>` : ""}
  <div class="tip">${htmlHint}</div>
</body>
</html>`;

  return injectBridgeIntoHtml(rawHtml, params.channelToken);
}

export function buildPreviewErrorSrcDoc(params: {
  readonly title: string;
  readonly code?: string;
  readonly message: string;
  readonly fixes?: readonly string[];
  readonly theme: "dark" | "light";
  readonly lang: "en" | "vi";
}): string {
  const isDark = params.theme === "dark";
  const bg = isDark ? "#282c34" : "#fafafa";
  const card = isDark ? "#21252b" : "#ffffff";
  const border = isDark ? "rgba(224,108,117,0.42)" : "rgba(228,86,73,0.38)";
  const text = isDark ? "#d7dae0" : "#383a42";
  const muted = isDark ? "#abb2bf" : "#585b66";
  const fixesHtml =
    params.fixes && params.fixes.length > 0
      ? `<ul>${params.fixes.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>`
      : "";

  return `<!DOCTYPE html>
<html lang="${params.lang}">
<head><meta charset="utf-8" />
<style>
  body { margin: 0; padding: 24px; background: ${bg}; color: ${text}; font: 13.5px/1.6 Inter, system-ui, sans-serif; }
  .box { max-width: 680px; margin: 12px auto; padding: 20px; border-radius: 12px; background: ${card}; border: 1px solid ${border}; }
  .code { display: inline-block; padding: 3px 9px; border-radius: 6px; background: #e06c75; color: #1b1f27; font: 700 12px ui-monospace, monospace; margin-bottom: 10px; }
  h2 { margin: 0 0 8px; font-size: 16px; color: ${isDark ? "#e06c75" : "#e45649"}; }
  pre { margin: 0 0 12px; padding: 12px; border-radius: 8px; background: ${isDark ? "#1b1f27" : "#f4f4f6"}; overflow: auto; white-space: pre-wrap; font: 12.5px/1.5 ui-monospace, monospace; }
  ul { margin: 8px 0 0; padding-left: 18px; color: ${muted}; }
  li { margin-bottom: 4px; }
</style></head>
<body>
  <div class="box">
    ${params.code ? `<span class="code">${escapeHtml(params.code)}</span>` : ""}
    <h2>${escapeHtml(params.title)}</h2>
    <pre>${escapeHtml(params.message)}</pre>
    ${fixesHtml}
  </div>
</body></html>`;
}
