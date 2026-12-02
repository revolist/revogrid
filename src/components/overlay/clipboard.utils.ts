import type { ClipboardConfig } from '@type';

export function getRangeFillClipboardData(
  data: string[][],
  useClipboard: boolean | ClipboardConfig,
): string[][] | null {
  if (!isClipboardRangeFillEnabled(useClipboard)) {
    return null;
  }

  return data.length === 1 && data[0]?.length === 1 ? data : null;
}

export function isClipboardRangeFillEnabled(
  useClipboard: boolean | ClipboardConfig,
): boolean {
  return (
    typeof useClipboard === 'object' && useClipboard.rangeFill === true
  );
}
