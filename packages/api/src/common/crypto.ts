import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

/**
 * Symmetric encryption for credentials we must be able to read back.
 *
 * Used for Apprise URLs, which embed Slack tokens and SMTP passwords. AES-256-GCM
 * rather than CBC so tampering is detected rather than silently decrypting to
 * garbage that then gets POSTed somewhere.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12; // 96 bits, the size GCM is defined for.

/** Encrypt to `iv.tag.ciphertext`, all base64url. */
export function encryptSecret(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join(
    '.',
  );
}

/**
 * Reverse of encryptSecret.
 *
 * Throws on a wrong key or tampered payload rather than returning junk — which
 * is the whole point of the auth tag. In practice the common cause is a
 * rotated ENCRYPTION_KEY, so the message says so.
 */
export function decryptSecret(encoded: string, key: Buffer): string {
  const parts = encoded.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted value: expected iv.tag.ciphertext');
  }
  const [ivPart, tagPart, ciphertextPart] = parts as [string, string, string];

  try {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivPart, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(ciphertextPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new Error(
      'Could not decrypt stored value. This usually means ENCRYPTION_KEY changed since it was saved; ' +
        're-enter the affected notification channel URLs.',
    );
  }
}

/**
 * Hash an API token for storage.
 *
 * Plain SHA-256, not bcrypt: these are 256-bit random strings we generate, so
 * there is no low-entropy password to protect against brute force, and token
 * lookup happens on every CI request where a deliberately slow hash would hurt.
 */
export function hashApiToken(plaintext: string): string {
  return createHash('sha256').update(plaintext).digest('hex');
}

/** Generate a token: a readable prefix plus 32 random bytes. */
export function generateApiToken(): { plaintext: string; prefix: string; hash: string } {
  const secret = randomBytes(32).toString('base64url');
  const plaintext = `trt_${secret}`;
  return {
    plaintext,
    prefix: plaintext.slice(0, 12),
    hash: hashApiToken(plaintext),
  };
}

/** A public, non-guessable project key for a website's recorder snippet. */
export function generateProjectKey(): string {
  return `trp_${randomBytes(18).toString('base64url')}`;
}

/** Constant-time string comparison, for anything an attacker can probe. */
export function safeEqual(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, 'utf8');
  const bufferB = Buffer.from(b, 'utf8');
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}
