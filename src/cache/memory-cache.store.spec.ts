import { MemoryCacheStore } from './memory-cache.store';

describe('MemoryCacheStore', () => {
  it('stores, reads and deletes', async () => {
    const store = new MemoryCacheStore();
    await store.set('a', '1', 60);
    expect(await store.get('a')).toBe('1');
    await store.del('a');
    expect(await store.get('a')).toBeNull();
    expect(await store.health()).toBe('up');
  });

  it('expires entries after their TTL', async () => {
    let now = 1_000;
    const store = new MemoryCacheStore(10, () => now);
    await store.set('a', '1', 10);
    now += 9_999;
    expect(await store.get('a')).toBe('1');
    now += 2;
    expect(await store.get('a')).toBeNull();
    expect(store.size).toBe(0);
  });

  it('evicts the least recently used entry beyond its capacity', async () => {
    const store = new MemoryCacheStore(2);
    await store.set('a', '1', 60);
    await store.set('b', '2', 60);
    await store.get('a'); // a is now the most recent
    await store.set('c', '3', 60);
    expect(await store.get('b')).toBeNull();
    expect(await store.get('a')).toBe('1');
    expect(await store.get('c')).toBe('3');
  });

  it('overwriting refreshes the value and the TTL', async () => {
    let now = 0;
    const store = new MemoryCacheStore(10, () => now);
    await store.set('a', '1', 10);
    now = 9_000;
    await store.set('a', '2', 10);
    now = 15_000;
    expect(await store.get('a')).toBe('2');
  });
});
