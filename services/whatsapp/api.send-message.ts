/**
 * @fileoverview Provides functionality for sending WhatsApp text messages
 * through the Meta Graph API and handling messaging API responses.
 *
 * @module services/whatsapp/api.send-message
 */

'use server';

import {
  getWhatsAppGraphApiBaseUrl,
  parseWhatsAppGraphApiResponse,
  getWhatsAppGraphApiErrorMessage,
} from '@/services/whatsapp/graph-api';
import {
  assertWhatsAppRecipient,
  type WhatsAppRecipient,
} from '@/services/whatsapp/recipient';

/**
 * Represents a successful WhatsApp message submission response,
 * including recipient information and generated message identifiers.
 */
type SendMessageResponse = {
  messaging_product: 'whatsapp';
  contacts: {
    input: string;
    wa_id: string;
  }[];
  messages: {
    id: string;
  }[];
};

/** The Meta Graph API version used for messaging requests. */
const API_VERSION = 'v25.0';

/** The base URL for versioned Meta Graph API requests. */
const GRAPH_API_BASE_URL = getWhatsAppGraphApiBaseUrl(API_VERSION);

/**
 * Parses and validates a WhatsApp messaging API response.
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
 * Sends a text message to a WhatsApp user.
 *
 * @param accessToken The WhatsApp Business access token.
 * @param phoneNumberId The ID of the phone number sending the message.
 * @param recipient The recipient phone number and/or business-scoped user ID.
 * @param message The text message to send.
 * @returns The response from the WhatsApp API.
 * @throws {Error} When the access token or phone number ID is missing,
 * the API request fails, or the response cannot be parsed.
 */
export async function sendTextMessage(
  accessToken: string,
  phoneNumberId: string,
  recipient: WhatsAppRecipient,
  message: string,
  messagingAccountId?: string
): Promise<SendMessageResponse> {
  if (!phoneNumberId || !accessToken) {
    throw new Error('WhatsApp access token or phone number ID are missing.');
  }

  const recipientFields = assertWhatsAppRecipient(recipient);

  const endpoint = `${GRAPH_API_BASE_URL}/${phoneNumberId}/messages`;

  const body = {
    messaging_product: 'whatsapp',
    ...(messagingAccountId ? { messaging_account_id: messagingAccountId } : {}),
    ...recipientFields,
    type: 'text',
    text: {
      body: message,
    },
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  return handleApiResponse<SendMessageResponse>(res);
}


export type WhatsAppInteractiveDraft =
  | {
      type: 'button';
      body: string;
      options: string[];
    }
  | {
      type: 'list';
      body: string;
      options: string[];
      buttonText?: string;
    };

/**
 * Sends a WhatsApp interactive button or list message.
 * Input validation is performed by the authenticated API route.
 */
export async function sendWhatsAppInteractiveMessage(
  accessToken: string,
  phoneNumberId: string,
  recipient: WhatsAppRecipient,
  message: WhatsAppInteractiveDraft,
  messagingAccountId?: string,
): Promise<SendMessageResponse> {
  if (!accessToken || !phoneNumberId) {
    throw new Error('WhatsApp credentials or recipient are missing.');
  }

  const recipientFields = assertWhatsAppRecipient(recipient);

  const interactive =
    message.type === 'button'
      ? {
          type: 'button',
          body: { text: message.body },
          action: {
            buttons: message.options.map((title, index) => ({
              type: 'reply',
              reply: {
                id: `button_${index + 1}`,
                title,
              },
            })),
          },
        }
      : {
          type: 'list',
          body: { text: message.body },
          action: {
            button: message.buttonText || 'Choose an option',
            sections: [
              {
                title: 'Options',
                rows: message.options.map((title, index) => ({
                  id: `list_${index + 1}`,
                  title,
                })),
              },
            ],
          },
        };

  const endpoint = `${GRAPH_API_BASE_URL}/${phoneNumberId}/messages`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      ...(messagingAccountId
        ? { messaging_account_id: messagingAccountId }
        : {}),
      ...recipientFields,
      type: 'interactive',
      interactive,
    }),
  });

  return handleApiResponse<SendMessageResponse>(res);
}
