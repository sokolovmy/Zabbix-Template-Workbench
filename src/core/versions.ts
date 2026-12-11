export const SUPPORTED_VERSIONS = [
  '5.0',
  '5.2',
  '5.4',
  '6.0',
  '6.2',
  '6.4',
  '7.0',
  '7.2',
  '7.4',
  '8.0',
  '8.2',
] as const;

export type ZabbixVersion = (typeof SUPPORTED_VERSIONS)[number];

export function isSupportedVersion(version: string): version is ZabbixVersion {
  return (SUPPORTED_VERSIONS as readonly string[]).includes(version);
}
