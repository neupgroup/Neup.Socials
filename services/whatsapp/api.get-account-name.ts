/**
 * @fileoverview Provides functionality for retrieving WhatsApp Business
 * phone number display names and verification statuses through the Meta Graph API.
 *
 * @module services/whatsapp/api.get-account-name
 */

'use server';

import {
  getWhatsAppGraphApiBaseUrl,
  parseWhatsAppGraphApiResponse,
  getWhatsAppGraphApiErrorMessage,
} from '@/services/whatsapp/graph-api';

/**
 * Represents the display name and name approval status of a WhatsApp
 * Business phone number.
 */
type AccountNameResponse = {
  verified_name: string;
  name_status: 'APPROVED' | 'PENDING_REVIEW' | 'REJECTED';
  id: string;
};

/** The Meta Graph API version used for account name requests. */
const API_VERSION = 'v20.0';

/** The base URL for versioned Meta Graph API requests. */
const GRAPH_API_BASE_URL = getWhatsAppGraphApiBaseUrl(API_VERSION);

/**
 * Parses and validates a WhatsApp Graph API response.
 *
 * Logs API errors and throws an exception when the HTTP request is unsuccessful.
 *
 * @template T The expected successful response type.
 * @param res The HTTP response returned by the Graph API.
 * @returns A promise resolving to the parsed API response.
 * @throws {Error} When the API request is unsuccessful or response parsing fails.
 */
async function handleApiResponse<T>(res: Response): Promise<T> {
  const json = await parseWhatsAppGraphApiResponse<T>(res);

  if (!res.ok) {
    console.error('WhatsApp API Error:', json);
    throw new Error(
      getWhatsAppGraphApiErrorMessage(
        json,
        'An unknown WhatsApp API error occurred.'
      )
    );
  }

  if (json === null) {
    throw new Error('Failed to parse WhatsApp API response.');
  }

  return json;
}

/**
 * Fetches the display name and status for a given WhatsApp Business Phone Number ID.
 *
 * @param phoneNumberId The ID of the phone number.
 * @param accessToken The access token associated with the WhatsApp Business Account.
 * @returns An object with the verified_name and name_status.
 * @throws {Error} When the API request or response parsing fails.
 */
export async function getWhatsAppAccountName(
  phoneNumberId: string,
  accessToken: string
): Promise<AccountNameResponse> {
  const params = new URLSearchParams({
    fields: 'verified_name,name_status',
    access_token: accessToken,
  });

  const res = await fetch(
    `${GRAPH_API_BASE_URL}/${phoneNumberId}?${params.toString()}`
  );

  return handleApiResponse<AccountNameResponse>(res);
}
