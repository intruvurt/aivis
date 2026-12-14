/* eslint-disable @typescript-eslint/no-explicit-any */
import { readFileSync } from 'fs';

export class JSONParseError extends Error {
    pos: number;
    line: number;
    col: number;
    constructor(message: string, pos: number, line: number, col: number) {
        super(`${message} at ${line}:${col} (pos ${pos})`);
        this.name = 'JSONParseError';
        this.pos = pos;
        this.line = line;
        this.col = col;
    }
}

export type ParseOptions = {
    maxSize?: number; // max characters
    maxDepth?: number;
    source?: string; // optional source id to attach in diagnostics
};

function locationFrom(input: string, pos: number) {
    const slice = input.slice(0, pos);
    const lines = slice.split(/\r\n|[\n\r]/);
    const line = lines.length;
    const col = lines[lines.length - 1].length + 1;
    return { line, col };
}

// Lightweight lexer + recursive descent parser tuned for ingestion boundary.
export function parseJSON(input: string, opts: ParseOptions = {}): any {
    const MAX_JSON_SIZE = opts.maxSize ?? 10 * 1024 * 1024; // 10MB
    if (input.length > MAX_JSON_SIZE) throw new Error('JSON payload too large');

    const tokens: Array<any> = [];
    let i = 0;
    const len = input.length;

    const throwAt = (msg: string, pos = i): never => {
        const { line, col } = locationFrom(input, pos);
        throw new JSONParseError(msg, pos, line, col);
    };

    const isDigit = (ch: string) => ch >= '0' && ch <= '9';

    while (i < len) {
        const ch = input[i];
        if (/\s/.test(ch)) { i++; continue; }
        if ('{}[],:'.includes(ch)) {
            tokens.push({ type: 'PUNCT', value: ch, pos: i }); i++; continue;
        }
        if (ch === '"') {
            let j = i + 1;
            let out = '';
            let closed = false;
            while (j < len) {
                const c = input[j];
                if (c === '"') {
                    tokens.push({ type: 'STRING', value: out, pos: i }); i = j + 1; closed = true; break;
                }
                if (c === '\\') {
                    j++;
                    if (j >= len) throwAt('Unterminated escape in string');
                    const esc = input[j];
                    if (esc === 'u') {
                        const hex = input.slice(j + 1, j + 5);
                        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throwAt('Invalid \\u escape');
                        const code = parseInt(hex, 16);
                        if (code >= 0xD800 && code <= 0xDBFF) {
                            const nextSeqStart = j + 5;
                            if (input[nextSeqStart] === '\\' && input[nextSeqStart + 1] === 'u') {
                                const lowHex = input.slice(nextSeqStart + 2, nextSeqStart + 6);
                                if (/^[0-9a-fA-F]{4}$/.test(lowHex)) {
                                    const low = parseInt(lowHex, 16);
                                    if (low >= 0xDC00 && low <= 0xDFFF) {
                                        const codepoint = ((code - 0xD800) << 10) + (low - 0xDC00) + 0x10000;
                                        out += String.fromCodePoint(codepoint);
                                        j = nextSeqStart + 6;
                                        continue;
                                    }
                                }
                            }
                            throwAt('Invalid or unpaired high surrogate in \\u escape', j);
                        }
                        out += String.fromCodePoint(code);
                        j += 5;
                        continue;
                    }
                    const map: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
                    if (!(esc in map)) throwAt('Invalid string escape');
                    out += map[esc];
                    j++; continue;
                }
                if (c <= '\u001F') throwAt('Invalid control character in string');
                out += c;
                j++;
            }
            // Without this, an unterminated string left i unchanged and the
            // outer loop re-lexed the same string forever (hung the process).
            if (!closed) throwAt('Unterminated string', i);
            continue;
        }
        if (ch === '-' || isDigit(ch)) {
            let j = i;
            if (input[j] === '-') j++;
            if (input[j] === '0') {
                if (isDigit(input[j + 1])) throwAt('Leading zero not allowed in number', j + 1);
                j++;
            } else {
                if (!isDigit(input[j])) throwAt('Invalid number');
                while (isDigit(input[j])) j++;
            }
            if (input[j] === '.') {
                j++;
                if (!isDigit(input[j])) throwAt('Invalid fractional part');
                while (isDigit(input[j])) j++;
            }
            if (input[j] === 'e' || input[j] === 'E') {
                j++;
                if (input[j] === '+' || input[j] === '-') j++;
                if (!isDigit(input[j])) throwAt('Invalid exponent');
                while (isDigit(input[j])) j++;
            }
            const raw = input.slice(i, j);
            const num = Number(raw);
            if (!Number.isFinite(num)) throwAt('Number out of range');
            tokens.push({ type: 'NUMBER', value: num, raw, pos: i });
            i = j; continue;
        }
        if (input.startsWith('true', i)) { tokens.push({ type: 'BOOLEAN', value: true, pos: i }); i += 4; continue; }
        if (input.startsWith('false', i)) { tokens.push({ type: 'BOOLEAN', value: false, pos: i }); i += 5; continue; }
        if (input.startsWith('null', i)) { tokens.push({ type: 'NULL', value: null, pos: i }); i += 4; continue; }
        throwAt(`Unexpected character '${ch}'`);
    }
    tokens.push({ type: 'EOF', pos: i });

    // Parser
    let cur = 0;
    const maxDepth = opts.maxDepth ?? 1000;

    const throwAtToken = (msg: string, token = tokens[cur]) => {
        const pos = token && token.pos != null ? token.pos : input.length;
        const { line, col } = locationFrom(input, pos);
        throw new JSONParseError(msg, pos, line, col);
    };

    const expect = (type: string, value?: string) => {
        const t = tokens[cur];
        if (!t) throwAtToken(`Unexpected end, expected ${type}`);
        if (t.type !== type) throwAtToken(`Expected ${type} but got ${t.type}`, t);
        if (value != null && t.value !== value) throwAtToken(`Expected token value ${value}`, t);
        cur++;
        return t;
    };

    const peek = () => tokens[cur];

    function parseValue(depth: number): any {
        if (depth > maxDepth) throwAtToken('Maximum JSON depth exceeded', peek());
        const t = peek();
        switch (t.type) {
            case 'STRING': cur++; return t.value;
            case 'NUMBER': cur++; return t.value;
            case 'BOOLEAN': cur++; return t.value;
            case 'NULL': cur++; return null;
            case 'PUNCT':
                if (t.value === '{') return parseObject(depth + 1);
                if (t.value === '[') return parseArray(depth + 1);
                break;
            default:
                break;
        }
        throwAtToken('Unexpected token in value', t);
    }

    function parseObject(depth: number): Record<string, any> {
        expect('PUNCT', '{');
        const obj: Record<string, any> = Object.create(null);
        if (peek().type === 'PUNCT' && peek().value === '}') { cur++; return obj; }
        while (true) {
            const keyToken = expect('STRING');
            const key = keyToken.value;
            expect('PUNCT', ':');
            const value = parseValue(depth + 1);
            Object.defineProperty(obj, key, {
                value,
                enumerable: true,
                writable: true,
                configurable: true,
            });
            const next = peek();
            if (next.type === 'PUNCT' && next.value === '}') { cur++; break; }
            expect('PUNCT', ',');
        }
        return obj;
    }

    function parseArray(depth: number): any[] {
        expect('PUNCT', '[');
        const arr: any[] = [];
        if (peek().type === 'PUNCT' && peek().value === ']') { cur++; return arr; }
        while (true) {
            const v = parseValue(depth + 1);
            arr.push(v);
            const next = peek();
            if (next.type === 'PUNCT' && next.value === ']') { cur++; break; }
            expect('PUNCT', ',');
        }
        return arr;
    }

    const result = parseValue(0);
    if (peek().type !== 'EOF') throwAtToken('Unexpected trailing data', peek());
    return result;
}

export default parseJSON;
