import { test } from "bun:test";
import assert from "node:assert/strict";
// The regular build of CodeMirror needs a DOM, this one does not.
import CodeMirror from "codemirror/addon/runmode/runmode.node.js";
import { registerZigMode } from "../src/mode";

registerZigMode(CodeMirror);

// Lists tokens as "text:style", leaving out whitespace.
function tokens(code: string): string[] {
    const out: string[] = [];
    CodeMirror.runMode(code, "zig", (text, style) => {
        if (text.trim()) out.push(style ? `${text}:${style}` : text);
    });
    return out;
}

function styleOf(code: string, text: string): string | null {
    const found = tokens(code).find(
        (t) => t === text || t.startsWith(text + ":"),
    );
    assert.ok(found, `no token ${text} in ${code}`);
    return found.slice(text.length + 1) || null;
}

function styles(cases: [code: string, text: string, style: string][]) {
    for (const [code, text, style] of cases)
        assert.equal(styleOf(code, text), style, `${text} in ${code}`);
}

// Strips all indentation, reindents every line and expects the original back.
function indents(code: string) {
    const mode = CodeMirror.getMode({ indentUnit: 4 }, "zig");
    const state = CodeMirror.startState(mode);
    const result = code.split("\n").map((original) => {
        const text = original.trim();
        const line = text
            ? " ".repeat(mode.indent(state, text, text)) + text
            : "";
        const stream = new CodeMirror.StringStream(line, 4);
        while (!stream.eol()) {
            mode.token(stream, state);
            assert.ok(stream.pos > stream.start, "token must advance");
            stream.start = stream.pos;
        }
        return line;
    });
    assert.equal(result.join("\n"), code);
}

test("numbers", () => {
    for (const n of [
        "0",
        "42",
        "1_000_000",
        "0xFF_ff",
        "0o755",
        "0b1010_0101",
        "3.14",
        "1e10",
        "1.5e-3",
        "0x1.8p3",
        "0x10p-2",
    ])
        assert.deepEqual(tokens(n), [`${n}:number`]);
    for (const n of ["0b12", "0o8", "0xZZ", "12abc"])
        assert.deepEqual(tokens(n), [`${n}:error`]);
});

test("ranges are not floats", () => {
    assert.deepEqual(tokens("0..5"), ["0:number", "..:operator", "5:number"]);
    assert.deepEqual(tokens("0...9"), ["0:number", "...:operator", "9:number"]);
});

test("strings and escapes", () => {
    assert.deepEqual(tokens('"a\\n\\x41\\u{1F600}b"'), [
        '"a:string',
        "\\n:string-2",
        "\\x41:string-2",
        "\\u{1F600}:string-2",
        'b":string',
    ]);
    assert.deepEqual(tokens("'\\''"), ["':string", "\\':string-2", "':string"]);
    assert.equal(styleOf('"\\q"', "\\q"), "string error");
    assert.deepEqual(tokens('"\\\\" x'), [
        '":string',
        "\\\\:string-2",
        '":string',
        "x:variable",
    ]);
});

test("unclosed strings end with their line", () => {
    for (const s of ['"abc', '"abc\\', "'", '"'])
        assert.equal(styleOf(s + "\nconst x", "const"), "keyword");
});

test("multiline strings", () => {
    assert.deepEqual(tokens('const s =\n    \\\\if "x" // isn\'t\n;'), [
        "const:keyword",
        "s:def",
        "=:operator",
        '\\\\if "x" // isn\'t:string',
        ";",
    ]);
});

test("comments", () => {
    assert.deepEqual(tokens("// a"), ["// a:comment"]);
    assert.deepEqual(tokens("//// a"), ["//// a:comment"]);
    assert.deepEqual(tokens("/// a"), ["/// a:comment doc"]);
    assert.deepEqual(tokens("//! a"), ["//! a:comment doc"]);
    assert.equal(styleOf("a *// note", "// note"), "comment");
});

test("operators", () => {
    for (const op of [
        "+",
        "+=",
        "+%",
        "+%=",
        "+|",
        "+|=",
        "-%",
        "-|=",
        "*%",
        "*|",
        "**",
        "++",
        "||",
        "<<",
        "<<=",
        "<<|",
        "<<|=",
        ">>",
        ">>=",
        "==",
        "!=",
        "<=",
        ">=",
        "=>",
        "->",
        "&",
        "^=",
        "~",
        "?",
        "!",
        "/",
        "%",
    ])
        assert.deepEqual(tokens(`a ${op} b`), [
            "a:variable",
            `${op}:operator`,
            "b:variable",
        ]);
    assert.equal(styleOf("p.*", ".*"), "operator");
    assert.equal(styleOf("p.?", ".?"), "operator");
});

