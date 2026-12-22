// @types/codemirror does not cover the Node version of runmode.
declare module "codemirror/addon/runmode/runmode.node.js" {
    import CodeMirror from "codemirror";

    interface TestStream extends CodeMirror.StringStream {
        start: number;
    }

    const runmode: Pick<
        typeof CodeMirror,
        "defineMode" | "defineMIME" | "registerHelper"
    > & {
        StringStream: new (line: string, tabSize?: number) => TestStream;
        getMode(
            config: CodeMirror.EditorConfiguration,
            mode: string,
        ): Required<CodeMirror.Mode<unknown>>;
        startState(mode: CodeMirror.Mode<unknown>): unknown;
        runMode(
            code: string,
            mode: string,
            callback: (text: string, style: string | null) => void,
        ): void;
    };
    export default runmode;
}
