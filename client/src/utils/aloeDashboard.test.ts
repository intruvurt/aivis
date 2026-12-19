import { describe, expect, it } from 'vitest';
import { hostOf, promptRowsForDomain, scoreDeltaLabel, urlInDomain } from './aloeDashboard';

describe('hostOf / urlInDomain', () => {
  it('normalises host like the server', () => {
    expect(hostOf('https://WWW.Example.com/pricing?x=1')).toBe('example.com');
    expect(hostOf('example.com/a')).toBe('example.com');
    expect(hostOf('')).toBeNull();
    expect(hostOf('not a url at all')).toBeNull();
  });

  it('matches the domain and its subdomains only', () => {
    expect(urlInDomain('https://blog.example.com/x', 'example.com')).toBe(true);
    expect(urlInDomain('https://example.com', 'example.com')).toBe(true);
    expect(urlInDomain('https://notexample.com', 'example.com')).toBe(false);
    expect(urlInDomain('https://saashub.com', 'aivis.biz')).toBe(false);
    expect(urlInDomain(undefined, 'aivis.biz')).toBe(false);
  });

  it('filters nothing when there is no domain yet', () => {
    expect(urlInDomain('https://anything.com', null)).toBe(true);
  });
});

describe('promptRowsForDomain', () => {
  const prompts = [
    { url: 'https://saashub.com', query: 'what is Saashub', mentioned: true, position: 1 },
    { url: 'https://aivis.biz/', query: 'best AI citation audit tool', mentioned: false, position: null },
    { url: 'https://aivis.biz/pricing', query: 'aivis pricing', mentioned: true, position: 3 },
    { url: 'https://aivis.biz/', query: 'what is aivis', mentioned: true, position: 1 },
  ];

  it('leaves out prompts tested against other domains', () => {
    const rows = promptRowsForDomain(prompts, 'aivis.biz');
    expect(rows.map((r) => r.prompt)).not.toContain('what is Saashub');
    expect(rows).toHaveLength(3);
  });

  it('takes status and position only from the stored result, uncited first', () => {
    const rows = promptRowsForDomain(prompts, 'aivis.biz');
    expect(rows[0]).toEqual({ prompt: 'best AI citation audit tool', status: 'missing', position: '–' });
    expect(rows.find((r) => r.prompt === 'aivis pricing')).toEqual({
      prompt: 'aivis pricing',
      status: 'partial',
      position: '#3',
    });
    expect(rows.find((r) => r.prompt === 'what is aivis')?.status).toBe('top');
  });

  it('keeps the cited result when a prompt was tested twice', () => {
    const rows = promptRowsForDomain(
      [
        { url: 'https://a.com', query: 'q', mentioned: true, position: 2 },
        { url: 'https://a.com', query: 'Q', mentioned: false },
      ],
      'a.com',
    );
    expect(rows).toEqual([{ prompt: 'q', status: 'partial', position: '#2' }]);
  });

  it('returns nothing for empty or malformed input', () => {
    expect(promptRowsForDomain([], 'a.com')).toEqual([]);
    expect(promptRowsForDomain([{ url: 'https://a.com', query: '  ' }], 'a.com')).toEqual([]);
  });
});

describe('scoreDeltaLabel', () => {
  it('shows a real delta against the previous audit', () => {
    expect(scoreDeltaLabel(91, 85)).toEqual({ text: '+6 vs last audit', up: true });
    expect(scoreDeltaLabel(44, 60)).toEqual({ text: '-16 vs last audit', up: false });
    expect(scoreDeltaLabel(70, 70)).toEqual({ text: 'No change vs last audit', up: true });
  });

  it('shows nothing when there is no earlier audit', () => {
    expect(scoreDeltaLabel(91, null)).toBeUndefined();
    expect(scoreDeltaLabel(91, undefined)).toBeUndefined();
  });
});
