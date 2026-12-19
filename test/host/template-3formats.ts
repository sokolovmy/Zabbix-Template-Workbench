/**
 * Карточка Y6: один логический шаблон в трёх форматах (yaml, xml, json).
 * Одинаковый шаблон в трёх записях – для параметризованных тестов дополнения
 * и синхронизации дерева с текстом: данные совпадают, отличается только
 * сериализация.
 */
export type Format = 'yaml' | 'xml' | 'json';

export const FORMATS: readonly Format[] = ['yaml', 'xml', 'json'];

/** UUID триггера – ID узла модели в тестах синхронизации. */
export const TRIGGER_ID = '2123456789ab4def8123456789abcdef';

export const TEMPLATE: Record<Format, string> = {
  yaml: `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: 7df96b18c230490a9a0a9e2307226338
      name: Templates
  templates:
    - uuid: 0123456789ab4def8123456789abcdef
      template: T
      name: T
      groups:
        - name: Templates
      items:
        - uuid: 1123456789ab4def8123456789abcdef
          name: Item one
          key: item.one
          triggers:
            - uuid: ${TRIGGER_ID}
              expression: 'last(/T/item.one)=0'
              name: Trigger one
              priority: INFO
`,
  xml: `<?xml version="1.0" encoding="UTF-8"?>
<zabbix_export>
    <version>8.2</version>
    <template_groups>
        <template_group>
            <uuid>7df96b18c230490a9a0a9e2307226338</uuid>
            <name>Templates</name>
        </template_group>
    </template_groups>
    <templates>
        <template>
            <uuid>0123456789ab4def8123456789abcdef</uuid>
            <template>T</template>
            <name>T</name>
            <groups>
                <group>
                    <name>Templates</name>
                </group>
            </groups>
            <items>
                <item>
                    <uuid>1123456789ab4def8123456789abcdef</uuid>
                    <name>Item one</name>
                    <key>item.one</key>
                    <triggers>
                        <trigger>
                            <uuid>${TRIGGER_ID}</uuid>
                            <expression>last(/T/item.one)=0</expression>
                            <name>Trigger one</name>
                            <priority>INFO</priority>
                        </trigger>
                    </triggers>
                </item>
            </items>
        </template>
    </templates>
</zabbix_export>
`,
  json: `{
    "zabbix_export": {
        "version": "8.2",
        "template_groups": [{"uuid": "7df96b18c230490a9a0a9e2307226338", "name": "Templates"}],
        "templates": [
            {
                "uuid": "0123456789ab4def8123456789abcdef",
                "template": "T",
                "name": "T",
                "groups": [{"name": "Templates"}],
                "items": [
                    {
                        "uuid": "1123456789ab4def8123456789abcdef",
                        "name": "Item one",
                        "key": "item.one",
                        "triggers": [
                            {
                                "uuid": "${TRIGGER_ID}",
                                "expression": "last(/T/item.one)=0",
                                "name": "Trigger one",
                                "priority": "INFO"
                            }
                        ]
                    }
                ]
            }
        ]
    }
}
`,
};
