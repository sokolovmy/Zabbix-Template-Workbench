/** `TEST_SHARD=k/n` – этот процесс берёт каждый n-й пункт (см. scripts/parallel.js). */
const [index = 0, count = 1] = (process.env['TEST_SHARD'] ?? '0/1').split('/').map(Number);
export const inShard = (i: number): boolean => i % count === index;
