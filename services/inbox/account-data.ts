/**
 * @fileoverview This file contains a server action for retrieving a connected account by its internal or platform-specific ID.
 * @module services/inbox/account-data
 */

'use server';

import { prisma } from '@neup/core/database/prisma';
import { getAuthenticatedAccountId } from '@/services/oauth/session';
import { ensureCurrentAccountAction } from '@/services/accounts/actions';

/**
 * Retrieves a connected account using its internal record ID or platform-specific ID.
 *
 * Prioritizes the internal account ID before falling back to the platform ID.
 *
 * @param id - The internal connected account ID or platform-specific account ID.
 * @returns The matching connected account, or null if no account is found.
 */
export const getInboxAccount = async (id: string, platform: string) => {
  const accountId = await getAuthenticatedAccountId();
  const currentAccount = await ensureCurrentAccountAction();

  const owners = [accountId, currentAccount?.neupId].filter(
    (value): value is string => Boolean(value),
  );

  const accountWhere = {
    platform,
    owner: { in: owners },
  };

  const accountById = await prisma.connectedAccount.findFirst({
    where: { ...accountWhere, id },
  });

  return accountById ?? prisma.connectedAccount.findFirst({
    where: { ...accountWhere, platformId: id },
  });
};

type InboxAccountReference = {
  id: string;
  platform: string;
  platformId: string | null;
};

/**
 * Checks whether a channel belongs to this account.
 * Legacy platform IDs are accepted only when globally unique.
 */
export async function isInboxChannelOwnedByAccount(
  channelId: string,
  account: InboxAccountReference,
): Promise<boolean> {
  if (channelId === account.id) return true;
  if (!account.platformId || channelId !== account.platformId) return false;

  const matches = await prisma.connectedAccount.findMany({
    where: {
      platform: account.platform,
      platformId: account.platformId,
    },
    select: { id: true },
  });

  return matches.length === 1 && matches[0].id === account.id;
}

/**
 * Retrieves a conversation only when it belongs to the supplied account.
 */
export async function getOwnedInboxConversation(
  conversationId: string,
  account: InboxAccountReference,
) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
  });

  if (
    !conversation ||
    conversation.platform.toLowerCase() !== account.platform.toLowerCase() ||
    !(await isInboxChannelOwnedByAccount(conversation.channelId, account))
  ) {
    return null;
  }

  return conversation;
}
