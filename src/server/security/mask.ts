/**
 * Secret detection + masking primitives (SPEC §11.4). Used by the `redact` pass
 * for list-view `meta` only — raw file content via /api/file is never masked.
 */
import { SECRET_KEY_PATTERN, SECRET_VALUE_PATTERNS, SECRET_MASK } from '../../shared/constants.js';

export function isSecretKey(key: string): boolean {
  return SECRET_KEY_PATTERN.test(key);
}

export function isSecretValue(value: string): boolean {
  return SECRET_VALUE_PATTERNS.some((re) => re.test(value));
}

/**
 * Deep-clone `value`, masking any string whose key looks secret or whose value
 * matches a known secret shape. Pure — does not mutate the input.
 */
export function maskSecrets(value: unknown, keyIsSecret = false): unknown {
  if (typeof value === 'string') {
    return keyIsSecret || isSecretValue(value) ? SECRET_MASK : value;
  }
  if (Array.isArray(value)) {
    return value.map((v) => maskSecrets(v, keyIsSecret));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = maskSecrets(v, isSecretKey(k));
    }
    return out;
  }
  return value;
}
