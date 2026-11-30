/**
 * Fallback recursive-descent JSX/TSX -> `__jsx(...)` lowerer for headless tests
 * and non-Monaco environments. In the browser, Monaco's official Microsoft
 * TypeScript 5.9.3 worker (`getEmitOutput`) compiles `.tsx`/`.jsx` natively.
 */

function isIdentStart(ch: string): boolean {
  return (
    (ch >= "a" && ch <= "z") ||
    (ch >= "A" && ch <= "Z") ||
    ch === "_" ||
    ch === "$"
  );
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || (ch >= "0" && ch <= "9") || ch === "-" || ch === ".";
}

function canStartJsxAfterPrevToken(prevNonWs: string, prevWord: string): boolean {
  if (!prevNonWs) return true;
  if ("([=,:;?!&|{+-*/~^".includes(prevNonWs)) return true;
  if (prevNonWs === ">" && prevWord === "=>") return true;
  if (
    prevWord === "return" ||
    prevWord === "yield" ||
    prevWord === "await" ||
    prevWord === "case" ||
    prevWord === "default" ||
    prevWord === "export"
  ) {
    return true;
  }
  return false;
}

/**
 * Lowers JSX/TSX elements (`<div className="a">{x}</div>`, `<Br />`, `<>...</>`)
 * into `__jsx(tag, props, ...children)` calls while preserving strings, comments,
 * template literals, and TypeScript generic type annotations.
 */
