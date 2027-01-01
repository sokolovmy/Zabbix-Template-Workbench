/**
 * `npm run clean` – всё, что создают сборка и тесты. С аргументами удаляет только
 * перечисленное (перед упаковкой нужен чистый `dist`, а не новая загрузка VS Code).
 */
import fs from 'node:fs';

const all = ['dist', '.docker-tmp', '.vscode-test', 'coverage', '.shots'];
const args = process.argv.slice(2);
const vsix = args.length > 0 ? [] : fs.readdirSync('.').filter((name) => name.endsWith('.vsix'));

for (const target of [...(args.length > 0 ? args : all), ...vsix]) {
  fs.rmSync(target, { recursive: true, force: true });
}
