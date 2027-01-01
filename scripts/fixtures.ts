import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Замороженные коммиты: refs релизных веток в клоне ZBX; 8.2 — HEAD клона (= zabbix.lock).
// SHA записаны литералами, чтобы повторный запуск не дрейфовал вместе с ветками.
const REFS: Record<string, string> = {
  '6.0': '9672220a481357f1107a9bdbc262d77ec51416fd',
  '7.0': '03ed4948ddfef57f2fe7571894f940e5f27765d4',
  '7.4': 'fb5179b6ea8280197f0e40ae4947526a4da04752',
  '8.0': 'cc3cbcd43fc359ffdd7f0896de24c6e1955a0ebb',
  '8.2': 'b5fc31547b18caff906f9a77b3d8cfd6bd03de25',
};

// 4 шаблона на версию (сокращение вдвое). templates/media/ не берём.
// Общий набор: агентка+триггеры, SNMP+макросы+value maps, dependent-implicit preprocessing.
const COMMON_SOURCES = [
  'templates/os/linux/template_os_linux.yaml',
  'templates/net/generic_snmp/template_net_generic_snmp.yaml',
  'templates/app/zabbix_server/template_app_zabbix_server.yaml',
];

// По одному уникальному на ветку: в 6.0 — module/* (в 7.0+ удалён), в 7.0+ — docker (LLD-прототипы).
// Ключи версий в кавычках: без них {7.0: …} — это числовой ключ "7".
const SOURCES: Record<string, string[]> = {
  '6.0': [...COMMON_SOURCES, 'templates/module/linux/template_module_linux.yaml'],
  '7.0': [...COMMON_SOURCES, 'templates/app/docker/template_app_docker.yaml'],
  '7.4': [...COMMON_SOURCES, 'templates/app/docker/template_app_docker.yaml'],
  '8.0': [...COMMON_SOURCES, 'templates/app/docker/template_app_docker.yaml'],
  '8.2': [...COMMON_SOURCES, 'templates/app/docker/template_app_docker.yaml'],
};

function firstMatch(text: string, re: RegExp, file: string): RegExpExecArray {
  const m = re.exec(text);
  if (!m) {
    throw new Error(`${file}: anchor not found: ${re}`);
  }
  return m;
}

// bad-const: первая совпавшая цепочки; ключ переписывается недопустимой константой.
const BAD_CONST_CHAIN: [RegExp, string][] = [
  [/^(\s+priority:) ?'?[A-Z][A-Z0-9_]*'?[ \t]*$/m, 'IMPOSSIBLE'],
  [/^(\s+manual_close:) ?'?[A-Z][A-Z0-9_]*'?[ \t]*$/m, 'MAYBE'],
  [/^(\s+value_type:) ?'?[A-Z][A-Z0-9_]*'?[ \t]*$/m, 'IMPOSSIBLE'],
  [/^(\s+status:) ?'?[A-Z][A-Z0-9_]*'?[ \t]*$/m, 'IMPOSSIBLE'],
  [/^(\s+type:) ?'?[A-Z][A-Z0-9_]*'?[ \t]*$/m, 'IMPOSSIBLE'],
];

function badConst(text: string, file: string): string {
  for (const [re, bad] of BAD_CONST_CHAIN) {
    const m = re.exec(text);
    if (m) {
      return text.slice(0, m.index) + m[1] + ' ' + bad + text.slice(m.index + m[0].length);
    }
  }
  throw new Error(`${file}: no bad-const anchor (priority/manual_close/value_type/status/type)`);
}

// bad-type: скаляр под ключом заменяется вложенной map. В 7.0+ заголовка date: нет (только в 6.0),
// дальше цепочка: uuid -> timeout -> name.
function toMap(text: string, re: RegExp): string | null {
  const m = re.exec(text);
  if (!m) {
    return null;
  }
  const key = `${m[1]}${m[2]}:`;
  return (
    text.slice(0, m.index) +
    key +
    '\n' +
    ' '.repeat(key.length + 2) +
    "y: '2026'" +
    text.slice(m.index + m[0].length)
  );
}

