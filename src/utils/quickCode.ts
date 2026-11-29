/**
 * Shared Quick Code generation, formatting, and matching utilities for Nex-PlayNG.
 * Standard format: NEX-XXXX (e.g. NEX-8203).
 */

export function generateNexQuickCode(): string {
  return 'NEX-' + Math.floor(1000 + Math.random() * 9000);
}

/**
 * Formats a Quick Code for user-facing display.
 * Converts legacy 9JA-XXXX or QC-9JA-XXXX prefixes to NEX-XXXX while keeping
 * custom admin codes intact.
 */
export function formatQuickCodeDisplay(code?: string | null): string {
  if (!code || typeof code !== 'string') return '';
  const trimmed = code.trim().toUpperCase();
  if (!trimmed) return '';
  if (/^QC-9JA-/i.test(trimmed)) {
    return trimmed.replace(/^QC-9JA-/i, 'NEX-');
  }
  if (/^9JA-/i.test(trimmed)) {
    return trimmed.replace(/^9JA-/i, 'NEX-');
  }
  return trimmed;
}

/**
 * Compares an input Quick Code against a stored Quick Code.
 * Handles backward compatibility so users entering NEX-8203 match legacy
 * stored 9JA-8203 records (and vice versa).
 */
export function quickCodesMatch(inputCode: string, storedCode: string): boolean {
  const normalizedInput = formatQuickCodeDisplay(inputCode);
  const normalizedStored = formatQuickCodeDisplay(storedCode);
  return Boolean(normalizedInput) && normalizedInput === normalizedStored;
}
