// CodeMirror 5 mode for Zig (https://ziglang.org)
// Distributed under the MIT license, see LICENSE.

(function (mod) {
    if (typeof exports == "object" && typeof module == "object")
        mod(require("codemirror")); // CommonJS and bundlers
    else if (typeof define == "function" && define.amd)
        define(["codemirror"], mod); // AMD
    else mod(CodeMirror); // Plain <script> tag
})(function (CodeMirror) {
    "use strict";

    function wordSet(str) {
        var set = Object.create(null);
        str.split(" ").forEach(function (word) {
            set[word] = true;
        });
        return set;
    }

    // async, await and usingnamespace were removed from recent Zig versions,
    // but are kept so that older code still highlights.
    var keywords = wordSet(
        "addrspace align allowzero and anyframe asm async await break " +
            "callconv catch comptime const continue defer else enum errdefer " +
            "error export extern fn for if inline linksection noalias noinline " +
            "nosuspend opaque or orelse packed pub resume return struct " +
            "suspend switch test threadlocal try union unreachable " +
            "usingnamespace var volatile while"
    );

    var atoms = wordSet("true false null undefined");

    // Sized integers (u8, i32, u7, ...) are matched by sizedInt instead.
    var types = wordSet(
        "isize usize f16 f32 f64 f80 f128 c_char c_short c_ushort c_int " +
            "c_uint c_long c_ulong c_longlong c_ulonglong c_longdouble bool " +
            "void noreturn type anyerror anyopaque anytype comptime_int " +
            "comptime_float"
    );
    var sizedInt = /^[iu](?:0|[1-9]\d{0,4})$/;

    // By convention, Zig types are TitleCase. All-caps names are left alone,
    // since those are usually constants from C headers.
    var typeName = /^[A-Z](?:[A-Za-z0-9]*[a-z][A-Za-z0-9]*)?$/;

    var number =
        /^(?:0x[\da-fA-F][\da-fA-F_]*(?:\.[\da-fA-F][\da-fA-F_]*)?(?:[pP][+\-]?\d[\d_]*)?|0o[0-7][0-7_]*|0b[01][01_]*|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+\-]?\d[\d_]*)?)/;

    // Longest match first.
    var operator =
        /^(?:<<\|=|<<=|<<\||<<|>>=|>>|[+\-*][%|]=|[+\-*][%|]|\.\.\.|\.\.|\.\*|\.\?|\*\*|\+\+|\|\||->|=>|[=!<>+\-*\/%&|^]=|[=!<>+\-*\/%&|^~?])/;

    var escape = /^\\(?:[nrt\\'"]|x[\da-fA-F]{2}|u\{[\da-fA-F]+\})/;

    var capture =
        /^\s*\*?\s*[A-Za-z_]\w*\s*(?:,\s*\*?\s*[A-Za-z_]\w*\s*)*,?\s*\|(?!\|)/;
    var fieldAhead = /^\s*:/;
    var labelAhead = /^\s*:\s*(?:\{|(?:inline|while|for|switch)\b)/;

    var closing = { "(": ")", "[": "]", "{": "}" };

    // state.prev describes the last significant token. It holds the text of
    // keywords, operators and punctuation, or one of these:
    //   "ident", "value"  something that can end an expression
    //   "decl"            const/var that starts a declaration
    //   "fn name"         the name in a function declaration
    //   "control)"        the end of an if/while/for/switch condition
    //   "container"       struct/enum/..., including a (tag type) after it
    //   "access."         a dot that follows an expression
    //   "literal."        a dot that starts .field or .enum_literal
    //   "label:"          the colon in break :label

    // Tokens after which `const` is part of a pointer type.
    var beforeConstQualifier = wordSet("* ** ] ) allowzero volatile");
    var beforeCapture = wordSet("control) else catch errdefer =>");
    var endsExpression = wordSet("ident value ) ] }");
    var endsStatement = wordSet("; { } ,");
    var controlKeyword = wordSet("if while for switch");
    var beforeField = wordSet("{ } , ; comptime");

    function pushContext(stream, state, open) {
        var role = null;
        if (open == "(") {
            if (state.prev == "fn" || state.prev == "fn name") role = "params";
            else if (state.prev in controlKeyword) role = "control";
            else if (state.prev == "container") role = "container args";
        } else if (open == "{" && state.prev == "container") {
            role = state.container == "struct" ? "struct" : "container";
        }
        // Contexts are shared between copied states, so never mutate them.
        state.context = {
            open: open,
            role: role,
            container: state.container,
            indented: stream.indentation(),
            parent: state.context,
        };
        state.prev = open;
    }

    function popContext(state, close) {
        var context = state.context;
        while (context && closing[context.open] != close)
            context = context.parent;
        if (!context) return; // Unbalanced, ignore it
        state.prev = close;
        state.context = context.parent;
        if (context.role == "control") {
            state.prev = "control)";
        } else if (context.role == "container args") {
            state.prev = "container";
            state.container = context.container;
        }
    }

    function tokenKeyword(state, word) {
        if (word == "var") {
            state.prev = "decl";
        } else if (word == "const") {
            state.prev = state.prev in beforeConstQualifier ? "const" : "decl";
        } else if (/^(?:struct|enum|union|opaque|error)$/.test(word)) {
            state.prev = "container";
            state.container = word;
        } else {
            state.prev = word;
        }
        return "keyword";
    }

    function tokenIdentifier(stream, state, word, quoted) {
        var prev = state.prev;
        var role = state.context && state.context.role;

        if (!quoted && word in keywords) return tokenKeyword(state, word);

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
            prev in beforeField &&
            (role == "container" ||
                (role == "struct" && stream.match(fieldAhead, false)))
        )
            return "property";
        if (stream.match(labelAhead, false)) return "tag";
        if (quoted) return "variable";

        if (word in atoms) return "atom";
        if (word in types || sizedInt.test(word) || typeName.test(word))
            return "type";
        return "variable";
    }

    function tokenBase(stream, state) {
        // Comments do not touch state.prev, they can appear anywhere.
        if (stream.match("//")) {
            var doc = stream.match(/^(?:!|\/(?!\/))/);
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
            return tokenIdentifier(stream, state, stream.current(), true);

        if (stream.match(/^@\w*/)) {
            state.prev = "ident";
            return "builtin";
        }

        if (stream.match(/^[A-Za-z_]\w*/))
            return tokenIdentifier(stream, state, stream.current(), false);

        if (stream.match(/^\d/, false)) {
            var valid = stream.match(number);
            // Leftover characters mean a malformed literal, such as 0b12.
            if (stream.eatWhile(/\w/)) valid = false;
            state.prev = "value";
            return valid ? "number" : "error";
        }

        var prev = state.prev;

        if (stream.peek() == "|") {
            if (state.capture) {
                stream.next();
                state.capture = false;
                state.prev = "capture";
                return "operator";
            }
            if (prev in beforeCapture) {
                stream.next();
                if (stream.match(capture, false)) {
                    state.capture = true;
                    state.prev = "|";
                    return "operator";
                }
                stream.backUp(1);
            }
        }

        if (stream.match(operator)) {
            var op = stream.current();
            state.prev = op == ".*" || op == ".?" ? "value" : op;
            return "operator";
        }

        var ch = stream.next();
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
                state.prev = prev in endsExpression ? "access." : "literal.";
                return null;
            case ":":
                state.prev =
                    prev == "break" || prev == "continue" ? "label:" : ch;
                return null;
            case ",":
            case ";":
                state.prev = ch;
                return null;
        }
        return "error";
    }

    // Reads part of a "string" or 'c', giving escapes a token of their own.
    function tokenString(stream, state) {
        var style = "string";
        if (stream.peek() == "\\" && stream.current() == "") {
            if (stream.match(escape)) {
                style = "string-2";
            } else {
                stream.next();
                stream.next();
                style = "string error";
            }
        } else {
            var ch;
            while ((ch = stream.peek()) != null && ch != "\\") {
                stream.next();
                if (ch == state.quote) {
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

    CodeMirror.defineMode("zig", function (config) {
        return {
            startState: function () {
                return {
                    prev: ";",
                    context: null,
                    container: null, // Keyword behind a "container" prev
                    capture: false, // Inside of |a, *b|
                    quote: null, // Delimiter of the open string
                };
            },

            token: function (stream, state) {
                if (stream.sol()) state.capture = false;
                if (state.quote) return tokenString(stream, state);
                if (stream.eatSpace()) return null;
                return tokenBase(stream, state);
            },

            indent: function (state, textAfter) {
                var context = state.context;
                var first = textAfter.charAt(0);
                // zig fmt also dedents a comma that follows a multiline string.
                if (
                    context &&
                    (first == closing[context.open] || first == ",")
                )
                    return context.indented;

                var indent = context ? context.indented + config.indentUnit : 0;
                var inBlock = !context || context.open == "{";
                if (
                    inBlock &&
                    !(state.prev in endsStatement) &&
                    !/^(?:[;{)\]}]|else\b)/.test(textAfter)
                )
                    indent += config.indentUnit; // Unfinished statement
                return indent;
            },

            electricInput: /^\s*[)\]}]$/,
            closeBrackets: "()[]{}''\"\"",
            lineComment: "//",
            fold: "brace",
        };
    });

    CodeMirror.registerHelper(
        "hintWords",
        "zig",
        Object.keys(keywords).concat(
            Object.keys(atoms),
            Object.keys(types),
            "i8 i16 i32 i64 i128 u8 u16 u32 u64 u128".split(" ")
        )
    );

    CodeMirror.defineMIME("text/x-zig", "zig");
});
