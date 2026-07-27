import { describe, it, expect } from 'vitest';
import parseJSON, { JSONParseError } from '../../ingestion/parsers/jsonParser.js';

describe('parseJSON', () => {
    it('parses simple object', () => {
        const s = '{"a":1,"b":"x","c":true,"d":null}';
        expect(parseJSON(s)).toEqual({ a: 1, b: 'x', c: true, d: null });
    });

    it('rejects leading zero numbers', () => {
        expect(() => parseJSON('{"n": 01}')).toThrow();
    });

    it('handles unicode surrogate pairs', () => {
        const s = '{"emoji": "\\uD83D\\uDE00"}';
        const parsed = parseJSON(s);
        expect(parsed.emoji).toBe('\uD83D\uDE00' || '😀');
    });

    it('throws JSONParseError with position', () => {
        try {
            parseJSON('{"a": "unterminated');
            throw new Error('should have thrown');
        } catch (e: any) {
            expect(e).toBeInstanceOf(JSONParseError);
            expect(typeof e.pos).toBe('number');
            expect(typeof e.line).toBe('number');
            expect(typeof e.col).toBe('number');
        }
    });

    it('prevents prototype pollution keys', () => {
        const s = '{"__proto__": {"admin": true}}';
        const parsed = parseJSON(s);
        expect(Object.getPrototypeOf(parsed)).toBeNull();
        expect(parsed.__proto__).toBeDefined();
    });

    it('enforces maxSize', () => {
        const big = '{"x":"' + 'a'.repeat(300000) + '"}';
        expect(() => parseJSON(big, { maxSize: 1024 })).toThrow();
    });

    it('enforces maxDepth', () => {
        let s = '';
        let cur = '{';
        for (let i = 0; i < 1200; i++) { cur = '{"x":' + cur; }
        s = cur + 'null' + '}'.repeat(1200);
        expect(() => parseJSON(s, { maxDepth: 100 })).toThrow();
    });
});
