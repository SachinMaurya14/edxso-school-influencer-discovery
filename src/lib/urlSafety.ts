/**
 * Validates that an external URL uses an explicit http/https scheme and is not
 * an illustrative placeholder domain (.invalid). Prevents unsafe javascript:/data: links.
 */
export function isSafeExternalUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (parsed.hostname.endsWith('.invalid') || parsed.hostname === 'example.invalid') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
