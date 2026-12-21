/**
 * A queue's device URI as the Add and Duplicate dialogs show it: an address,
 * a protocol and a port, or the whole URI when it doesn't fit those boxes.
 */

export type ProtocolType = 'socket' | 'ipp' | 'ipps' | 'lpd' | 'everywhere' | 'custom';

/** Each protocol's name in the dropdown, the port and path it starts with, and the line shown under the address. */
export const PROTOCOLS: { id: ProtocolType; label: string; port?: string; path?: string; hint: string }[] = [
  { id: 'socket', label: 'AppSocket', port: '9100', hint: 'AppSocket sends jobs straight to port 9100 and suits almost every network printer.' },
  { id: 'ipp', label: 'IPP', port: '631', path: 'ipp/print', hint: 'Internet Printing Protocol, usually on port 631.' },
  { id: 'ipps', label: 'IPPS', port: '443', path: 'ipp/print', hint: 'IPP over TLS, so jobs travel encrypted.' },
  { id: 'lpd', label: 'LPD', port: '515', path: 'raw', hint: 'Line Printer Daemon, for older printers and print servers.' },
  { id: 'everywhere', label: 'AirPrint', hint: 'AirPrint (IPP Everywhere) needs no driver: CUPS asks the printer what it can do.' },
  { id: 'custom', label: 'Custom URI', hint: 'Any CUPS device URI, such as usb:// or lpd:// with your own queue.' },
];

/** Protocols whose URI includes the port, so the Port field is shown. */
export const USES_PORT: ProtocolType[] = ['socket', 'ipp', 'ipps'];

export interface DeviceAddress {
  protocol: ProtocolType;
  host: string;
  /** Empty leaves the port out, so the protocol's usual port is used. */
  port: string;
  /** The part after the host, such as ipp/print or an LPD queue name. */
  path: string;
  /** The whole URI, used when protocol is 'custom'. */
  customURI: string;
}

/** The device URI for an address, or '' while the address is missing. */
export function buildDeviceURI(a: DeviceAddress): string {
  if (a.protocol === 'custom') return a.customURI.trim();
  const host = a.host.trim();
  if (!host) return '';
  const port = a.port.trim();
  const path = a.path.replace(/^\/+/, '');
  const withPort = port ? `${host}:${port}` : host;
  switch (a.protocol) {
    case 'socket':
      return `socket://${withPort}`;
    case 'ipp':
    case 'ipps':
      return `${a.protocol}://${withPort}/${path || 'ipp/print'}`;
    case 'lpd':
      return `lpd://${host}/${path || 'raw'}`;
    case 'everywhere':
      return `ipp://${host}/ipp/print`;
  }
}

/**
 * Splits a device URI into the dialog's boxes. Anything the boxes can't
 * represent exactly (another scheme, a user name, a query, a fragment) comes
 * back as a custom URI, so rebuilding it never changes it.
 */
export function parseDeviceURI(uri: string): DeviceAddress {
  const custom: DeviceAddress = { protocol: 'custom', host: '', port: '', path: '', customURI: uri };
  const m = /^(socket|ipps?|lpd):\/\/([^/?#@]+)(\/[^?#]*)?$/i.exec(uri.trim());
  if (!m) return custom;
  const scheme = m[1].toLowerCase() as 'socket' | 'ipp' | 'ipps' | 'lpd';
  const hp = /^(\[[0-9A-Fa-f:.]+\]|[^:[\]]+)(?::(\d{1,5}))?$/.exec(m[2]);
  if (!hp) return custom;
  const host = hp[1];
  const port = hp[2] ?? '';
  const path = (m[3] ?? '').replace(/^\//, '');
  const parsed: DeviceAddress = { protocol: scheme, host, port, path, customURI: '' };
  if (scheme === 'socket' && path) return custom;
  if (scheme === 'lpd' && port) return custom;
  // Only keep the split when putting it back together gives the same URI.
  // A lone slash after an AppSocket address (socket://host/) means nothing to
  // CUPS, so it doesn't count as a difference. The original URI is sent back
  // untouched unless a box is changed, so the slash is kept in that case.
  const original = scheme === 'socket' ? uri.trim().replace(/\/$/, '') : uri.trim();
  return buildDeviceURI(parsed) === original ? parsed : custom;
}
