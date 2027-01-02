/**
 * Минимальный запускатель `describe`/`it`. Тесты идут внутри VS Code, а в
 * минимально поддерживаемом 1.85 это Node 18, на котором современный mocha не
 * работает. Тесты выполняются по порядку объявления.
 */
export interface Context {
  /** Предел времени этого теста, мс. */
  timeout(ms: number): void;
}

interface Test {
  name: string;
  body: (this: Context) => unknown;
}

const tests: Test[] = [];
const suites: string[] = [];

export function describe(name: string, body: () => void): void {
  suites.push(name);
  body();
  suites.pop();
}

export function it(name: string, body: (this: Context) => unknown): void {
  tests.push({ name: [...suites, name].join(' › '), body });
}

function execute(test: Test): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer: NodeJS.Timeout;
    const arm = (ms: number): void => {
      clearTimeout(timer);
      timer = setTimeout(() => reject(new Error(`timeout ${ms} мс`)), ms);
    };
    arm(2000);
    Promise.resolve()
      .then(() => test.body.call({ timeout: arm }))
      .then(() => resolve(), reject)
      .finally(() => clearTimeout(timer));
  });
}

export async function run(): Promise<void> {
  let failed = 0;
  for (const test of tests) {
    try {
      await execute(test);
      console.log(`  ✓ ${test.name}`);
    } catch (error) {
      failed += 1;
      console.error(`  ✗ ${test.name}\n`, error);
    }
  }
  console.log(`${tests.length - failed} passed, ${failed} failed`);
  if (failed > 0 || tests.length === 0) {
    throw new Error(`${failed} integration test(s) failed.`);
  }
}
