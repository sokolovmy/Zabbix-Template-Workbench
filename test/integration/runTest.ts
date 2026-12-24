import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runTests } from '@vscode/test-electron';

type TargetOptions = Omit<
  Parameters<typeof runTests>[0],
  'extensionDevelopmentPath' | 'extensionTestsPath'
>;

function findInstalledStable(): string | undefined {
  const fromEnv = process.env['VSCODE_EXECUTABLE_PATH'];
  if (fromEnv) {
    return fs.existsSync(fromEnv) ? fromEnv : undefined;
  }
  let candidates: string[];
  if (process.platform === 'darwin') {
    candidates = [
      '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
      path.join(os.homedir(), 'Applications/Visual Studio Code.app/Contents/MacOS/Code'),
    ];
  } else if (process.platform === 'win32') {
    candidates = [
      path.join(process.env['ProgramFiles'] ?? '', 'Microsoft VS Code', 'Code.exe'),
      path.join(process.env['LOCALAPPDATA'] ?? '', 'Programs', 'Microsoft VS Code', 'Code.exe'),
    ];
  } else {
    candidates = ['/usr/share/code/code', '/usr/bin/code', '/opt/visual-studio-code/code'];
  }
  return candidates.find((candidate) => fs.existsSync(candidate));
}

async function main(): Promise<void> {
  // When npm scripts are started from an Electron host (VS Code integrated
  // terminal, CI agents), ELECTRON_RUN_AS_NODE=1 leaks into the test
  // instance and the Electron binary refuses to start as an app.
  delete process.env['ELECTRON_RUN_AS_NODE'];

  const repoRoot = path.resolve(__dirname, '..', '..');
  const packageJson = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
    engines: { vscode: string };
  };
  const minVersion = packageJson.engines.vscode.replace(/^[\^~]/, '');

  const extensionDevelopmentPath = repoRoot;
  const extensionTestsPath = path.join(repoRoot, 'dist', 'test', 'suite', 'index.js');
  const workspacePath = path.join(repoRoot, 'test', 'fixtures', 'workspace');

  // The engines-minimum version must be downloaded to .vscode-test/ (cached).
  // The current-stable run reuses the VS Code installed on the machine when
  // found (or VSCODE_EXECUTABLE_PATH), otherwise falls back to the download.
  // Each run gets a throwaway profile: without a separate --user-data-dir an
  // installed VS Code forwards the launch to the already-running instance and
  // --extensionTestsPath would never execute.
  const installed = findInstalledStable();
  const targets: { key: string; label: string; options: TargetOptions }[] = [
    { key: minVersion, label: `VS Code ${minVersion}`, options: { version: minVersion } },
    installed
      ? {
          key: 'stable',
          label: `installed VS Code: ${installed}`,
          options: { vscodeExecutablePath: installed },
        }
      : { key: 'stable', label: 'VS Code stable (download)', options: { version: 'stable' } },
  ];

  for (const target of targets) {
    console.log(`Running integration tests on ${target.label}`);
    // Не внутри репозитория: путь к IPC-сокету в --user-data-dir ограничен
    // (103 символа на macOS), иначе VS Code падает с `listen EINVAL`.
    const profileRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ztw-'));
    try {
      await runTests({
        ...target.options,
        extensionDevelopmentPath,
        extensionTestsPath,
        launchArgs: [
          workspacePath,
          '--disable-extensions',
          // CI (GitHub Actions): песочница Electron требует user namespaces,
          // которых в контейнере runner'а нет. Профиль одноразовый, поэтому
          // --no-sandbox добавляется только под CI.
          ...(process.env['CI'] ? ['--no-sandbox'] : []),
          `--user-data-dir=${path.join(profileRoot, 'data')}`,
          `--extensions-dir=${path.join(profileRoot, 'extensions')}`,
        ],
      });
    } finally {
      fs.rmSync(profileRoot, { recursive: true, force: true });
    }
  }
}

main().catch((error) => {
  console.error('Integration tests failed:', error);
  process.exit(1);
});
