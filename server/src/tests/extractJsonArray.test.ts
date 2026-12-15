import { describe, it, expect } from 'vitest';
import { extractJsonArray } from '../lib/jsonUtils.js';

describe('extractJsonArray', () => {
  it('returns a bare array', () => {
    expect(extractJsonArray('[{"name":"A"}]')).toEqual([{ name: 'A' }]);
  });
  it('unwraps an object that json_object mode forced around the array', () => {
    expect(extractJsonArray('{"brands":[{"name":"A"},{"name":"B"}]}')).toHaveLength(2);
  });
  it('reads a fenced array inside prose', () => {
    expect(extractJsonArray('Here you go:\n```json\n["q1","q2"]\n```')).toEqual(['q1', 'q2']);
  });
  it('gives [] for prose or an object with no array', () => {
    expect(extractJsonArray('no json here')).toEqual([]);
    expect(extractJsonArray('{"a":1}')).toEqual([]);
  });
});
