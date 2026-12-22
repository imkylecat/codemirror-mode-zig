# codemirror-mode-zig

[![npm](https://img.shields.io/npm/dm/codemirror-mode-zig.svg)](https://www.npmjs.com/package/codemirror-mode-zig)

[Zig](https://ziglang.org) syntax highlighting and indentation for [CodeMirror 5](https://codemirror.net/5/). CodeMirror 6 is not supported.

## Usage

```sh
npm install codemirror@5 codemirror-mode-zig
```

```js
import CodeMirror from "codemirror";
import "codemirror/lib/codemirror.css";
import "codemirror-mode-zig";

CodeMirror.fromTextArea(document.getElementById("code"), {
    mode: "zig", // or "text/x-zig"
    lineNumbers: true,
    indentUnit: 4, // CodeMirror defaults to 2, zig fmt uses 4
});
```

`require("codemirror-mode-zig")` works too. For plain `<script>` tags there is a separate browser build, which needs CodeMirror to be loaded first:

```html
<script src="https://cdn.jsdelivr.net/npm/codemirror@5/lib/codemirror.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/codemirror-mode-zig/dist/browser.js"></script>
```

The mode also works with the `matchbrackets`, `closebrackets`, `comment`, `brace-fold` and `show-hint` addons.

## Tokens

These are standard CodeMirror styles, so existing themes work. Each one becomes a `cm-` class, such as `cm-keyword`.

| Style      | Used for                                                                  |
| ---------- | ------------------------------------------------------------------------- |
| `keyword`  | `const`, `fn`, `comptime`, ...                                            |
| `atom`     | `true`, `false`, `null`, `undefined`                                      |
| `type`     | Primitive types, integers of any width (`u7`), and `TitleCase` names      |
| `def`      | Declared constants, variables, functions, parameters and captures         |
| `property` | Fields, enum members, error names and `.literals`                         |
| `variable` | Other identifiers, including `@"quoted"` ones                             |
| `builtin`  | `@import`, `@intCast`, ...                                                |
| `number`   | Integers and floats                                                       |
| `string`   | Strings, character literals and `\\` multiline strings                    |
| `string-2` | Escape sequences                                                          |
| `comment`  | Comments. Doc comments (`///` and `//!`) also get `doc`                   |
| `tag`      | Labels                                                                    |
| `operator` | Operators                                                                 |
| `bracket`  | `()`, `[]` and `{}`                                                       |
| `error`    | Malformed numbers, unknown escapes and characters that Zig does not allow |

## Development

This project uses [Bun](https://bun.sh) and TypeScript. The source is in `src`, and the published files in `dist` are generated from it: `index.js` (CommonJS) and `browser.js` (for `<script>` tags).

```sh
bun install
bun run typecheck
bun run test
bun run build
bun run format # Uses oxfmt
```

For a demo, run the build and open `index.html` in a browser.
