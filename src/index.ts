import CodeMirror, { type StringStream } from "codemirror";

type Style =
    | "atom"
    | "builtin"
    | "comment"
    | "comment doc"
    | "def"
    | "error"
    | "keyword"
    | "number"
    | "operator"
    | "property"
    | "string"
    | "string error"
    | "string-2"
    | "tag"
    | "type"
    | "variable"
    | "variable-2"
    | null;

interface Context {
    readonly close: ")" | "]" | "}" | null;
    readonly role:
        | "block"
        | "condition"
        | "container"
        | "params"
        | "struct"
        | null;
    readonly indented: number;
    readonly vars: readonly string[];
    readonly visible: readonly string[];
    readonly prev: Context | null;
}

interface State {
    last: string;
    context: Context;
    capture: boolean;
    quote: string | null;
}

interface ZigMode extends CodeMirror.Mode<State> {
    electricInput: RegExp;
    closeBrackets: string;
    fold: string;
}

const KEYWORDS = new Set(
    (
        "addrspace align allowzero and anyframe asm async await break callconv " +
        "catch comptime const continue defer else enum errdefer error export " +
        "extern fn for if inline linksection noalias noinline nosuspend opaque " +
        "or orelse packed pub resume return struct suspend switch test " +
        "threadlocal try union unreachable usingnamespace var volatile while"
    ).split(" "),
);
const ATOMS = new Set("true false null undefined".split(" "));
const TYPES = new Set(
    (
        "isize usize f16 f32 f64 f80 f128 c_char c_short c_ushort c_int c_uint " +
        "c_long c_ulong c_longlong c_ulonglong c_longdouble bool void noreturn " +
        "type anyerror anyopaque anytype comptime_int comptime_float"
    ).split(" "),
);
const TYPE_NAME = /^[A-Z](?:[A-Za-z0-9]*[a-z][A-Za-z0-9]*)?$/;
const FIELD_AHEAD = /^\s*:/;

