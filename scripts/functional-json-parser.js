#!/usr/bin/env node
"use strict";

class JSONParseError extends Error {
  constructor(message, pos, line, col) {
    super(`${message} at ${line}:${col} (pos ${pos})`);
    this.name = "JSONParseError";
    this.pos = pos;
    this.line = line;
    this.col = col;
  }
}

function locationFrom(input, pos) {
  const slice = input.slice(0, pos);
  const lines = slice.split(/\r\n|[\n\r]/);
  const line = lines.length;
  const col = lines[lines.length - 1].length + 1;
  return { line, col };
}

// ------------------ LEXER ------------------
function tokenize(input, opts = {}) {
  const MAX_JSON_SIZE = opts.maxSize || 10 * 1024 * 1024; // 10MB default
  if (input.length > MAX_JSON_SIZE) throw new Error("JSON payload too large");

  const tokens = [];
  let i = 0;
  const len = input.length;

  const throwAt = (msg, pos = i) => {
    const { line, col } = locationFrom(input, pos);
    throw new JSONParseError(msg, pos, line, col);
  };

  const isDigit = (ch) => ch >= "0" && ch <= "9";

  while (i < len) {
    const ch = input[i];

    // whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // punctuation
    if ("{}[],:".includes(ch)) {
      tokens.push({ type: "PUNCT", value: ch, pos: i });
      i++;
      continue;
    }

    // string
    if (ch === '"') {
      let j = i + 1;
      let out = "";
      while (j < len) {
        const c = input[j];
        if (c === '"') {
          tokens.push({ type: "STRING", value: out, pos: i });
          i = j + 1;
          break;
        }
        if (c === "\\") {
          j++;
          if (j >= len) throwAt("Unterminated escape in string");
          const esc = input[j];
          if (esc === "u") {
            const hex = input.slice(j + 1, j + 5);
            if (!/^[0-9a-fA-F]{4}$/.test(hex)) throwAt("Invalid \\u escape");
            const code = parseInt(hex, 16);
            // Surrogate handling: if high surrogate, expect following \u low surrogate
            if (code >= 0xd800 && code <= 0xdbff) {
              // Look ahead for \uXXXX
              const nextSeqStart = j + 5;
              if (
                input[nextSeqStart] === "\\" &&
                input[nextSeqStart + 1] === "u"
              ) {
                const lowHex = input.slice(nextSeqStart + 2, nextSeqStart + 6);
                if (/^[0-9a-fA-F]{4}$/.test(lowHex)) {
                  const low = parseInt(lowHex, 16);
                  if (low >= 0xdc00 && low <= 0xdfff) {
                    const codepoint =
                      ((code - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
                    out += String.fromCodePoint(codepoint);
                    j = nextSeqStart + 6;
                    continue;
                  }
                }
              }
              // If we get here, surrogate pair invalid
              throwAt("Invalid or unpaired high surrogate in \\u escape", j);
            }
            // Non-surrogate or low surrogate alone
            out += String.fromCodePoint(code);
            j += 5;
            continue;
          }
          const map = {
            '"': '"',
            "\\": "\\",
            "/": "/",
            b: "\b",
            f: "\f",
            n: "\n",
            r: "\r",
            t: "\t",
          };
          if (!(esc in map)) throwAt("Invalid string escape");
          out += map[esc];
          j++;
          continue;
        }
        // control characters are not allowed
        if (c <= "\u001F") throwAt("Invalid control character in string");
        out += c;
        j++;
      }
      if (i === j) throwAt("Unterminated string");
      continue;
    }

    // number (per JSON: -?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)? )
    if (ch === "-" || isDigit(ch)) {
      let j = i;
      if (input[j] === "-") j++;
      if (input[j] === "0") {
        // Leading zero check: next must not be digit
        if (isDigit(input[j + 1]))
          throwAt("Leading zero not allowed in number", j + 1);
        j++;
      } else {
        if (!isDigit(input[j])) throwAt("Invalid number");
        while (isDigit(input[j])) j++;
      }
      if (input[j] === ".") {
        j++;
        if (!isDigit(input[j])) throwAt("Invalid fractional part");
        while (isDigit(input[j])) j++;
      }
      if (input[j] === "e" || input[j] === "E") {
        j++;
        if (input[j] === "+" || input[j] === "-") j++;
        if (!isDigit(input[j])) throwAt("Invalid exponent");
        while (isDigit(input[j])) j++;
      }
      const raw = input.slice(i, j);
      const num = Number(raw);
      if (!Number.isFinite(num)) throwAt("Number out of range");
      tokens.push({ type: "NUMBER", value: num, raw, pos: i });
      i = j;
      continue;
    }

    // literals: true false null
    if (input.startsWith("true", i)) {
      tokens.push({ type: "BOOLEAN", value: true, pos: i });
      i += 4;
      continue;
    }
    if (input.startsWith("false", i)) {
      tokens.push({ type: "BOOLEAN", value: false, pos: i });
      i += 5;
      continue;
    }
    if (input.startsWith("null", i)) {
      tokens.push({ type: "NULL", value: null, pos: i });
      i += 4;
      continue;
    }

    throwAt(`Unexpected character '${ch}'`);
  }

  tokens.push({ type: "EOF", pos: i });
  return tokens;
}

// ------------------ PARSER ------------------
function parse(tokens, input, opts = {}) {
  let cur = 0;
  const maxDepth = opts.maxDepth || 1000;

  const throwAtToken = (msg, token = tokens[cur]) => {
    const pos = token && token.pos != null ? token.pos : input.length;
    const { line, col } = locationFrom(input, pos);
    throw new JSONParseError(msg, pos, line, col);
  };

  const expect = (type, value) => {
    const t = tokens[cur];
    if (!t) throwAtToken(`Unexpected end, expected ${type}`);
    if (t.type !== type) throwAtToken(`Expected ${type} but got ${t.type}`, t);
    if (value != null && t.value !== value)
      throwAtToken(`Expected token value ${value}`, t);
    cur++;
    return t;
  };

  const peek = () => tokens[cur];

  function parseValue(depth) {
    if (depth > maxDepth) throwAtToken("Maximum JSON depth exceeded", peek());
    const t = peek();
    switch (t.type) {
      case "STRING":
        cur++;
        return t.value;
      case "NUMBER":
        cur++;
        return t.value;
      case "BOOLEAN":
        cur++;
        return t.value;
      case "NULL":
        cur++;
        return null;
      case "PUNCT":
        if (t.value === "{") return parseObject(depth + 1);
        if (t.value === "[") return parseArray(depth + 1);
        break;
      default:
        break;
    }
    throwAtToken("Unexpected token in value", t);
  }

  function parseObject(depth) {
    expect("PUNCT", "{");
    // Use a null-prototype object to avoid prototype pollution
    const obj = Object.create(null);
    if (peek().type === "PUNCT" && peek().value === "}") {
      cur++;
      return obj;
    }
    while (true) {
      const keyToken = expect("STRING");
      const key = keyToken.value;
      expect("PUNCT", ":");
      const value = parseValue(depth + 1);
      // defineProperty avoids __proto__ pollution
      Object.defineProperty(obj, key, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      const next = peek();
      if (next.type === "PUNCT" && next.value === "}") {
        cur++;
        break;
      }
      expect("PUNCT", ",");
    }
    return obj;
  }

  function parseArray(depth) {
    expect("PUNCT", "[");
    const arr = [];
    if (peek().type === "PUNCT" && peek().value === "]") {
      cur++;
      return arr;
    }
    while (true) {
      const v = parseValue(depth + 1);
      arr.push(v);
      const next = peek();
      if (next.type === "PUNCT" && next.value === "]") {
        cur++;
        break;
      }
      expect("PUNCT", ",");
    }
    return arr;
  }

  const result = parseValue(0);
  if (peek().type !== "EOF") throwAtToken("Unexpected trailing data", peek());
  return result;
}

// ------------------ Exported convenience ------------------
function parseJSON(input, opts = {}) {
  if (typeof input !== "string") throw new TypeError("input must be string");
  const tokens = tokenize(input, opts);
  return parse(tokens, input, opts);
}

// Basic self-test when run as script
if (require.main === module) {
  const tests = [
    '{"a":1,"b":[true,null,{"x":"hi\\n\\u0041"}]}',
    '  [ 1, 2.5, -3e+2, {"k":"v"} ] ',
    '"escaped \\\\ \" \/ \\b \\f \\n \\r \\t \\u263A"',
    "true",
    "null",
    '"\uD83D\\uDE00"', // surrogate pair test (smiley)
  ];
  for (const t of tests) {
    try {
      console.log("IN:", t);
      console.log("OUT:", parseJSON(t));
    } catch (e) {
      console.error(e);
    }
  }
}

module.exports = { parseJSON, JSONParseError };
