import { describe, expect, it } from 'vitest';
import { resolveConflicts, syncDraft, type Draft } from '../../src/core/form/draft';

const draft = {
  nodeId: 'n',
  version: '7.0',
  original: { units: 'B' },
  current: { units: 's' },
} as Draft;

describe('конфликт черновика с документом', () => {
  it('после «Keep mine» о том же изменении не спрашивает', () => {
    const first = syncDraft(draft, { units: 'ms' });
    expect(first.conflicts).toEqual(['units']);
    const kept = resolveConflicts(first.draft, first.conflicts, { units: 'ms' }, 'mine');
    expect(syncDraft(kept, { units: 'ms' }).conflicts).toEqual([]);
  });
  it('пустое и отсутствующее значение – не правка', () => {
    const touched = { ...draft, original: {}, current: { units: '' } } as Draft;
    expect(syncDraft(touched, { units: 'B' }).conflicts).toEqual([]);
  });
});
