/**
 * Content hashing for offline records (proposal §6.6).
 *
 * Records are hashed when created so the sync step can detect tampering or
 * partial writes. SubtleCrypto requires a secure context; on plain HTTP over a
 * LAN address it is unavailable, so we fall back to a deterministic
 * non-cryptographic digest and tag it, rather than failing to record a
 * participant who is standing in front of an official.
 */

export type Digest = { algo: 'sha-256' | 'fnv1a'; value: string };

function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export async function digest(input: string): Promise<Digest> {
  try {
    const bytes = new TextEncoder().encode(input);
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    const hex = [...new Uint8Array(buf)]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return { algo: 'sha-256', value: hex };
  } catch {
    return { algo: 'fnv1a', value: fnv1a(input) };
  }
}

/** Stable serialisation so the same logical record always hashes the same. */
export function canonical(parts: (string | number | boolean | undefined)[]): string {
  return parts.map((p) => (p === undefined ? '' : String(p))).join('\u241f');
}