export function lowerJsxToCreateElement(source: string): string {
  const n = source.length;

  function skipWs(i: number): number {
    while (i < n && /\s/.test(source[i]!)) i++;
    return i;
  }

  function skipBalancedBrace(startBrace: number): number {
    let i = startBrace + 1;
    let depth = 1;
    while (i < n && depth > 0) {
      const ch = source[i]!;
      if (ch === "'" || ch === '"') {
        i = skipString(i);
        continue;
      }
      if (ch === "`") {
        i = skipTemplate(i);
        continue;
      }
      if (ch === "/" && source[i + 1] === "/") {
        while (i < n && source[i] !== "\n") i++;
        continue;
      }
      if (ch === "/" && source[i + 1] === "*") {
        i += 2;
        while (i < n && !(source[i] === "*" && source[i + 1] === "/")) i++;
        i += 2;
        continue;
      }
      if (ch === "{") depth++;
      else if (ch === "}") depth--;
      i++;
    }
    return i;
  }

  function skipString(start: number): number {
    const quote = source[start]!;
    let i = start + 1;
    while (i < n) {
      const ch = source[i]!;
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === quote) return i + 1;
      i++;
    }
    return n;
  }

  function skipTemplate(start: number): number {
    let i = start + 1;
    while (i < n) {
      const ch = source[i]!;
      if (ch === "\\") {
        i += 2;
        continue;
      }
      if (ch === "`") return i + 1;
      if (ch === "$" && source[i + 1] === "{") {
        i = skipBalancedBrace(i + 1);
        continue;
      }
      i++;
    }
    return n;
  }

  function parseJsxElement(start: number): { code: string; end: number } | null {
    if (source[start] !== "<") return null;
    let i = start + 1;

    // Fragment <>...</>
    let tagName = "";
    let isFragment = false;
    if (source[i] === ">") {
      isFragment = true;
      i++;
    } else {
      if (!isIdentStart(source[i] ?? "")) return null;
      const tagStart = i;
      i++;
      while (i < n && isIdentPart(source[i]!)) i++;
      tagName = source.slice(tagStart, i);

      // Parse attributes until `>` or `/>`
      const propParts: string[] = [];
      let selfClosing = false;
      while (i < n) {
        i = skipWs(i);
        if (source[i] === "/" && source[i + 1] === ">") {
          selfClosing = true;
          i += 2;
          break;
        }
        if (source[i] === ">") {
          i++;
          break;
        }
        if (source[i] === "{" && source[i + 1] === "." && source[i + 2] === "." && source[i + 3] === ".") {
          const endBrace = skipBalancedBrace(i);
          const inner = lowerRange(i + 1, endBrace - 1).trim();
          propParts.push(inner);
          i = endBrace;
          continue;
        }
        if (!isIdentStart(source[i] ?? "")) {
          return null;
        }
        const attrStart = i;
        while (i < n && isIdentPart(source[i]!)) i++;
        const attrName = source.slice(attrStart, i);
        i = skipWs(i);
        let attrValue = "true";
        if (source[i] === "=") {
          i = skipWs(i + 1);
          if (source[i] === '"' || source[i] === "'") {
            const endStr = skipString(i);
            attrValue = source.slice(i, endStr);
            i = endStr;
          } else if (source[i] === "{") {
            const endBrace = skipBalancedBrace(i);
            attrValue = lowerRange(i + 1, endBrace - 1).trim() || "undefined";
            i = endBrace;
          } else {
            return null;
          }
        }
        propParts.push(`${JSON.stringify(attrName)}: ${attrValue}`);
      }

      const tagExpr =
        /^[A-Z]/.test(tagName) || tagName.includes(".")
          ? tagName
          : JSON.stringify(tagName);
      const propsExpr = propParts.length > 0 ? `{ ${propParts.join(", ")} }` : "null";

      if (selfClosing) {
        return { code: `__jsx(${tagExpr}, ${propsExpr})`, end: i };
      }

      const children = parseJsxChildren(i, tagName);
      if (!children) return null;
      const args = [tagExpr, propsExpr, ...children.items].join(", ");
      return { code: `__jsx(${args})`, end: children.end };
    }

    if (isFragment) {
      const children = parseJsxChildren(i, "");
      if (!children) return null;
      const args = ["__Fragment", "null", ...children.items].join(", ");
      return { code: `__jsx(${args})`, end: children.end };
    }
    return null;
  }

  function parseJsxChildren(
    start: number,
    closingTag: string,
  ): { items: string[]; end: number } | null {
    let i = start;
    const items: string[] = [];
    let textBuf = "";

    const flushText = () => {
      if (!textBuf) return;
      const cleaned = textBuf.replace(/\r?\n\s*/g, " ");
      if (cleaned.trim().length > 0) {
        items.push(JSON.stringify(cleaned));
      }
      textBuf = "";
    };

    while (i < n) {
      if (source[i] === "<" && source[i + 1] === "/") {
        flushText();
        let j = i + 2;
        const closeStart = j;
        while (j < n && source[j] !== ">") j++;
        const foundClose = source.slice(closeStart, j).trim();
        if (foundClose !== closingTag) return null;
        return { items, end: j + 1 };
      }
      if (source[i] === "<") {
        flushText();
        const child = parseJsxElement(i);
        if (!child) return null;
        items.push(child.code);
        i = child.end;
        continue;
      }
      if (source[i] === "{") {
        flushText();
        const endBrace = skipBalancedBrace(i);
        const expr = lowerRange(i + 1, endBrace - 1).trim();
        if (expr && !/^\/\*[\s\S]*\*\/$/.test(expr)) {
          items.push(expr);
        }
        i = endBrace;
        continue;
      }
      textBuf += source[i]!;
      i++;
    }
    return null;
  }

  function lowerRange(from: number, to: number): string {
    let out = "";
    let i = from;
    let prevNonWs = "";
    let prevWord = "";

    while (i < to) {
      const ch = source[i]!;

      if (ch === "'" || ch === '"') {
        const end = Math.min(to, skipString(i));
        out += source.slice(i, end);
        prevNonWs = ch;
        prevWord = "";
        i = end;
        continue;
      }
      if (ch === "`") {
        const end = Math.min(to, skipTemplate(i));
        out += source.slice(i, end);
        prevNonWs = "`";
        prevWord = "";
        i = end;
        continue;
      }
      if (ch === "/" && source[i + 1] === "/") {
        const startC = i;
        while (i < to && source[i] !== "\n") i++;
        out += source.slice(startC, i);
        continue;
      }
      if (ch === "/" && source[i + 1] === "*") {
        const startC = i;
        i += 2;
        while (i < to && !(source[i] === "*" && source[i + 1] === "/")) i++;
        i = Math.min(to, i + 2);
        out += source.slice(startC, i);
        continue;
      }

      if (ch === "<" && canStartJsxAfterPrevToken(prevNonWs, prevWord)) {
        const parsed = parseJsxElement(i);
        if (parsed && parsed.end <= to) {
          out += parsed.code;
          prevNonWs = ")";
          prevWord = "";
          i = parsed.end;
          continue;
        }
      }

      if (isIdentStart(ch)) {
        const wStart = i;
        i++;
        while (i < to && (isIdentStart(source[i]!) || (source[i]! >= "0" && source[i]! <= "9"))) {
          i++;
        }
        const word = source.slice(wStart, i);
        out += word;
        prevWord = word;
        prevNonWs = word[word.length - 1] ?? "";
        continue;
      }

      if (ch === "=" && source[i + 1] === ">") {
        out += "=>";
        prevNonWs = ">";
        prevWord = "=>";
        i += 2;
        continue;
      }

      out += ch;
      if (!/\s/.test(ch)) {
        prevNonWs = ch;
        prevWord = "";
      }
      i++;
    }

    return out;
  }

  return lowerRange(0, n);
}
