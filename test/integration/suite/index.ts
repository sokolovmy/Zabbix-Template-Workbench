import * as path from 'path';
import Mocha = require('mocha');

export function run(): Promise<void> {
  const mocha = new Mocha({ ui: 'bdd', color: true });

  return new Promise((resolve, reject) => {
    // Test files are loaded by mocha.run() -> loadFiles(), which defines the
    // describe/it globals on EVENT_FILE_PRE_REQUIRE. A plain require() here
    // would not fire that event, so files are added by path and must be
    // separate esbuild entrypoints. New tests: add another addFile line.
    // api.test.js is first: its activation-on-open check must run before the
    // explicit activate() in extension.test.js.
    mocha.addFile(path.join(__dirname, 'api.test.js'));
    mocha.addFile(path.join(__dirname, 'extension.test.js'));
    mocha.addFile(path.join(__dirname, 'diagnostics.test.js'));
    mocha.run((failures) => {
      if (failures > 0) {
        reject(new Error(`${failures} integration test(s) failed.`));
      } else {
        resolve();
      }
    });
  });
}
