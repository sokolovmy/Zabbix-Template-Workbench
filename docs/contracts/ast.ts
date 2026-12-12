/**
 * Контракт P1: YAML AST шаблона.
 *
 * Текст документа – единственная модель данных (docs/AGENTS.md), дерево и форма –
 * представления этого AST. Типизация скаляров повторяет Symfony YAML 5.1.3
 * (эталон `CYamlImportReader.php`), НЕ failsafe: `5` → number, `true` → boolean,
 * `null`/`~`/пусто → null, дата без кавычек → number (epoch). У многострочных
 * значений убран один завершающий перевод строки – как `CYamlImportReader::read()`.
 */

/** Диапазон в тексте документа: смещения UTF-16, `end` исключительный. */
export interface AstRange {
  start: number;
  end: number;
}

/** Синтаксис скаляра. */
export type ScalarStyle = 'plain' | 'single' | 'double' | 'literal' | 'folded';

/** Синтаксис контейнера. */
export type CollectionStyle = 'block' | 'flow';

export type NodeStyle = ScalarStyle | CollectionStyle;

/** Значение скаляра после типизации Symfony YAML. */
export type ScalarValue = string | number | boolean | null;

export type NodeKind = 'document' | 'mapping' | 'entry' | 'sequence' | 'scalar';

interface AstNodeBase {
  /** Полный охват узла в тексте, включая кавычки/заголовок блока. */
  range: AstRange;
  /**
   * У `entry` – охват значения в тексте (null, если значение implicit);
   * у скаляра – контент внутри кавычек/без заголовка блока;
   * у контейнеров и document – null.
   */
  valueRange: AstRange | null;
  /** Диапазон ключа только у узла `entry` (включая кавычки); у остальных null. */
  keyRange: AstRange | null;
  /** Родительский узел; у document null. */
  parent: AstNode | null;
}

/** Скаляр. Для отсутствующего значения (`key:` без блока) – implicit узел. */
export interface AstScalarNode extends AstNodeBase {
  kind: 'scalar';
  style: ScalarStyle;
  value: ScalarValue;
  /** true, если узел синтезирован (в тексте значения нет), range нулевой. */
  implicit: boolean;
}

/** Запись mapping: ключ-скаляр, двоеточие и значение. */
export interface AstEntryNode extends AstNodeBase {
  kind: 'entry';
  style: CollectionStyle;
  key: AstScalarNode;
  /** При `key:` без содержимого – implicit скаляр со значением null. */
  value: AstNode;
}

export interface AstMappingNode extends AstNodeBase {
  kind: 'mapping';
  style: CollectionStyle;
  entries: AstEntryNode[];
}

export interface AstSequenceNode extends AstNodeBase {
  kind: 'sequence';
  style: CollectionStyle;
  items: AstNode[];
}

/** Корень документа; пустой файл даёт implicit null-скаляр в root. */
export interface AstDocumentNode extends AstNodeBase {
  kind: 'document';
  root: AstNode;
}

export type AstNode =
  AstDocumentNode | AstMappingNode | AstEntryNode | AstSequenceNode | AstScalarNode;

/** Ошибка синтаксиса; парсер не бросает исключение, а достраивает дерево. */
export interface AstParseError {
  message: string;
  /** Диапазон проблемного текста (нулевой – в точке ожидания). */
  range: AstRange;
  /** Номер строки, 1-_based. */
  line: number;
}

export interface YamlParseResult {
  document: AstDocumentNode;
  /**
   * Пусто ⇔ документ полностью соответствует тому, что принял бы
   * `CYamlImportReader::read()`. Непусто – дерево частичное.
   */
  errors: AstParseError[];
}

/**
 * Реализация контракта: `src/core/parse/yaml.ts`.
 *
 * `parseYaml(text: string): YamlParseResult` – единственный вход для
 * последующих задач. Незакрытый в конце текста скаляр/блок/поток парсер
 * завершает на EOF с ошибкой, сохраняя разобранное до этой точки.
 */
export type ParseYaml = (text: string) => YamlParseResult;
