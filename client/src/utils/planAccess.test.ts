import { describe, it, expect } from 'vitest';
import { hasPlanAccess } from './planAccess';

describe('hasPlanAccess', () => {
  it('ScoreFix-only accounts get Observer access to subscription pages', () => {
    expect(hasPlanAccess('scorefix', 'starter')).toBe(false);
    expect(hasPlanAccess('scorefix', 'alignment')).toBe(false);
    expect(hasPlanAccess('scorefix', 'observer')).toBe(true);
  });
  it('only ScoreFix passes a ScoreFix gate', () => {
    expect(hasPlanAccess('scorefix', 'scorefix')).toBe(true);
    expect(hasPlanAccess('agency', 'scorefix')).toBe(false);
  });
  it('keeps the subscription ladder', () => {
    expect(hasPlanAccess('signal', 'alignment')).toBe(true);
    expect(hasPlanAccess('starter', 'alignment')).toBe(false);
    expect(hasPlanAccess(undefined, 'starter')).toBe(false);
  });
});