function tokenString(stream: StringStream, state: State): Style {
    let style: Style = "string";
    if (stream.current() === "" && stream.eat("\\")) {
        if (stream.match(/^(?:[nrt\\'"]|x[\da-fA-F]{2}|u\{[\da-fA-F]+\})/)) {
            style = "string-2";
        } else {
            stream.next();
            style = "string error";
        }
    } else {
        while (!stream.eol() && stream.peek() !== "\\") {
            if (stream.next() === state.quote) {
                state.quote = null;
                break;
            }
        }
    }
    if (stream.eol()) state.quote = null;
    if (!state.quote) state.last = "value";
    return style;
}

CodeMirror.defineMode("zig", (config): ZigMode => {
    const indentUnit = config.indentUnit || 4;

    return {
        startState: () => ({
            last: ";",
            context: {
                close: null,
                role: "struct",
                indented: 0,
                vars: [],
                visible: [],
                prev: null,
            },
            capture: false,
            quote: null,
        }),

        token(stream, state): Style {
            if (stream.sol()) state.capture = false;
            if (state.quote) return tokenString(stream, state);
            if (stream.eatSpace()) return null;

            if (stream.match(/^\/\/(?:!|\/(?!\/))/)) {
                stream.skipToEnd();
                return "comment doc";
            }
            if (stream.match("//")) {
                stream.skipToEnd();
                return "comment";
            }
            if (stream.match("\\\\")) {
                stream.skipToEnd();
                state.last = "value";
                return "string";
            }

            const { last, context } = state;

            if (stream.match(/^(?:@"(?:[^"\\]|\\.)*"?|[A-Za-z_]\w*)/)) {
                const word = stream.current();

                if (KEYWORDS.has(word)) {
                    if (
                        word === "var" ||
                        (word === "const" &&
                            !/^(?:\*\*?|[\])]|allowzero|volatile)$/.test(last))
                    )
                        state.last = "declaration";
                    else if (/^(?:enum|union|opaque|error)$/.test(word))
                        state.last = "container";
                    else state.last = word;
                    return "keyword";
                }

                state.last = "ident";
                if (state.capture) {
                    state.context = {
                        ...context,
                        visible: [...context.visible, word],
                    };
                    return "def";
                }
                if (last === "fn") {
                    state.last = "functionName";
                    return "def";
                }
                if (last === "test") return "def";
                if (
                    last === "declaration" ||
                    (context.role === "params" &&
                        stream.match(FIELD_AHEAD, false))
                ) {
                    if (context.role === "block" || context.role === "params")
                        state.context = {
                            ...context,
                            vars: [...context.vars, word],
                            visible: [...context.visible, word],
                        };
                    return "def";
                }
                if (last === "literalDot") return "property";
                if (last === "memberDot")
                    return TYPE_NAME.test(word) ? "type" : "property";
                if (last === "labelColon") {
                    state.last = "label";
                    return "tag";
                }
                if (
                    stream.match(
                        /^\s*:\s*(?:\{|(?:inline|while|for|switch)\b)/,
                        false,
                    )
                )
                    return "tag";
                if (
                    /^(?:[{},;]|comptime)$/.test(last) &&
                    (context.role === "container" ||
                        (context.role === "struct" &&
                            stream.match(FIELD_AHEAD, false)))
                )
                    return "property";
                if (ATOMS.has(word)) return "atom";
                if (
                    TYPES.has(word) ||
                    TYPE_NAME.test(word) ||
                    /^[iu](?:0|[1-9]\d{0,4})$/.test(word)
                )
                    return "type";
                return word !== "_" && context.visible.includes(word)
                    ? "variable-2"
                    : "variable";
            }

            if (stream.match(/^@\w*/)) {
                state.last = "ident";
                return "builtin";
            }

            if (
                stream.match(
                    /^(?:0x[\da-fA-F][\da-fA-F_]*(?:\.[\da-fA-F][\da-fA-F_]*)?(?:[pP][+-]?\d[\d_]*)?|0o[0-7][0-7_]*|0b[01][01_]*|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d[\d_]*)?)(?!\w|\.\d)/,
                )
            ) {
                state.last = "value";
                return "number";
            }
            if (stream.match(/^\d\w*/)) {
                state.last = "value";
                return "error";
            }

            if (
                state.capture
                    ? stream.eat("|")
                    : /^(?:condition|else|catch|errdefer|=>)$/.test(last) &&
                      stream.match(
                          /^\|(?=\s*\*?\s*[A-Za-z_]\w*\s*(?:,\s*\*?\s*[A-Za-z_]\w*\s*)*,?\s*\|(?!\|))/,
                      )
            ) {
                state.capture = !state.capture;
                state.last = "|";
                return "operator";
            }

            if (stream.match(/^\.[*?]/)) {
                state.last = "value";
                return "operator";
            }
            if (
                stream.match(
                    /^(?:<<\|=|<<=|<<\||<<|>>=|>>|[+\-*][%|]=|[+\-*][%|]|\.\.\.|\.\.|\*\*|\+\+|\|\||->|=>|[=!<>+\-*/%&|^]=|[=!<>+\-*/%&|^~?])/,
                )
            ) {
                state.last = stream.current();
                return "operator";
            }

            const ch = stream.next();
            switch (ch) {
                case '"':
                case "'":
                    state.quote = ch;
                    return tokenString(stream, state);

                case "(":
                case "[":
                case "{": {
                    let role: Context["role"] = null;
                    if (last === "struct" || last === "container") role = last;
                    else if (ch === "{" && last !== "literalDot")
                        role = "block";
                    else if (ch === "(" && /^(?:fn|functionName)$/.test(last))
                        role = "params";
                    else if (
                        ch === "(" &&
                        /^(?:if|while|for|switch)$/.test(last)
                    )
                        role = "condition";
                    state.context = {
                        close: ch === "(" ? ")" : ch === "[" ? "]" : "}",
                        role,
                        indented: stream.indentation(),
                        vars: context.visible,
                        visible: context.visible,
                        prev:
                            role === "block"
                                ? { ...context, visible: context.vars }
                                : context,
                    };
                    state.last = ch;
                    return null;
                }

                case ")":
                case "]":
                case "}": {
                    let opener = context;
                    while (opener.prev && opener.close !== ch)
                        opener = opener.prev;
                    if (!opener.prev) return null;
                    state.context =
                        opener.role === "params"
                            ? { ...opener.prev, visible: opener.vars }
                            : opener.prev;
                    state.last =
                        ch === ")" && opener.role && opener.role !== "params"
                            ? opener.role
                            : ch;
                    return null;
                }

                case ".":
                    state.last = /^(?:ident|value|[)\]}])$/.test(last)
                        ? "memberDot"
                        : "literalDot";
                    return null;

                case ":":
                    state.last = /^(?:break|continue)$/.test(last)
                        ? "labelColon"
                        : ch;
                    return null;

                case ",":
                case ";":
                    if (!state.capture)
                        state.context = { ...context, visible: context.vars };
                    state.last = ch;
                    return null;

                default:
                    return "error";
            }
        },

        indent({ context, last }, textAfter) {
            if (
                context.close &&
                (textAfter.startsWith(context.close) ||
                    textAfter.startsWith(","))
            )
                return context.indented;
            return (
                context.indented +
                (context.close ? indentUnit : 0) +
                (context.close !== ")" &&
                context.close !== "]" &&
                !/^[;{},]$/.test(last) &&
                !/^(?:[;{)\]}]|else\b)/.test(textAfter)
                    ? indentUnit
                    : 0)
            );
        },

        electricInput: /^\s*[)\]}]$/,
        closeBrackets: "()[]{}''\"\"",
        lineComment: "//",
        fold: "brace",
    };
});

CodeMirror.registerHelper("hintWords", "zig", [
    ...KEYWORDS,
    ...ATOMS,
    ...TYPES,
    ..."i8 i16 i32 i64 i128 u8 u16 u32 u64 u128".split(" "),
]);

CodeMirror.defineMIME("text/x-zig", "zig");
