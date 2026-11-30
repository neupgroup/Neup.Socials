/**
 * @fileoverview This file contains a server action for retrieving a connected account by its internal or platform-specific ID.
 * @module services/inbox/account-data
 */

'use server';

import { prisma } from '@neup/core/database/prisma';

/**
 * Retrieves a connected account using its internal record ID or platform-specific ID.
 *
 * Prioritizes the internal account ID before falling back to the platform ID.
 *
 * @param id - The internal connected account ID or platform-specific account ID.
 * @returns The matching connected account, or null if no account is found.
 */
export const getInboxAccount = async (id: string) => {
  const accountById = await prisma.connectedAccount.findUnique({ where: { id } });
  return accountById ?? prisma.connectedAccount.findFirst({ where: { platformId: id } });
};
