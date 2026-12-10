/**
 * @fileoverview This file contains functions for managing connected accounts in the data store.
 * @module services/accounts
 */

"use server";

import { dataStore } from "@/services/repositories";
import { logError } from "@/services/error-logging";
import { encrypt } from "@neup/core/helpers/crypto";
import { revalidatePath } from "next/cache";
import { getAuthenticatedAccountId } from "@/services/oauth/session";

/** Lists connected accounts, with optional filtering and pagination handled by the data store. */
export const listAccounts = dataStore.accounts.list;

/** Counts connected accounts matching the given filters. */
export const countAccounts = dataStore.accounts.count;

/** Fetches a single connected account by its ID. */
export const getAccount = dataStore.accounts.getById;

/** Fetches several connected accounts by their IDs. */
export const getAccountsByIds = dataStore.accounts.getByIds;

/** Fetches all connected WhatsApp accounts. */
export const getWhatsAppAccounts = dataStore.accounts.getWhatsAppAccounts;

/** Finds a connected account by its owner and its ID on the platform. */
export const findAccountByOwnerPlatformId =
  dataStore.accounts.findByOwnerPlatformId;

/** Finds connected accounts by platform and platform ID. */
export const findAccountsByPlatformId =
  dataStore.accounts.findByPlatformPlatformId;

/** Finds all connected accounts matching a platform and platform ID filter. */
export const findManyAccountsByPlatformId =
  dataStore.accounts.findManyByPlatformPlatformId;

/** Finds a connected WhatsApp account. */
export const findWhatsAppAccount = dataStore.accounts.findWhatsAppAccount;

/** Creates a new connected account. */
export const createAccount = dataStore.accounts.create;

/** Updates an existing connected account. */
export const updateAccount = dataStore.accounts.update;

/** Deletes a connected account. */
export const deleteAccount = dataStore.accounts.delete;

/** Creates or updates a connected account, matched by owner and platform ID. */
export const upsertAccountByOwnerPlatformId =
  dataStore.accounts.upsertByOwnerPlatformId;

/** Lists all local accounts stored in this app. */
export const listLocalAccounts = dataStore.localAccounts.list;

/** Fetches a single local account by its ID. */
export const getLocalAccount = dataStore.localAccounts.getById;

/** Updates an existing local account. */
export const updateLocalAccount = dataStore.localAccounts.update;

/**
 * Deletes a connected account only if it belongs to the authenticated user.
 */
export async function disconnectAccountAction(
  id: string,
): Promise<{ success: boolean; error?: string }> {
  if (!id) {
    return { success: false, error: "No account ID provided." };
  }

  try {
    const authenticatedOwner = await getAuthenticatedAccountId();
    const account = await dataStore.accounts.getById(id);

    if (!account || account.owner !== authenticatedOwner) {
      return {
        success: false,
        error: "Account not found or access denied.",
      };
    }

    await dataStore.accounts.delete(id);

    revalidatePath("/accounts");

    return { success: true };
  } catch (error: unknown) {
    await logError({
      process: "disconnectAccountAction",
      location: "Account Actions",
      errorMessage: error instanceof Error ? error.message : "Unknown error",
      context: { accountId: id },
    });

    return {
      success: false,
      error: "Failed to disconnect the account.",
    };
  }
}

/**
 * Updates the encrypted access token only for the authenticated user's
 * WhatsApp account.
 */
export async function updateWhatsAppTokenAction(
  id: string,
  newAccessToken: string,
): Promise<{ success: boolean; error?: string }> {
  if (!id || !newAccessToken?.trim()) {
    return {
      success: false,
      error: "Account ID and new token are required.",
    };
  }

  try {
    const authenticatedOwner = await getAuthenticatedAccountId();
    const account = await dataStore.accounts.getById(id);

    if (
      !account ||
      account.owner !== authenticatedOwner ||
      account.platform !== "WhatsApp"
    ) {
      return {
        success: false,
        error: "WhatsApp account not found or access denied.",
      };
    }

    const encryptedToken = await encrypt(newAccessToken);

    await dataStore.accounts.update(id, {
      encryptedToken,
      updatedAt: new Date(),
    });

    revalidatePath(`/accounts/${id}`);

    return { success: true };
  } catch (error: unknown) {
    await logError({
      process: "updateWhatsAppTokenAction",
      location: "Account Actions",
      errorMessage: error instanceof Error ? error.message : "Unknown error",
      context: { accountId: id },
    });

    return {
      success: false,
      error: "Failed to update the access token.",
    };
  }
}