const BAD_TYPE_ANCHORS = [
  /^ {2}date:/,
  /^([ \t]*)((?:- )?uuid):/,
  /^([ \t]*)((?:- )?timeout):/,
  /^([ \t]*)((?:- )?name):/,
];

function badType(text: string, file: string): string {
  if (BAD_TYPE_ANCHORS[0]!.test(text)) {
    const m = /^ {2}date:[^\r\n]*$/m.exec(text)!;
    return text.slice(0, m.index) + "  date:\n    y: '2026'" + text.slice(m.index + m[0].length);
  }
  for (const re of BAD_TYPE_ANCHORS.slice(1)) {
    const full = new RegExp(re.source + '[^\r\n]*$', 'm');
    const mutated = toMap(text, full);
    if (mutated !== null) {
      return mutated;
    }
  }
  throw new Error(`${file}: no bad-type anchor (date/uuid/timeout/name)`);
}

const MUTATIONS: [string, (text: string, file: string) => string][] = [
  [
    'no-version',
    (text, file) => {
      const m = firstMatch(text, /^ {2}version:[^\r\n]*(?:\r?\n|$)/m, file);
      return text.slice(0, m.index) + text.slice(m.index + m[0].length);
    },
  ],
  [
    'extra-tag',
    (text, file) => {
      const m = firstMatch(text, /^zabbix_export:[^\r\n]*\r?\n/m, file);
      return (
        text.slice(0, m.index + m[0].length) +
        "  unexpected_tag: 'x'\n" +
        text.slice(m.index + m[0].length)
      );
    },
  ],
  ['bad-const', badConst],
  ['bad-type', badType],
];

function fail(message: string): never {
  console.error(`fixtures: ${message}`);
  process.exit(1);
}

function git(zbx: string, args: string[]) {
  const res = spawnSync('git', args, {
    cwd: zbx,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) {
    fail(`git ${args.join(' ')}: ${res.error.message}`);
  }
  return res;
}

function main() {
  const root = path.resolve(__dirname, '..');
  const zbx = path.resolve(process.argv[2] || '.zabbix');
  if (!fs.existsSync(path.join(zbx, '.git')) && !fs.existsSync(path.join(zbx, 'HEAD'))) {
    fail(`not a git clone: ${zbx}`);
  }

  const lockPath = path.join(root, 'zabbix.lock');
  const lock = fs.existsSync(lockPath) ? fs.readFileSync(lockPath, 'utf8').trim() : '';
  if (lock !== REFS['8.2']) {
    fail(`zabbix.lock (${lock || 'missing'}) != REFS['8.2'] (${REFS['8.2']})`);
  }

  for (const [ver, sha] of Object.entries(REFS)) {
    if (git(zbx, ['cat-file', '-t', `${sha}^{commit}`]).status !== 0) {
      fail(`commit ${sha} (version ${ver}) not found in ${zbx}`);
    }
  }

  const corpus = path.join(root, 'test', 'fixtures', 'corpus');
  fs.rmSync(corpus, { recursive: true, force: true });

  const written: string[] = [];
  const put = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    written.push(path.relative(root, file));
  };

  for (const [ver, sha] of Object.entries(REFS)) {
    for (const rel of SOURCES[ver]!) {
      const show = git(zbx, ['show', `${sha}:${rel}`]);
      if (show.status !== 0) {
        fail(`git show ${sha}:${rel}: ${(show.stderr || '').trim()}`);
      }
      const base = path.basename(rel, path.extname(rel));
      put(path.join(corpus, ver, 'src', `${base}.yaml`), show.stdout);
      for (const [name, mutate] of MUTATIONS) {
        let mutated: string;
        try {
          mutated = mutate(show.stdout, rel);
        } catch (e) {
          fail(e instanceof Error ? e.message : String(e));
        }
        put(path.join(corpus, ver, 'mut', `${base}.${name}.yaml`), mutated);
      }
    }
  }

  console.log(written.join('\n'));
  console.log(`fixtures: ${written.length} files under ${path.relative(root, corpus)}`);
}

main();
