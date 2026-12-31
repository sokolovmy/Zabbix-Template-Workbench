# Zabbix Template Workbench

Edit Zabbix templates in VS Code without remembering the file format: an object tree and a
Zabbix-like property form stay in sync with the text, and the file is checked as you type.

Supports **Zabbix 5.0 – 8.2**, in **YAML, XML and JSON**. No Zabbix server, PHP or other
extensions are required.

## Features

- **Object tree** – templates, items, triggers, discovery rules and prototypes, value maps.
- **Property form** – fields, tables, preprocessing steps and discovery overrides laid out
  like the Zabbix UI, showing only what the version of your file supports. Changes are written
  to the file right away; undo with `Ctrl+Z`.
- **Validation** against the Zabbix import format, with quick fixes, and warnings about trigger
  dependencies and value maps that do not exist.
- **Completion and hints** for keys and values, trigger expressions, macros and JavaScript.
- **Highlighting** of item keys, expressions, formulas and embedded JavaScript and JSON.
- **Safe rename and delete** – references are updated, and you see what else is affected
  before a cascading delete.

## Getting started

1. Open a template exported from Zabbix (`zabbix_export` in YAML, XML or JSON).
2. Click the **Zabbix Template Workbench** icon in the Activity Bar to see the object tree.
3. Select an object: its form appears in the **Properties** panel.

Text fields are written when you leave them (or press `Enter` / `Ctrl+S`); lists, buttons and
checkboxes are written immediately. Saving the file is up to you.

## Good to know

- Graphs, screens, dashboards and web scenarios have no forms; edit them as text.
- Global macros are stored on the Zabbix server, so completion offers only macros used in the
  file.
- Zabbix 5.0 and 5.2 keep value maps in a global **Value maps** branch of the tree.

## License

AGPL-3.0-only. Source code and issues:
<https://github.com/sokolovmy/Zabbix-Template-Workbench>
