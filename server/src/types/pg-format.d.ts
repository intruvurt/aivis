declare module 'pg-format' {
    function format(fmt: string, ...args: any[]): string;
    namespace format {
        function ident(input: string): string;
    }
    export = format;
}