test("types", () => {
    for (const t of [
        "u8",
        "i32",
        "u7",
        "u0",
        "i65535",
        "usize",
        "f80",
        "c_int",
        "c_ushort",
        "bool",
        "void",
        "anytype",
        "anyopaque",
        "type",
        "Allocator",
        "T",
    ])
        styles([[`x = ${t};`, t, "type"]]);
    for (const t of ["u08", "u", "i123456", "SDL_INIT", "ABC", "foo"])
        styles([[`x = ${t};`, t, "variable"]]);
    // Not to be confused with Object.prototype members
    styles([["x = constructor;", "constructor", "variable"]]);
});

test("declarations", () => {
    styles([
        ["const foo = 1;", "foo", "def"],
        ["pub const Foo = struct {};", "Foo", "def"],
        ["threadlocal var x: u8 = 0;", "x", "def"],
        ["const a, var b = c;", "b", "def"],
        ["pub fn main() !void {}", "main", "def"],
        ["fn f(comptime T: type, x: T) void {}", "T", "def"],
        ["fn f(comptime T: type, x: T) void {}", "x", "def"],
        ["test foo {}", "foo", "def"],
        ['const @"my var" = 1;', '@"my var"', "def"],
        ['x = @"my var";', '@"my var"', "variable"],
    ]);
});

test("const in pointer types does not declare anything", () => {
    styles([
        ["x: *const foo", "foo", "variable"],
        ["x: []const u8", "u8", "type"],
        ["x: [*:0]const u8", "u8", "type"],
        ["x: *align(4) const u8", "u8", "type"],
        ["x: *volatile const u8", "u8", "type"],
    ]);
});

test("member access and literals", () => {
    styles([
        ["a.b", "b", "property"],
        ["a.type", "type", "property"],
        ["std.mem.Allocator", "Allocator", "type"],
        ["@This().Foo", "Foo", "type"],
        ["x = .Foo;", "Foo", "property"],
        [".{ .name = 1 }", "name", "property"],
        ["return error.OutOfMemory;", "OutOfMemory", "property"],
        ["if (a) .Foo else .Bar", "Foo", "property"],
        ["break :blk .Foo;", "Foo", "property"],
        ['a.@"b c"', '@"b c"', "property"],
        ['@import("std")', "@import", "builtin"],
    ]);
});

test("container fields", () => {
    styles([
        ["struct { a: u8, b: u8 }", "b", "property"],
        ["packed struct(u8) { a: u8 }", "a", "property"],
        ["struct { u32, foo }", "u32", "type"],
        ["struct { u32, foo }", "foo", "variable"],
        ["enum(u8) { red, green = 2 }", "green", "property"],
        ["union(enum) { a: u8, none }", "none", "property"],
        ["error{ Foo, Bar }", "Bar", "property"],
        ["enum { a, fn f() void { b; } }", "b", "variable"],
        ["fn f() error{A}!void { b; }", "b", "variable"],
    ]);
});

test("captures", () => {
    styles([
        ["if (a) |b| {}", "b", "def"],
        ["for (a, 0..) |*b, i| {}", "i", "def"],
        ["while (a) |b| : (c) {}", "b", "def"],
        ["a catch |err| b", "err", "def"],
        ["a catch |err| b", "b", "variable"],
        ["errdefer |err| b;", "err", "def"],
        [".x => |y| y", "y", "def"],
        ["(a) | b | c", "b", "variable"],
        ["x = a | b | c;", "b", "variable"],
    ]);
});

test("labels", () => {
    styles([
        ["blk: { x; }", "blk", "tag"],
        ["outer: while (true) {}", "outer", "tag"],
        ["sw: switch (x) {}", "sw", "tag"],
        ["break :blk x;", "blk", "tag"],
        ["break :blk x;", "x", "variable"],
        ["continue :outer;", "outer", "tag"],
    ]);
});

test("invalid characters", () => {
    assert.deepEqual(tokens("#"), ["#:error"]);
    assert.deepEqual(tokens("\\"), ["\\:error"]);
});

test("the MIME type resolves to the mode", () => {
    assert.equal(CodeMirror.getMode({}, "text/x-zig").name, "zig");
});

test("indentation", () => {
    indents(`const std = @import("std");

const Color = enum(u8) {
    red,
    green = 2,

    pub fn next(self: Color) Color {
        return switch (self) {
            .red => .green,
            .green => blk: {
                break :blk .red;
            },
        };
    }
};

const text =
    \\\\first {
    \\\\second
;

fn add(
    a: u32,
    b: u32,
) u32 {
    const sum = a +
        b;
    // Comment
    if (sum > 3) {
        foo(.{
            .a = 1,
            .b = .{ 1, 2 },
        }, .{
            .c = 1,
        });
        print(
            \\\\{d}
        , .{sum});
    } else if (sum == 1)
        bar()
    else
        baz();

    const value = if (sum == 2)
        1
    else
        2;
    return value;
}`);
});

test("indentation survives unbalanced brackets", () => {
    indents("}\n)\nfn f() void {\n    a(]);\n}\nb;");
});
