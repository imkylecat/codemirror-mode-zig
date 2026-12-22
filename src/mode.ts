// CodeMirror 5 mode for Zig (https://ziglang.org)

import type { EditorConfiguration, Mode, StringStream } from "codemirror";

type OpenBracket = "(" | "[" | "{";

type ContainerKeyword = "struct" | "enum" | "union" | "opaque" | "error";

/** What a bracket is used for, null if it does not matter. */
type Role =
    | "params" // Function parameters
    | "control" // Condition of an if, while, for or switch
    | "container args" // Tag or backing type, such as enum(u8)
    | "struct" // Body of a struct
    | "container" // Body of any other container
    | null;

/** Contexts are shared between copied states, so they are never mutated. */
interface Context {
    readonly open: OpenBracket;
    readonly role: Role;
    readonly container: ContainerKeyword | null;
    /** Indentation of the line with the opening bracket. */
    readonly indented: number;
    readonly parent: Context | null;
}

interface State {
    /**
     * The last significant token. Holds the text of keywords, operators and
     * punctuation, or one of these:
     *
     * - `ident`, `value`: something that can end an expression
     * - `decl`: const or var that starts a declaration
     * - `fn name`: the name in a function declaration
     * - `control)`: the end of an if/while/for/switch condition
     * - `container`: struct/enum/..., including a (tag type) after it
     * - `access.`: a dot that follows an expression
     * - `literal.`: a dot that starts .field or .enum_literal
     * - `label:`, `label`: the colon and name in break :name
     * - `capture`: the end of |a, *b|
     */
    prev: string;
    context: Context | null;
    /** The keyword behind a `container` token. */
    container: ContainerKeyword | null;
    /** Whether the position is inside of |a, *b|. */
    capture: boolean;
    /** Delimiter of the string that is being read. */
    quote: string | null;
}

/** Mode properties for addons that @types/codemirror does not know. */
interface ZigMode extends Mode<State> {
    electricInput: RegExp;
    closeBrackets: string;
    fold: string;
}

const wordSet = (words: string): ReadonlySet<string> =>
    new Set(words.split(" "));

// async, await and usingnamespace were removed from recent Zig versions, but
// are kept so that older code still highlights.
const keywords = wordSet(
    "addrspace align allowzero and anyframe asm async await break callconv " +
        "catch comptime const continue defer else enum errdefer error export " +
        "extern fn for if inline linksection noalias noinline nosuspend " +
        "opaque or orelse packed pub resume return struct suspend switch " +
        "test threadlocal try union unreachable usingnamespace var volatile " +
        "while",
);

const atoms = wordSet("true false null undefined");

// Sized integers (u8, i32, u7, ...) are matched by sizedInt instead.
const types = wordSet(
    "isize usize f16 f32 f64 f80 f128 c_char c_short c_ushort c_int c_uint " +
        "c_long c_ulong c_longlong c_ulonglong c_longdouble bool void " +
        "noreturn type anyerror anyopaque anytype comptime_int comptime_float",
);
const sizedInt = /^[iu](?:0|[1-9]\d{0,4})$/;

// By convention, Zig types are TitleCase. All-caps names are left alone, since
// those are usually constants from C headers.
const typeName = /^[A-Z](?:[A-Za-z0-9]*[a-z][A-Za-z0-9]*)?$/;

const number =
    /^(?:0x[\da-fA-F][\da-fA-F_]*(?:\.[\da-fA-F][\da-fA-F_]*)?(?:[pP][+\-]?\d[\d_]*)?|0o[0-7][0-7_]*|0b[01][01_]*|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+\-]?\d[\d_]*)?)/;

// Longest match first.
const operator =
    /^(?:<<\|=|<<=|<<\||<<|>>=|>>|[+\-*][%|]=|[+\-*][%|]|\.\.\.|\.\.|\.\*|\.\?|\*\*|\+\+|\|\||->|=>|[=!<>+\-*\/%&|^]=|[=!<>+\-*\/%&|^~?])/;

