import { describe, expect, it } from 'vitest';
import {
  changedValues,
  classifyError,
  isRetryable,
  mergeAfterPush,
  nextCursor,
  pullOverlapMs,
  pullSince,
  shouldApplyRemote,
  staleCursorMs,
} from './rules.ts';

const now = Date.parse('2026-12-17T12:00:00Z');

describe('pullSince', () => {
  it('pulls everything on first sync or with a stale or broken cursor', () => {
    expect(pullSince(undefined, now)).toBeNull();
    expect(pullSince('garbage', now)).toBeNull();
    expect(pullSince(new Date(now - staleCursorMs - 1).toISOString(), now)).toBeNull();
  });

  it('re-reads an overlap window before the cursor', () => {
    const cursor = '2026-12-17T11:00:00.000Z';
    expect(pullSince(cursor, now)).toBe(new Date(Date.parse(cursor) - pullOverlapMs).toISOString());
  });
});

describe('nextCursor', () => {
  it('moves to the newest updated_at and never back', () => {
    const rows = [
      { id: 'a', updated_at: '2026-12-17T10:00:00Z' },
      { id: 'b', updated_at: '2026-12-17T11:00:00Z' },
    ];
    expect(nextCursor(undefined, rows)).toBe('2026-12-17T11:00:00Z');
    expect(nextCursor('2026-12-17T12:00:00Z', rows)).toBe('2026-12-17T12:00:00Z');
    expect(nextCursor('2026-12-17T09:00:00Z', [])).toBe('2026-12-17T09:00:00Z');
  });
});

describe('shouldApplyRemote', () => {
  const remote = { id: 'a', version: 3 };
  it('never overwrites a row with a local write waiting', () => {
    expect(shouldApplyRemote({ id: 'a', version: 1 }, remote, true)).toBe(false);
  });
  it('keeps the newer version and accepts the same version again', () => {
    expect(shouldApplyRemote(undefined, remote, false)).toBe(true);
    expect(shouldApplyRemote({ id: 'a', version: 4 }, remote, false)).toBe(false);
    expect(shouldApplyRemote({ id: 'a', version: 3 }, remote, false)).toBe(true);
  });
});

describe('isRetryable', () => {
  it('retries what a later attempt can fix', () => {
    expect(isRetryable(undefined, true)).toBe(true);
    expect(isRetryable('23505', false)).toBe(true);
    expect(isRetryable('PGRST301', true)).toBe(true);
    expect(isRetryable('57014', true)).toBe(true);
  });
  it('parks rejections that will not change', () => {
    expect(isRetryable('23505', true)).toBe(false);
    expect(isRetryable('42501', true)).toBe(false);
    expect(isRetryable('P0001', true)).toBe(false);
  });
});

describe('changedValues', () => {
  it('keeps only changed columns, treating undefined and null alike', () => {
    expect(
      changedValues(
        { name: 'A', notes: null, roles: ['client'], phone1_e164: undefined },
        { name: 'B', notes: undefined, roles: ['client'], phone1_e164: null },
      ),
    ).toEqual({ name: 'B' });
    expect(changedValues({ roles: ['client'] }, { roles: ['client', 'owner'] })).toEqual({
      roles: ['client', 'owner'],
    });
  });
});

describe('mergeAfterPush', () => {
  it('lets newer local edits win over the pushed row', () => {
    expect(
      mergeAfterPush({ id: 'a', version: 2, name: 'Old', code: 7 }, { name: 'Newer' }),
    ).toEqual({ id: 'a', version: 2, name: 'Newer', code: 7 });
  });
});

describe('classifyError', () => {
  it('names the problems the user can act on', () => {
    expect(classifyError('P0001', 'plan_limit:max_properties')).toBe('plan_limit');
    expect(classifyError('23505', 'duplicate key')).toBe('duplicate');
    expect(classifyError('42501', 'new row violates row-level security')).toBe('forbidden');
    expect(classifyError('23514', 'check')).toBe('invalid');
    expect(classifyError('XX000', 'boom')).toBe('unknown');
  });
});
