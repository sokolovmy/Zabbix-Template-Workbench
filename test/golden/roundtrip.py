#!/usr/bin/env python3
"""Импорт эталона в живой Zabbix и экспорт обратно: эталоном становится то, что вернул Zabbix.

    ZABBIX_URL=http://localhost:8080/api_jsonrpc.php python3 test/golden/roundtrip.py test/golden/5.0/template.xml

База должна быть чистой: остатки прошлых импортов дают ложные конфликты.
"""
import json, os, re, sys, urllib.request
from xml.dom import minidom

URL = os.environ.get('ZABBIX_URL', 'http://localhost/api_jsonrpc.php')

def call(method, params, auth=None):
    body = {'jsonrpc': '2.0', 'method': method, 'params': params, 'id': 1}
    headers = {'Content-Type': 'application/json'}
    if auth and float(version) < 6.4:
        body['auth'] = auth
    elif auth:
        headers['Authorization'] = f'Bearer {auth}'
    request = urllib.request.Request(URL, json.dumps(body).encode(), headers)
    reply = json.loads(urllib.request.urlopen(request, timeout=300).read())
    if 'error' in reply:
        sys.exit(f"ERROR {method}: {reply['error'].get('data') or reply['error']['message']}")
    return reply['result']

source = sys.argv[1]
text = open(source, encoding='utf-8').read()
fmt = 'xml' if source.endswith('.xml') else 'yaml'
version = re.search(r"<version>([\d.]+)</version>|^  version: '([\d.]+)'", text, re.M)
version = version.group(1) or version.group(2)
user_field = 'user' if float(version) < 6.4 else 'username'
auth = call('user.login', {user_field: os.environ.get('ZABBIX_USER', 'Admin'),
                           'password': os.environ.get('ZABBIX_PASSWORD', 'zabbix')})
both = {'createMissing': True, 'updateExisting': True}
rules = {k: both for k in ['templates', 'items', 'discoveryRules', 'triggers', 'valueMaps']}
extra = ['groups', 'templateLinkage']
if float(version) < 5.4:
    extra.append('applications')
if float(version) >= 6.2:
    extra = ['template_groups', 'host_groups', 'templateLinkage']
rules.update({k: {'createMissing': True} for k in extra})
call('configuration.import', {'format': fmt, 'source': text, 'rules': rules}, auth)
ids = [t['templateid'] for t in call('template.get', {
    'filter': {'host': ['Golden template', 'Golden linked', 'Golden extra']}, 'output': ['templateid']}, auth)]
out = call('configuration.export', {'format': fmt, 'options': {'templates': ids}}, auth)
pretty = (minidom.parseString(out.encode()).toprettyxml(indent='    ', encoding='UTF-8')
          if fmt == 'xml' else out.encode())
open(sys.argv[2] if len(sys.argv) > 2 else source, 'wb').write(pretty)
print('OK: imported and exported', source)
