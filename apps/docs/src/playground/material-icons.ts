/**
 * Authentic VS Code Material Icon Theme file/folder vector icons and
 * Google Material Icons for the Bunest Playground workbench.
 *
 * Pure inline SVG string generators (zero DOM/Node dependencies) so they can
 * be shared between SSR (`playground-page.ts`) and browser (`playground-ui.ts`).
 */

function svgWrap(size: number, body: string, className: string): string {
  return `<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true">${body}</svg>`;
}

/**
 * Returns an authentic VS Code Material Icon Theme SVG for a given workspace file path.
 * Uses pure geometric vector paths (no <text>) for razor-sharp rendering at 14–16px.
 */
export function materialFileIconSvg(filePath: string, size = 16): string {
  const lower = filePath.toLowerCase();
  const base = lower.split("/").pop() ?? lower;
  const cls = "pg-mat-file-icon";

  // 1. .env / dotenv — Material Icon Theme tune/sliders (#ecd53f)
  if (base === ".env" || base.startsWith(".env.") || lower.endsWith(".env")) {
    return svgWrap(
      size,
      `<path fill="#ecd53f" d="M3 17v2h6v-2H3ZM3 5v2h10V5H3Zm10 16v-2h8v-2h-8v-2h-2v6h2ZM7 9v2H3v2h4v2h2V9H7Zm14 4v-2H11v2h10Zm-6-4h2V7h4V5h-4V3h-2v6Z"/>`,
      cls,
    );
  }

  // 2. React / TSX / JSX — Material Icon Theme cyan React atom (#00bcd4)
  if (lower.endsWith(".tsx") || lower.endsWith(".jsx")) {
    const color = lower.endsWith(".tsx") ? "#00bcd4" : "#4fc3f7";
    return svgWrap(
      size,
      `<circle cx="12" cy="12" r="2.1" fill="${color}"/>` +
        `<ellipse cx="12" cy="12" rx="9.2" ry="3.7" stroke="${color}" stroke-width="1.45"/>` +
        `<ellipse cx="12" cy="12" rx="9.2" ry="3.7" stroke="${color}" stroke-width="1.45" transform="rotate(60 12 12)"/>` +
        `<ellipse cx="12" cy="12" rx="9.2" ry="3.7" stroke="${color}" stroke-width="1.45" transform="rotate(120 12 12)"/>`,
      cls,
    );
  }

  // 3. Bunest / NestJS semantic TypeScript file icons (Material Icon Theme palette)
  if (lower.endsWith(".module.ts")) {
    // Crimson/Red Nest-style Module hex badge (#e53935)
    return svgWrap(
      size,
      `<path fill="#e53935" d="M12 2 3.5 6.9v10.2L12 22l8.5-4.9V6.9L12 2Z"/>` +
        `<path fill="#ffffff" d="M8.5 16V8h2l3 4.4V8h2v8h-2l-3-4.4V16h-2Z"/>`,
      cls,
    );
  }

  if (lower.endsWith(".controller.ts")) {
    // Sky-Blue Controller badge (#42a5f5)
    return svgWrap(
      size,
      `<path fill="#42a5f5" d="M12 2 3.5 6.9v10.2L12 22l8.5-4.9V6.9L12 2Z"/>` +
        `<path fill="#ffffff" d="M12.2 8.2a3.8 3.8 0 1 0 3.1 6l-1.5-1a2 2 0 1 1 0-2.4l1.5-1a3.8 3.8 0 0 0-3.1-1.6Z"/>`,
      cls,
    );
  }

  if (lower.endsWith(".service.ts")) {
    // Amber Service cog/gear (#ffca28)
    return svgWrap(
      size,
      `<path fill="#ffca28" d="M19.43 12.98c.04-.32.07-.64.07-.98s-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.49.49 0 0 0 14 2h-4a.49.49 0 0 0-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.49.49 0 0 0-.61.22l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98s.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46c.12.22.39.3.61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.23.09.49 0 .61-.22l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65ZM12 15.5A3.5 3.5 0 1 1 12 8.5a3.5 3.5 0 0 1 0 7Z"/>`,
      cls,
    );
  }

  if (lower.endsWith(".dto.ts")) {
    // Teal DTO / Schema contract (#26a69a)
    return svgWrap(
      size,
      `<rect x="3" y="3" width="18" height="18" rx="3" fill="#26a69a"/>` +
        `<path fill="#ffffff" d="M7.2 8.2h9.6v1.8H7.2V8.2Zm0 3.2h9.6v1.8H7.2v-1.8Zm0 3.2h6.4v1.8H7.2v-1.8Z"/>`,
      cls,
    );
  }

  if (lower.endsWith(".guard.ts")) {
    // Green Guard shield (#66bb6a)
    return svgWrap(
      size,
      `<path fill="#66bb6a" d="M12 2 4 5.5v5.6c0 5.05 3.41 9.76 8 10.9 4.59-1.14 8-5.85 8-10.9V5.5L12 2Z"/>` +
        `<path fill="#ffffff" d="m10.6 15.6-3-3 1.3-1.3 1.7 1.7 4.4-4.4 1.3 1.3-5.7 5.7Z"/>`,
      cls,
    );
  }

  if (
    lower.endsWith(".pipe.ts") ||
    lower.endsWith(".filter.ts") ||
    lower.endsWith(".interceptor.ts")
  ) {
    // Purple Pipeline / Filter / Interceptor (#ab47bc)
    return svgWrap(
      size,
      `<path fill="#ab47bc" d="M3.5 5h17l-6.6 7.8v5.5l-3.8 1.9v-7.4L3.5 5Z"/>`,
      cls,
    );
  }

  // 4. TypeScript (.ts, .mts, .cts) — Authentic Material Icon Theme #3178c6 TS square
  if (lower.endsWith(".ts") || lower.endsWith(".mts") || lower.endsWith(".cts")) {
    return svgWrap(
      size,
      `<rect x="2.5" y="2.5" width="19" height="19" rx="2.4" fill="#3178c6"/>` +
        `<path fill="#ffffff" d="M6.2 10.6h6.4v1.7h-2.3v6.5H8.4v-6.5H6.2v-1.7Zm12.3 2.1c-.4-.35-1.02-.58-1.68-.58-.74 0-1.24.31-1.24.84 0 .51.45.76 1.56 1.15 1.54.53 2.34 1.24 2.34 2.5 0 1.56-1.24 2.53-3.18 2.53-1.17 0-2.18-.35-2.85-.94l.83-1.46c.56.45 1.26.75 2.02.75.86 0 1.35-.32 1.35-.87 0-.52-.43-.8-1.48-1.17-1.58-.54-2.42-1.21-2.42-2.48 0-1.47 1.16-2.46 3.04-2.46.96 0 1.88.27 2.49.72l-.78 1.47Z"/>`,
      cls,
    );
  }

  // 5. JavaScript (.js, .mjs, .cjs) — Authentic Material Icon Theme #ffca28 JS square
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return svgWrap(
      size,
      `<rect x="2.5" y="2.5" width="19" height="19" rx="2.4" fill="#ffca28"/>` +
        `<path fill="#21252b" d="M10.4 10.4h1.9v5.4c0 2.06-1.1 3.16-3.04 3.16-1.08 0-1.95-.38-2.48-1.1l1.23-1.14c.29.38.68.6 1.17.6.75 0 1.22-.47 1.22-1.47v-5.45Zm7.9 2.2c-.38-.33-.95-.55-1.58-.55-.72 0-1.18.3-1.18.8 0 .5.45.74 1.48 1.12 1.48.52 2.24 1.2 2.24 2.44 0 1.52-1.19 2.46-3.08 2.46-1.15 0-2.14-.35-2.78-.95l.84-1.42c.53.43 1.2.72 1.94.72.83 0 1.3-.3 1.3-.83 0-.51-.42-.78-1.44-1.14-1.51-.53-2.32-1.18-2.32-2.42 0-1.42 1.12-2.39 2.94-2.39.92 0 1.8.25 2.38.69l-.74 1.47Z"/>`,
      cls,
    );
  }

  // 6. HTML5 — Material Icon Theme #e44d26 shield
  if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    return svgWrap(
      size,
      `<path fill="#e44d26" d="M4 3h16l-1.45 16.2L12 21l-6.55-1.8L4 3Z"/>` +
        `<path fill="#ffffff" d="M12 17.6 16.1 16.45l.52-5.75H9.52l-.2-2.2h7.5l.18-2.05H7.15l.56 6.3h6.68l-.23 2.52-2.16.58-2.17-.58-.14-1.56H7.64l.25 3.1L12 17.6Z"/>`,
      cls,
    );
  }

  // 7. CSS3 / SCSS — Material Icon Theme #42a5f5 shield
  if (lower.endsWith(".css") || lower.endsWith(".scss")) {
    return svgWrap(
      size,
      `<path fill="#42a5f5" d="M4 3h16l-1.45 16.2L12 21l-6.55-1.8L4 3Z"/>` +
        `<path fill="#ffffff" d="M16.85 6.45H7.15l.18 2.02h7.32l-.18 2.08H9.22l.18 2h4.88l-.24 2.66-2.04.56-2.05-.56-.13-1.48H7.8l.24 3.04L12 17.8l3.96-1.08.89-10.27Z"/>`,
      cls,
    );
  }

  // 8. JSON — Material Icon Theme #fbc02d curly braces
  if (lower.endsWith(".json")) {
    return svgWrap(
      size,
      `<path fill="#fbc02d" d="M8.5 4C6.57 4 5.5 5.07 5.5 7v2.4c0 .9-.6 1.5-1.5 1.6v2c.9.1 1.5.7 1.5 1.6V17c0 1.93 1.07 3 3 3h1.2v-2H8.8c-.72 0-1.1-.4-1.1-1.1v-2.6c0-1.18-.53-1.95-1.5-2.3.97-.35 1.5-1.12 1.5-2.3V7.1c0-.7.38-1.1 1.1-1.1h.9V4H8.5Zm7 0h-1.2v2h.9c.72 0 1.1.4 1.1 1.1v2.6c0 1.18.53 1.95 1.5 2.3-.97.35-1.5 1.12-1.5 2.3v2.6c0 .7-.38 1.1-1.1 1.1h-.9v2h1.2c1.93 0 3-1.07 3-3v-2.4c0-.9.6-1.5 1.5-1.6v-2c-.9-.1-1.5-.7-1.5-1.6V7c0-1.93-1.07-3-3-3Z"/>`,
      cls,
    );
  }

  // 9. SQL / Database — Material Icon Theme #ffca28 stacked cylinder
  if (lower.endsWith(".sql")) {
    return svgWrap(
      size,
      `<ellipse cx="12" cy="6" rx="7.5" ry="2.8" fill="#ffca28"/>` +
        `<path fill="#ffca28" d="M4.5 8.2v3.6c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8V8.2c-1.55 1.25-4.35 1.9-7.5 1.9s-5.95-.65-7.5-1.9Zm0 5.6v3.6c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8v-3.6c-1.55 1.25-4.35 1.9-7.5 1.9s-5.95-.65-7.5-1.9Z"/>`,
      cls,
    );
  }

  // 10. Markdown — Material Icon Theme #42a5f5
  if (lower.endsWith(".md") || lower.endsWith(".mdx")) {
    return svgWrap(
      size,
      `<path fill="#42a5f5" d="M3.5 6A1.5 1.5 0 0 0 2 7.5v9A1.5 1.5 0 0 0 3.5 18h17a1.5 1.5 0 0 0 1.5-1.5v-9A1.5 1.5 0 0 0 20.5 6h-17ZM5 9h2l2 2.5L11 9h2v6h-2v-3.3l-2 2.4-2-2.4V15H5V9Zm11 0h2v3h1.8L17 15.2 14.2 12H16V9Z"/>`,
      cls,
    );
  }

  // 11. GraphQL — Material Icon Theme #e535ab hex + vertices
  if (lower.endsWith(".gql") || lower.endsWith(".graphql")) {
    return svgWrap(
      size,
      `<polygon points="12,3.5 19.4,7.75 19.4,16.25 12,20.5 4.6,16.25 4.6,7.75" stroke="#e535ab" stroke-width="1.5" fill="none"/>` +
        `<polygon points="12,3.5 19.4,16.25 4.6,16.25" stroke="#e535ab" stroke-width="1.4" fill="none"/>` +
        `<circle cx="12" cy="3.5" r="1.7" fill="#e535ab"/>` +
        `<circle cx="19.4" cy="7.75" r="1.7" fill="#e535ab"/>` +
        `<circle cx="19.4" cy="16.25" r="1.7" fill="#e535ab"/>` +
        `<circle cx="12" cy="20.5" r="1.7" fill="#e535ab"/>` +
        `<circle cx="4.6" cy="16.25" r="1.7" fill="#e535ab"/>` +
        `<circle cx="4.6" cy="7.75" r="1.7" fill="#e535ab"/>`,
      cls,
    );
  }

  // Default generic file — Material description icon (#90a4ae)
  return svgWrap(
    size,
    `<path fill="#90a4ae" d="M6 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6H6Zm7 1.5L18.5 9H13V3.5Z"/>`,
    cls,
  );
}

