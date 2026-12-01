
import crypto from 'crypto';

/**
 * Generates a cryptographically secure OAuth state token.
 */
export function generateOAuthStateToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Creates a SHA-256 hash of an OAuth state token.
 * Only the hash should be stored in the database.
 */
export function hashOAuthState(state: string): string {
  return crypto.createHash('sha256').update(state).digest('hex');
}
