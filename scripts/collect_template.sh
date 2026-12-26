#!/usr/bin/env bash
set -euo pipefail

# Проверяем, что передан путь к репозиторию
if [[ $# -lt 1 ]]; then
  echo "Использование: $0 <путь_к_репозиторию_zabbix>"
  exit 1
fi

REPO_DIR="$1"
OUT_DIR="$(pwd)/tmpl"

# Проверяем, что указанная папка является git-репозиторием
if [[ ! -d "$REPO_DIR/.git" ]]; then
  echo "Ошибка: '$REPO_DIR' не является корневой папкой git-репозитория."
  exit 1
fi

mkdir -p "$OUT_DIR"

# Определяем имя remote (по умолчанию origin, либо первый доступный)
REMOTE=$(git -C "$REPO_DIR" remote | grep -E '^origin$' || git -C "$REPO_DIR" remote | head -n 1)

if [[ -z "$REMOTE" ]]; then
  echo "Ошибка: в репозитории не настроен ни один remote."
  exit 1
fi

echo "Используется remote: $REMOTE"
echo "Результаты будут сохранены в: $OUT_DIR"

# Собираем все ветки release/* и master/main
REFS=$(git -C "$REPO_DIR" for-each-ref --format='%(refname:short)' "refs/remotes/${REMOTE}/release/" "refs/remotes/${REMOTE}/master")

for ref in $REFS; do
  # Отрезаем префикс 'origin/' и 'release/', чтобы получить чистое имя версии (например, 5.0, 7.0, master)
  ver="${ref#${REMOTE}/}"
  ver="${ver#release/}"

  # Проверяем, существует ли папка templates в этой версии (в версиях 4.x и ниже её не было)
  if git -C "$REPO_DIR" cat-file -e "${ref}:templates" 2>/dev/null; then
    target_dir="$OUT_DIR/$ver"
    rm -rf "$target_dir"
    mkdir -p "$target_dir"

    git -C "$REPO_DIR" archive "$ref" templates | tar -x -C "$target_dir" --strip-components=1
    echo "[OK] Версия $ver -> $target_dir"
  else
    echo "[SKIP] В ветке $ver отсутствует каталог templates/"
  fi
done

echo "Готово!"
