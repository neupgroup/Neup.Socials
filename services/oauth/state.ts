
import { dataStore } from '@/services/repositories';
import { generateOAuthStateToken, hashOAuthState } from './crypto';
import { getAuthenticatedAccountId } from './session';

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export const OAUTH_PLATFORMS = [
  'Facebook',
  'Instagram',
  'LinkedIn',
  'TikTok',
  'WhatsApp',
] as const;

export type OAuthPlatform = (typeof OAUTH_PLATFORMS)[number];

export type OAuthStateMetadata = Record<string, unknown>;

export type ConsumedOAuthState = {
  userId: string;
  platform: OAuthPlatform;
  metadata: OAuthStateMetadata | null;
};

/**
 * Creates an OAuth state token for the currently authenticated account.
 * Only its SHA-256 hash is persisted.
 */
export async function createOAuthState(
  platform: OAuthPlatform,
  metadata?: OAuthStateMetadata,
): Promise<string> {
  if (!OAUTH_PLATFORMS.includes(platform)) {
    throw new Error('Unsupported OAuth platform.');
  }

  const userId = await getAuthenticatedAccountId();
  const token = generateOAuthStateToken();
  const stateHash = hashOAuthState(token);

  const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS);

  await dataStore.oauthStates.create({
    stateHash,
    userId,
    platform,
    metadata: metadata ?? undefined,
    expiresAt,
  });

  return token;
}

/**
 * Validates and atomically consumes an OAuth state token.
 * A token can be consumed only once and cannot be used after expiry.
 */
export async function consumeOAuthState(
  token: string,
  expectedPlatform?: OAuthPlatform,
  expectedUserId?: string,
): Promise<ConsumedOAuthState | null> {
  if (
    typeof token !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(token)
  ) {
    return null;
  }

  const stateHash = hashOAuthState(token);

  const record = await dataStore.oauthStates.consume(
    stateHash,
    expectedPlatform,
    expectedUserId,
  );

  if (!record) {
    return null;
  }

  if (
    !OAUTH_PLATFORMS.includes(record.platform as OAuthPlatform) ||
    !record.userId
  ) {
    return null;
  }

  return {
    userId: record.userId,
    platform: record.platform as OAuthPlatform,
    metadata:
      record.metadata &&
      typeof record.metadata === 'object' &&
      !Array.isArray(record.metadata)
        ? (record.metadata as OAuthStateMetadata)
        : null,
  };
}
