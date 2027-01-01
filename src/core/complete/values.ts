/** Подсказки значений полей: ключи по типу элемента и единицы измерения. */
const words = (s: string): string[] => s.split(' ');

export const ITEM_KEYS: Record<string, string[]> = {
  SIMPLE: words(
    'icmpping[<target>,<packets>,<interval>,<size>,<timeout>] icmppingloss[<target>] icmppingsec[<target>,,,,,<mode>] net.tcp.service[service,<ip>,<port>] net.tcp.service.perf[service,<ip>,<port>] net.udp.service[service,<ip>,<port>] net.udp.service.perf[service,<ip>,<port>]',
  ),
  INTERNAL: words(
    'zabbix[boottime] zabbix[uptime] zabbix[items] zabbix[items_unsupported] zabbix[triggers] zabbix[queue,<from>,<to>] zabbix[requiredperformance] zabbix[preprocessing_queue] zabbix[process,<type>,<mode>,<state>] zabbix[rcache,<cache>,<mode>] zabbix[vcache,buffer,<mode>] zabbix[wcache,<cache>,<mode>] zabbix[host,<type>,available] zabbix[host,,items] zabbix[proxy,<name>,lastaccess]',
  ),
  ZABBIX_PASSIVE: words(
    'agent.ping agent.version agent.hostname system.uptime system.uname system.cpu.util[<cpu>,<type>,<mode>] system.cpu.load[<cpu>,<mode>] vm.memory.size[<mode>] vfs.fs.size[fs,<mode>] vfs.fs.discovery vfs.file.contents[file] net.if.in[if,<mode>] net.if.out[if,<mode>] net.if.discovery proc.num[<name>] system.run[command]',
  ),
};
ITEM_KEYS['ZABBIX_ACTIVE'] = [
  ...ITEM_KEYS['ZABBIX_PASSIVE']!,
  'log[file,<regexp>]',
  'eventlog[name]',
];

export const UNITS = words('B Bps bps % s ms uptime unixtime °C V W A Hz rpm packets !');