/**
 * Authentic VS Code Material Icon Theme open/closed folder SVG.
 */
export function materialFolderIconSvg(open = true, size = 16): string {
  const cls = "pg-mat-folder-icon";
  if (open) {
    return svgWrap(
      size,
      `<path fill="#1e88e5" d="M20 6h-8l-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2Z"/>` +
        `<path fill="#64b5f6" d="M4.2 10h16.6c.75 0 1.3.7 1.12 1.43l-1.5 6.32c-.18.75-.84 1.25-1.6 1.25H3.8c-.92 0-1.62-.83-1.45-1.74l1.1-5.8A1.75 1.75 0 0 1 4.2 10Z"/>`,
      cls,
    );
  }
  return svgWrap(
    size,
    `<path fill="#42a5f5" d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2Z"/>`,
    cls,
  );
}

/**
 * VS Code Status Bar language mode label for a file path.
 */
export function languageModeLabel(filePath: string): string {
  const lower = filePath.toLowerCase();
  const base = lower.split("/").pop() ?? lower;
  if (base === ".env" || base.startsWith(".env.") || lower.endsWith(".env")) {
    return "Dotenv";
  }
  if (lower.endsWith(".tsx")) return "TypeScript JSX";
  if (lower.endsWith(".ts") || lower.endsWith(".mts") || lower.endsWith(".cts")) {
    return "TypeScript";
  }
  if (lower.endsWith(".jsx")) return "JavaScript JSX";
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return "JavaScript";
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "HTML";
  if (lower.endsWith(".css")) return "CSS";
  if (lower.endsWith(".scss")) return "SCSS";
  if (lower.endsWith(".json")) return "JSON";
  if (lower.endsWith(".sql")) return "SQL";
  if (lower.endsWith(".md") || lower.endsWith(".mdx")) return "Markdown";
  if (lower.endsWith(".gql") || lower.endsWith(".graphql")) return "GraphQL";
  return "Plain Text";
}