const escape = /^\\(?:[nrt\\'"]|x[\da-fA-F]{2}|u\{[\da-fA-F]+\})/;

const capture =
    /^\s*\*?\s*[A-Za-z_]\w*\s*(?:,\s*\*?\s*[A-Za-z_]\w*\s*)*,?\s*\|(?!\|)/;
const fieldAhead = /^\s*:/;
const labelAhead = /^\s*:\s*(?:\{|(?:inline|while|for|switch)\b)/;

const closing: Record<OpenBracket, string> = { "(": ")", "[": "]", "{": "}" };

// Sets of State.prev values.
// After these, `const` is part of a pointer type.
const beforeConstQualifier = wordSet("* ** ] ) allowzero volatile");
const beforeCapture = wordSet("control) else catch errdefer =>");
const beforeField = wordSet("{ } , ; comptime");
const endsExpression = wordSet("ident value ) ] }");
const endsStatement = wordSet("; { } ,");
const controlKeywords = wordSet("if while for switch");

function isContainerKeyword(word: string): word is ContainerKeyword {
    return /^(?:struct|enum|union|opaque|error)$/.test(word);
}

function bracketRole(state: State, open: OpenBracket): Role {
    const { prev } = state;
    if (open == "(") {
        if (prev == "fn" || prev == "fn name") return "params";
        if (controlKeywords.has(prev)) return "control";
        if (prev == "container") return "container args";
    } else if (open == "{" && prev == "container") {
        return state.container == "struct" ? "struct" : "container";
    }
    return null;
}

function pushContext(stream: StringStream, state: State, open: OpenBracket) {
    state.context = {
        open,
        role: bracketRole(state, open),
        container: state.container,
        indented: stream.indentation(),
        parent: state.context,
    };
    state.prev = open;
}

function popContext(state: State, close: string) {
    let context = state.context;
    while (context && closing[context.open] != close) context = context.parent;
    if (!context) return; // Unbalanced, ignore it

    state.context = context.parent;
    if (context.role == "control") {
        state.prev = "control)";
    } else if (context.role == "container args") {
        state.prev = "container";
        state.container = context.container;
    } else {
        state.prev = close;
    }
}

function tokenKeyword(state: State, word: string): string {
    if (word == "var") {
        state.prev = "decl";
    } else if (word == "const") {
        state.prev = beforeConstQualifier.has(state.prev) ? "const" : "decl";
    } else if (isContainerKeyword(word)) {
        state.prev = "container";
        state.container = word;
    } else {
        state.prev = word;
    }
    return "keyword";
}

function tokenIdentifier(
    stream: StringStream,
    state: State,
    quoted: boolean,
): string {
    const word = stream.current();
    if (!quoted && keywords.has(word)) return tokenKeyword(state, word);

    const { prev } = state;
    const role = state.context && state.context.role;

    state.prev = "ident";
    if (prev == "fn") {
        state.prev = "fn name";
        return "def";
    }
    if (prev == "decl" || prev == "test" || state.capture) return "def";
    if (prev == "literal.") return "property";
    if (prev == "access.")
        return !quoted && typeName.test(word) ? "type" : "property";
    if (prev == "label:") {
        // Not "ident", the dot in `break :label .foo` starts a literal.
        state.prev = "label";
        return "tag";
    }
    if (role == "params" && stream.match(fieldAhead, false)) return "def";
    if (
        beforeField.has(prev) &&
        (role == "container" ||
            (role == "struct" && stream.match(fieldAhead, false)))
    )
        return "property";
    if (stream.match(labelAhead, false)) return "tag";
    if (quoted) return "variable";

    if (atoms.has(word)) return "atom";
    if (types.has(word) || sizedInt.test(word) || typeName.test(word))
        return "type";
    return "variable";
}

/** Reads part of a "string" or 'c', with escapes as tokens of their own. */
function tokenString(stream: StringStream, state: State): string {
    let style = "string";
    if (stream.peek() == "\\" && stream.current() == "") {
        if (stream.match(escape)) {
            style = "string-2";
        } else {
            stream.next();
            stream.next();
            style = "string error";
        }
    } else {
        while (!stream.eol() && stream.peek() != "\\") {
            if (stream.next() == state.quote) {
                state.quote = null;
                break;
            }
        }
    }
    // These never span lines, so an unclosed one must not leak.
    if (stream.eol()) state.quote = null;
    if (!state.quote) state.prev = "value";
    return style;
}

/** Reads the | around a capture, but not one that is an operator. */
function eatCapturePipe(stream: StringStream, state: State): boolean {
    if (stream.peek() != "|") return false;
    if (state.capture) {
        stream.next();
        state.capture = false;
        state.prev = "capture";
        return true;
    }
    if (!beforeCapture.has(state.prev)) return false;
    stream.next();
    if (stream.match(capture, false)) {
        state.capture = true;
        state.prev = "|";
        return true;
    }
    stream.backUp(1);
    return false;
}

function tokenBase(stream: StringStream, state: State): string | null {
    // Comments do not touch state.prev, they can appear anywhere.
    if (stream.match("//")) {
        const doc = stream.match(/^(?:!|\/(?!\/))/);
        stream.skipToEnd();
        return doc ? "comment doc" : "comment";
    }

    // Multiline string line, always runs until the end of the line.
    if (stream.match("\\\\")) {
        stream.skipToEnd();
        state.prev = "value";
        return "string";
    }

    if (stream.match(/^@"(?:[^"\\]|\\.)*"?/))
        return tokenIdentifier(stream, state, true);

    if (stream.match(/^@\w*/)) {
        state.prev = "ident";
        return "builtin";
    }

    if (stream.match(/^[A-Za-z_]\w*/))
        return tokenIdentifier(stream, state, false);

    if (stream.match(/^\d/, false)) {
        const valid = stream.match(number);
        // Leftover characters mean a malformed literal, such as 0b12.
        const leftover = stream.eatWhile(/\w/);
        state.prev = "value";
        return valid && !leftover ? "number" : "error";
    }

    if (eatCapturePipe(stream, state)) return "operator";

    if (stream.match(operator)) {
        const op = stream.current();
        state.prev = op == ".*" || op == ".?" ? "value" : op;
        return "operator";
    }

    const { prev } = state;
    const ch = stream.next();
    switch (ch) {
        case '"':
        case "'":
            state.quote = ch;
            return tokenString(stream, state);
        case "(":
        case "[":
        case "{":
            pushContext(stream, state, ch);
            return "bracket";
        case ")":
        case "]":
        case "}":
            popContext(state, ch);
            return "bracket";
        case ".":
            state.prev = endsExpression.has(prev) ? "access." : "literal.";
            return null;
        case ":":
            state.prev = prev == "break" || prev == "continue" ? "label:" : ch;
            return null;
        case ",":
        case ";":
            state.prev = ch;
            return null;
    }
    return "error";
}

function zigMode(config: EditorConfiguration): ZigMode {
    // CodeMirror fills this in, unless the mode is used without an editor.
    const { indentUnit = 4 } = config;

    return {
        startState: () => ({
            prev: ";",
            context: null,
            container: null,
            capture: false,
            quote: null,
        }),

        token(stream, state) {
            if (stream.sol()) state.capture = false;
            if (state.quote) return tokenString(stream, state);
            if (stream.eatSpace()) return null;
            return tokenBase(stream, state);
        },

        indent(state, textAfter) {
            const { context } = state;
            const first = textAfter.charAt(0);
            // zig fmt also dedents a comma that follows a multiline string.
            if (context && (first == closing[context.open] || first == ","))
                return context.indented;

            const indent = context ? context.indented + indentUnit : 0;
            const inBlock = !context || context.open == "{";
            const unfinished =
                inBlock &&
                !endsStatement.has(state.prev) &&
                !/^(?:[;{)\]}]|else\b)/.test(textAfter);
            return unfinished ? indent + indentUnit : indent;
        },

        electricInput: /^\s*[)\]}]$/,
        closeBrackets: "()[]{}''\"\"",
        lineComment: "//",
        fold: "brace",
    };
}

const hintWords = [
    ...keywords,
    ...atoms,
    ...types,
    ..."i8 i16 i32 i64 i128 u8 u16 u32 u64 u128".split(" "),
];

/** Adds the mode to a CodeMirror instance. */
export function registerZigMode(
    cm: Pick<typeof CodeMirror, "defineMode" | "defineMIME" | "registerHelper">,
): void {
    cm.defineMode("zig", zigMode);
    cm.defineMIME("text/x-zig", "zig");
    cm.registerHelper("hintWords", "zig", hintWords);
}
