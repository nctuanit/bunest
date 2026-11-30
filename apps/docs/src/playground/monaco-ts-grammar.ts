/**
 * Authentic VS Code Atom One Dark Pro / Atom One Light TypeScript, TSX,
 * JavaScript, and JSX Monarch tokenizer for Monaco Editor.
 *
 * Monaco's built-in `typescript` Monarch grammar only distinguishes keywords,
 * strings, numbers, and PascalCase identifiers — leaving `@` as `invalid` (red),
 * functions/methods/properties/variables as plain gray, and `this`/`number`/`void`
 * lumped into purple keywords. This grammar restores full VS Code-accurate
 * token classification synchronously with zero external dependencies.
 */

export const BUNEST_TS_MONARCH_LANGUAGE: Record<string, unknown> = {
  defaultToken: "",
  tokenPostfix: ".ts",

  keywords: [
    "abstract",
    "as",
    "asserts",
    "async",
    "await",
    "break",
    "case",
    "catch",
    "class",
    "const",
    "continue",
    "debugger",
    "declare",
    "default",
    "delete",
    "do",
    "else",
    "enum",
    "export",
    "extends",
    "finally",
    "for",
    "from",
    "function",
    "get",
    "global",
    "if",
    "implements",
    "import",
    "in",
    "infer",
    "instanceof",
    "interface",
    "is",
    "keyof",
    "let",
    "module",
    "namespace",
    "new",
    "of",
    "out",
    "override",
    "package",
    "private",
    "protected",
    "public",
    "readonly",
    "return",
    "satisfies",
    "set",
    "static",
    "switch",
    "throw",
    "try",
    "type",
    "typeof",
    "unique",
    "var",
    "while",
    "with",
    "yield",
  ],

  controlKeywords: [
    "if",
    "for",
    "while",
    "switch",
    "catch",
    "return",
    "throw",
    "typeof",
    "delete",
    "await",
    "yield",
    "new",
    "import",
    "case",
    "else",
  ],

  thisKeywords: ["this", "super"],

  primitiveTypes: [
    "any",
    "bigint",
    "boolean",
    "never",
    "number",
    "object",
    "string",
    "symbol",
    "unknown",
    "void",
  ],

  constantLiterals: ["true", "false", "null", "undefined", "NaN", "Infinity"],

  builtinGlobals: [
    "Array",
    "ArrayBuffer",
    "BigInt",
    "Blob",
    "Boolean",
    "Buffer",
    "Bun",
    "console",
    "crypto",
    "Date",
    "document",
    "Error",
    "FormData",
    "Function",
    "globalThis",
    "Headers",
    "Intl",
    "JSON",
    "Map",
    "Math",
    "Number",
    "Object",
    "performance",
    "process",
    "Promise",
    "Proxy",
    "RangeError",
    "Reflect",
    "RegExp",
    "Request",
    "Response",
    "Set",
    "String",
    "Symbol",
    "SyntaxError",
    "TypeError",
    "Uint8Array",
    "URL",
    "URLSearchParams",
    "WeakMap",
    "WeakSet",
    "window",
  ],

  operators: [
    "<=",
    ">=",
    "==",
    "!=",
    "===",
    "!==",
    "=>",
    "+",
    "-",
    "**",
    "*",
    "/",
    "%",
    "++",
    "--",
    "<<",
    ">>",
    ">>>",
    "&",
    "|",
    "^",
    "!",
    "~",
    "&&",
    "||",
    "??",
    "?",
    "=",
    "+=",
    "-=",
    "*=",
    "**=",
    "/=",
    "%=",
    "<<=",
    ">>=",
    ">>>=",
    "&=",
    "|=",
    "^=",
    "...",
  ],

  symbols: /[=><!~?:&|+\-*\/\^%]+/,
  escapes:
    /\\(?:[abfnrtv\\"']|x[0-9A-Fa-f]{1,4}|u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8})/,
  digits: /\d+(_+\d+)*/,
  octaldigits: /[0-7]+(_+[0-7]+)*/,
  binarydigits: /[0-1]+(_+[0-1]+)*/,
  hexdigits: /[[0-9a-fA-F]+(_+[0-9a-fA-F]+)*/,
  regexpctl: /[(){}\[\]\$\^|\-*+?\.]/,
  regexpesc:
    /\\(?:[bBdDfnrstvwWn0\\\/]|@regexpctl|c[A-Z]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/,

  tokenizer: {
    root: [
      [/[{}]/, "delimiter.bracket"],
      { include: "common" },
    ],

    common: [
      // Decorators (@Controller, @Get, @Body, @Param, @ns.Dec) -> clean blue/accent, never red `invalid`!
      [/@[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)*/, "decorator"],

      // JSX / TSX closing tags: </div>, </Banner>, </>
      [/(<\/)([a-z][\w-]*)(\s*)(>)/, ["delimiter.tag", "tag", "", "delimiter.tag"]],
      [/(<\/)([A-Z][\w$.]*)(\s*)(>)/, ["delimiter.tag", "type.identifier", "", "delimiter.tag"]],
      [/<\/>/, "delimiter.tag"],

      // JSX / TSX opening tags: <>, <div ...>, <Banner ...>
      // Restrict bare lowercase tags to real HTML/SVG element names so TS generics
      // like `Promise<void>`, `Array<number>`, or `Set<string>` are never misparsed as JSX.
      [/<>/, "delimiter.tag"],
      [
        /(<)((?:a|article|aside|b|body|br|button|code|details|div|em|footer|form|h[1-6]|head|header|hr|html|i|img|input|label|li|link|main|meta|nav|ol|option|p|path|pre|script|section|select|small|span|strong|style|summary|svg|table|tbody|td|textarea|th|thead|title|tr|ul))(?=[\s/>])/,
        ["delimiter.tag", { token: "tag", next: "@jsxTag" }],
      ],
      [
        /(<)([A-Z][\w$.]*)(?=\s+[a-zA-Z_$][\w$-]*\s*=|\s*\/?>)/,
        ["delimiter.tag", { token: "type.identifier", next: "@jsxTag" }],
      ],

      // Member access after `.` (method calls, UPPER_SNAKE enum constants, PascalCase types, properties)
      [
        /(\.)([a-z_$][\w$]*)(\s*)(?=\()/,
        ["delimiter", "function", ""],
      ],
      [
        /(\.)([A-Z][A-Z0-9_]{1,})\b/,
        ["delimiter", "constant.enum"],
      ],
      [
        /(\.)([A-Z][\w$]*)/,
        ["delimiter", "type.identifier"],
      ],
      [
        /(\.)([a-z_$][\w$]*)/,
        ["delimiter", "property"],
      ],

      // `constructor(` method declaration -> One Dark Pro blue function
      [/\bconstructor(?=\s*\()/, "function"],

      // Function / method declarations and calls: `foo(`, `renderTaskBoardHtml(`, `list<T>(`
      [
        /([a-z_$][\w$]*)(\s*)(?=\(|<[A-Za-z_$][^=\n;{}]*>\s*\()/,
        [
          {
            cases: {
              "@controlKeywords": "keyword",
              "@thisKeywords": "variable.this",
              "@default": "function",
            },
          },
          "",
        ],
      ],

      // UPPER_SNAKE_CASE constants (e.g. HTTP_STATUS, NO_CONTENT, MAX_ITEMS)
      [/\b[A-Z][A-Z0-9_]{2,}\b/, "constant"],

      // PascalCase classes, interfaces, types, components
      [/[A-Z][\w$]*/, "type.identifier"],

      // Lowercase identifiers: keywords, `this`/`super`, primitive types, literals, globals, variables/props
      [
        /#?[a-z_$][\w$]*/,
        {
          cases: {
            "@keywords": "keyword",
            "@thisKeywords": "variable.this",
            "@primitiveTypes": "type.primitive",
            "@constantLiterals": "constant.language",
            "@builtinGlobals": "support.class",
            "@default": "variable",
          },
        },
      ],

      // Whitespace & comments
      { include: "@whitespace" },

      // Regular expressions
      [
        /\/(?=([^\\\/]|\\.)+\/([dgimsuy]*)(\s*)(\.|;|,|\)|\]|\}|$))/,
        { token: "regexp", bracket: "@open", next: "@regexp" },
      ],

      // Brackets & delimiters
      [/[()\[\]]/, "delimiter.bracket"],
      [/[<>](?!@symbols)/, "delimiter.angle"],
      [/\.\.\./, "operator"],
      [/=>/, "keyword.arrow"],
      [/!(?=([^=]|$))/, "operator"],
      [/:/, "delimiter"],
      [
        /@symbols/,
        {
          cases: {
            "@operators": "operator",
            "@default": "delimiter",
          },
        },
      ],

      // Numbers
      [/(@digits)[eE]([\-+]?(@digits))?/, "number.float"],
      [/(@digits)\.(@digits)([eE][\-+]?(@digits))?/, "number.float"],
      [/0[xX](@hexdigits)n?/, "number.hex"],
      [/0[oO]?(@octaldigits)n?/, "number.octal"],
      [/0[bB](@binarydigits)n?/, "number.binary"],
      [/(@digits)n?/, "number"],

      // Punctuation
      [/[;,.]/, "delimiter"],

      // Strings
      [/"([^"\\]|\\.)*$/, "string.invalid"],
      [/'([^'\\]|\\.)*$/, "string.invalid"],
      [/"/, "string", "@string_double"],
      [/'/, "string", "@string_single"],
      [/`/, "string", "@string_backtick"],
    ],

    jsxTag: [
      [/\/?>/, { token: "delimiter.tag", next: "@pop" }],
      [/[a-zA-Z_$][\w$-]*/, "attribute.name"],
      [/=/, "operator"],
      [/"/, "string", "@string_double"],
      [/'/, "string", "@string_single"],
      [/\{/, { token: "delimiter.bracket", next: "@jsxExpr" }],
      [/[ \t\r\n]+/, ""],
    ],

    jsxExpr: [
      [/\{/, { token: "delimiter.bracket", next: "@jsxExpr" }],
      [/\}/, { token: "delimiter.bracket", next: "@pop" }],
      { include: "common" },
    ],

    whitespace: [
      [/[ \t\r\n]+/, ""],
      [/\/\*\*(?!\/)/, "comment.doc", "@jsdoc"],
      [/\/\*/, "comment", "@comment"],
      [/\/\/.*$/, "comment"],
    ],

    comment: [
      [/[^\/*]+/, "comment"],
      [/\*\//, "comment", "@pop"],
      [/[\/*]/, "comment"],
    ],

    jsdoc: [
      [/[^\/*]+/, "comment.doc"],
      [/\*\//, "comment.doc", "@pop"],
      [/[\/*]/, "comment.doc"],
    ],

    regexp: [
      [
        /(\{)(\d+(?:,\d*)?)(\})/,
        ["regexp.escape.control", "regexp.escape.control", "regexp.escape.control"],
      ],
      [
        /(\[)(\^?)(?=(?:[^\]\\\/]|\\.)+)/,
        ["regexp.escape.control", { token: "regexp.escape.control", next: "@regexrange" }],
      ],
      [/(\()(\?:|\?=|\?!)/, ["regexp.escape.control", "regexp.escape.control"]],
      [/[()]/, "regexp.escape.control"],
      [/@regexpctl/, "regexp.escape.control"],
      [/[^\\\/]/, "regexp"],
      [/@regexpesc/, "regexp.escape"],
      [/\\\./, "regexp.invalid"],
      [
        /(\/)([dgimsuy]*)/,
        [{ token: "regexp", bracket: "@close", next: "@pop" }, "keyword.other"],
      ],
    ],

    regexrange: [
      [/-/, "regexp.escape.control"],
      [/\^/, "regexp.invalid"],
      [/@regexpesc/, "regexp.escape"],
      [/[^\]]/, "regexp"],
      [/\]/, { token: "regexp.escape.control", next: "@pop", bracket: "@close" }],
    ],

    string_double: [
      [/[^\\"]+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/"/, "string", "@pop"],
    ],

    string_single: [
      [/[^\\']+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/'/, "string", "@pop"],
    ],

    string_backtick: [
      [/\$\{/, { token: "delimiter.template", next: "@bracketCounting" }],
      [/[^\\`$]+/, "string"],
      [/@escapes/, "string.escape"],
      [/\\./, "string.escape.invalid"],
      [/`/, "string", "@pop"],
    ],

    bracketCounting: [
      [/\{/, "delimiter.bracket", "@bracketCounting"],
      [/\}/, "delimiter.template", "@pop"],
      { include: "common" },
    ],
  },
};
