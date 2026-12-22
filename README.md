# CodeMirror Mode Zig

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

The mode also works with the `matchbrackets`, `closebrackets`, `comment`, `brace-fold` and `show-hint` addons.

## Tokens

These are standard CodeMirror styles, so existing themes work. Each one becomes a `cm-` class, such as `cm-keyword`.

| Style        | Used for                                                                  |
| ------------ | ------------------------------------------------------------------------- |
| `keyword`    | `const`, `fn`, `comptime`, ...                                            |
| `atom`       | `true`, `false`, `null`, `undefined`                                      |
| `type`       | Primitive types, integers of any width (`u7`), and `TitleCase` names      |
| `def`        | Declared constants, variables, functions, parameters and captures         |
| `property`   | Fields, enum members, error names and `.literals`                         |
| `variable`   | Other identifiers                                                         |
| `variable-2` | References to parameters, captures and local variables                    |
| `builtin`    | `@import`, `@intCast`, ...                                                |
| `number`     | Integers and floats                                                       |
| `string`     | Strings, character literals and `\\` multiline strings                    |
| `string-2`   | Escape sequences                                                          |
| `comment`    | Comments. Doc comments (`///` and `//!`) also get `doc`                   |
| `tag`        | Labels                                                                    |
| `operator`   | Operators                                                                 |
| `error`      | Malformed numbers, unknown escapes and characters that Zig does not allow |

## Development

This project uses [Bun](https://bun.sh).

```sh
bun install
bun run build  # Build to dist
bun run format # Format with oxfmt
```

For a demo, run the build and open `index.html` in a browser.
