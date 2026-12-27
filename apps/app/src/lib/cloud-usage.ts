export const CLOUD_LIMIT = 5 * 1024 ** 3;
export const USED_HEADER = 'X-Glean-Used-Bytes';
export const LIMIT_HEADER = 'X-Glean-Limit-Bytes';

export interface CloudUsage {
  usedBytes: number;
  limitBytes: number;
  warning: 'low' | 'critical' | null;
}

export function usage(usedBytes: number, limitBytes: number): CloudUsage | null {
  if (!Number.isSafeInteger(usedBytes) || !Number.isSafeInteger(limitBytes)
    || limitBytes <= 0 || usedBytes < 0 || usedBytes > limitBytes) return null;
  const fraction = usedBytes / limitBytes;
  return { usedBytes, limitBytes, warning: fraction >= 0.95 ? 'critical' : fraction >= 0.8 ? 'low' : null };
}
