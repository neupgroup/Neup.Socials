import { ensureCurrentAccountAction } from '@/services/accounts/actions';

// Load the account snapshot required by the client inbox navigation.
export async function loadInboxLayout() {
  return { account: await ensureCurrentAccountAction() };
}
