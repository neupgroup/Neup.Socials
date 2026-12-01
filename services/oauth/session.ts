
import { cookies } from 'next/headers';
import { self } from '@neup/logica/account/self';

/**
 * Returns the authenticated Neup account ID from the server-side auth cookie.
 * Never accepts an account ID supplied by the browser.
 */
export async function getAuthenticatedAccountId(): Promise<string> {
  const authToken = (await cookies()).get('auth')?.value;

  if (!authToken) {
    throw new Error('Authentication required. Please sign in again.');
  }

  const authentication = await self.isAuthenticated('local', authToken);

  if (!authentication.authenticated || !('payload' in authentication)) {
    throw new Error('Invalid or expired authentication session.');
  }

  const accountId = authentication.payload.aid?.trim();

  if (!accountId) {
    throw new Error('Authenticated account ID could not be resolved.');
  }

  return accountId;
}
