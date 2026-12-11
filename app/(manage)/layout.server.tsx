import identityConfig from '@base/identity.json';
import assetsConfig from '@base/assets.json';
import { ensureCurrentAccountAction } from '@/services/accounts/actions';
import { makeAppPath } from '@neup/core/appconfig';

// Load server-owned management shell data before rendering the client layout.
export async function loadManagementLayout() {
  const account = await ensureCurrentAccountAction();

  return {
    appName: identityConfig.name,
    appImage: makeAppPath(assetsConfig.logo.main),
    account,
  };
}
