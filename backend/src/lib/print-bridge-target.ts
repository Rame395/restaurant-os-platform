export type ParsedPrinterTarget =
  | { kind: 'tcp'; host: string; port: number }
  | { kind: 'file'; path: string }
  | { kind: 'dry-run' };

export function parsePrinterTarget(raw: string | undefined | null): ParsedPrinterTarget {
  const trimmed = raw?.trim() || 'dry-run';
  if (trimmed === 'dry-run') {
    return { kind: 'dry-run' };
  }
  if (trimmed.toLowerCase().startsWith('tcp://')) {
    const rest = trimmed.slice(6);
    const colonIdx = rest.lastIndexOf(':');
    if (colonIdx > 0) {
      const host = rest.slice(0, colonIdx).trim();
      const port = Number(rest.slice(colonIdx + 1).trim());
      if (host && Number.isInteger(port) && port >= 1 && port <= 65535) {
        return { kind: 'tcp', host, port };
      }
    }
    if (rest.trim()) {
      return { kind: 'tcp', host: rest.trim(), port: 9100 };
    }
    throw new Error(`Invalid TCP printer target "${trimmed}" (expected tcp://HOST:9100)`);
  }
  if (trimmed.toLowerCase().startsWith('file://')) {
    const targetPath = trimmed.slice(7).trim();
    if (!targetPath) {
      throw new Error(`Invalid file printer target "${trimmed}"`);
    }
    return { kind: 'file', path: targetPath };
  }
  return { kind: 'file', path: trimmed };
}