/**
 * Official Google Material Icons (24x24 viewBox, filled/outlined geometric glyphs)
 * for VS Code Activity Bar, Title Bar, Panel Headers, Browser Bar, and Status Bar.
 */
function matIcon(size: number, path: string, className = "pg-mat-ui-icon"): string {
  return `<svg class="${className}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${path}</svg>`;
}

export const MATERIAL_UI_ICONS = {
  files: (size = 20) =>
    matIcon(
      size,
      `<path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1Zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2Zm0 16H8V7h11v14Z"/>`,
    ),
  extension: (size = 20) =>
    matIcon(
      size,
      `<path d="M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5a2.5 2.5 0 0 0-5 0V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5a2.5 2.5 0 0 0 0-5Zm0 3H17v6h-2.12a4.68 4.68 0 0 0-4.38-4.2A4.68 4.68 0 0 0 6.12 20H4v-2.12a4.68 4.68 0 0 0 4.2-4.38A4.68 4.68 0 0 0 4 9.12V7h6V3.5a.5.5 0 0 1 1 0V7h6v6h3.5a.5.5 0 0 1 0 1Z"/>`,
    ),
  format: (size = 18) =>
    matIcon(
      size,
      `<path d="M15 15H3v2h12v-2Zm0-8H3v2h12V7ZM3 13h18v-2H3v2Zm0 8h18v-2H3v2ZM3 3v2h18V3H3Z"/>`,
    ),
  reset: (size = 18) =>
    matIcon(
      size,
      `<path d="M12 5V2L8 6l4 4V7c3.31 0 6 2.69 6 6 0 2.97-2.17 5.43-5 5.91v2.02c3.95-.49 7-3.85 7-7.93 0-4.42-3.58-8-8-8Zm-6 8c0-1.65.67-3.15 1.76-4.24L6.34 7.34A7.96 7.96 0 0 0 4 13c0 4.08 3.05 7.44 7 7.93v-2.02c-2.83-.48-5-2.94-5-5.91Z"/>`,
    ),
  settings: (size = 19) =>
    matIcon(
      size,
      `<path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58ZM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6Z"/>`,
    ),
  play: (size = 14) => matIcon(size, `<path d="M8 5v14l11-7L8 5Z"/>`),
  share: (size = 14) =>
    matIcon(
      size,
      `<path d="M18 16.08c-.76 0-1.44.3-1.96.77L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12 4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92 1.61 0 2.92-1.31 2.92-2.92s-1.31-2.92-2.92-2.92Z"/>`,
    ),
  expand: (size = 15) =>
    matIcon(
      size,
      `<path d="M21 11V3h-8l3.29 3.29-10 10L3 13v8h8l-3.29-3.29 10-10L21 11Z"/>`,
    ),
  refresh: (size = 15) =>
    matIcon(
      size,
      `<path d="M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35Z"/>`,
    ),
  arrowBack: (size = 15) =>
    matIcon(
      size,
      `<path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2Z"/>`,
    ),
  arrowForward: (size = 15) =>
    matIcon(
      size,
      `<path d="m12 4-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8-8-8Z"/>`,
    ),
  smartphone: (size = 15) =>
    matIcon(
      size,
      `<path d="M17 1.01 7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99ZM17 19H7V5h10v14Z"/>`,
    ),
  lightMode: (size = 16, className = "pg-mat-ui-icon bn-icon-sun") =>
    matIcon(
      size,
      `<circle cx="12" cy="12" r="4.6"/>` +
        `<rect x="11" y="1.5" width="2" height="3.2" rx="1"/>` +
        `<rect x="11" y="19.3" width="2" height="3.2" rx="1"/>` +
        `<rect x="1.5" y="11" width="3.2" height="2" rx="1"/>` +
        `<rect x="19.3" y="11" width="3.2" height="2" rx="1"/>` +
        `<rect x="4.7" y="4.7" width="2.2" height="3.1" rx="1" transform="rotate(-45 5.8 6.2)"/>` +
        `<rect x="17.1" y="16.2" width="2.2" height="3.1" rx="1" transform="rotate(-45 18.2 17.8)"/>` +
        `<rect x="16.2" y="4.7" width="3.1" height="2.2" rx="1" transform="rotate(-45 17.8 5.8)"/>` +
        `<rect x="4.7" y="17.1" width="3.1" height="2.2" rx="1" transform="rotate(-45 6.2 18.2)"/>`,
      className,
    ),
  darkMode: (size = 16, className = "pg-mat-ui-icon bn-icon-moon") =>
    matIcon(
      size,
      `<path d="M12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1Z"/>`,
      className,
    ),
  addFile: (size = 16) =>
    matIcon(
      size,
      `<path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6Zm2 14h-3v3h-2v-3H8v-2h3v-3h2v3h3v2Zm-3-7V3.5L18.5 9H13Z"/>`,
    ),
  add: (size = 16) =>
    matIcon(size, `<path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2Z"/>`),
  close: (size = 15) =>
    matIcon(
      size,
      `<path d="M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41Z"/>`,
    ),
  chevronDown: (size = 15) =>
    matIcon(size, `<path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41Z"/>`),
  chevronRight: (size = 14) =>
    matIcon(size, `<path d="M10 6 8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6-6-6Z"/>`),
  search: (size = 14) =>
    matIcon(
      size,
      `<path d="M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5Zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14Z"/>`,
    ),
  bolt: (size = 13) =>
    matIcon(size, `<path d="M11 21h-1l1-7H7.5c-.58 0-.57-.32-.38-.66.19-.34.05-.08.07-.12C8.48 10.94 10.42 7.54 13 3h1l-1 7h3.5c.49 0 .56.33.47.51l-.07.15C12.96 17.55 11 21 11 21Z"/>`),
  sync: (size = 13) =>
    matIcon(
      size,
      `<path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46A7.93 7.93 0 0 0 20 12c0-4.42-3.58-8-8-8Zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74A7.93 7.93 0 0 0 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3Z"/>`,
    ),
  preview: (size = 14) =>
    matIcon(
      size,
      `<path d="M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2Zm-5 14H4v-4h11v4Zm0-5H4V9h11v4Zm5 5h-4V9h4v9Z"/>`,
    ),
  pipeline: (size = 14) =>
    matIcon(
      size,
      `<path d="M22 11V3h-7v3H9V3H2v8h7V8h2v10h4v3h7v-8h-7v3h-2V8h2v3h7ZM7 9H4V5h3v4Zm10 6h3v4h-3v-4Zm0-10h3v4h-3V5Z"/>`,
    ),
  inspect: (size = 14) =>
    matIcon(
      size,
      `<path d="M17 16l-4-4V8.82C14.16 8.4 15 7.3 15 6c0-1.66-1.34-3-3-3S9 4.34 9 6c0 1.3.84 2.4 2 2.82V12l-4 4H3v5h5v-3.05l4-4.2 4 4.2V21h5v-5h-4Z"/>`,
    ),
  terminal: (size = 14) =>
    matIcon(
      size,
      `<path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16c1.1 0 2-.9 2-2V6a2 2 0 0 0-2-2Zm0 14H4V8h16v10Zm-2-1h-6v-2h6v2ZM7.5 17l-1.41-1.41L8.67 13l-2.59-2.59L7.5 9l4 4-4 4Z"/>`,
    ),
  github: (size = 14) =>
    matIcon(
      size,
      `<path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"/>`,
    ),
} as const;
