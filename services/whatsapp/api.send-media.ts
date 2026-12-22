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

const API_VERSION = 'v25.0';
const GRAPH_API_BASE = getWhatsAppGraphApiBaseUrl(API_VERSION);

export type WhatsAppOutgoingMediaType =
  | 'image'
  | 'video'
  | 'audio'
  | 'document';

type GraphMessageResponse = {
  messages?: Array<{ id?: string }>;
};

async function parseResponse<T>(response: Response): Promise<T> {
  const result = await parseWhatsAppGraphApiResponse<T & {
    error?: { message?: string };
  }>(response);

  if (!response.ok || !result) {
    throw new Error(
      getWhatsAppGraphApiErrorMessage(
        result,
        `WhatsApp API request failed (${response.status}).`,
      ),
    );
  }

  return result;
}

/** Uploads a file to the WhatsApp Cloud API and returns its media ID. */
export async function uploadWhatsAppMedia(params: {
  accessToken: string;
  phoneNumberId: string;
  file: File;
  mimeType: string;
  fileName: string;
}): Promise<string> {
  const { accessToken, phoneNumberId, file, mimeType, fileName } = params;

  if (!accessToken || !phoneNumberId) {
    throw new Error('WhatsApp account credentials are missing.');
  }

  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', mimeType);
  form.append('file', file, fileName);

  const response = await fetch(
    `${GRAPH_API_BASE}/${encodeURIComponent(phoneNumberId)}/media`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: form,
      cache: 'no-store',
      signal: AbortSignal.timeout(120000),
    },
  );

  const result = await parseResponse<{ id?: string }>(response);

  if (!result.id) {
    throw new Error('WhatsApp did not return an uploaded media ID.');
  }

  return result.id;
}

/** Sends an uploaded WhatsApp media ID to a contact. */
export async function sendWhatsAppMediaMessage(params: {
  accessToken: string;
  phoneNumberId: string;
  messagingAccountId?: string;
  recipient: WhatsAppRecipient;
  mediaId: string;
  mediaType: WhatsAppOutgoingMediaType;
  caption?: string;
  fileName?: string;
}): Promise<string> {
  const {
    accessToken,
    phoneNumberId,
    messagingAccountId,
    recipient,
    mediaId,
    mediaType,
    caption,
    fileName,
  } = params;

  const recipientFields = assertWhatsAppRecipient(recipient);

  const mediaObject: Record<string, string> = { id: mediaId };

  if (
    caption &&
    ['image', 'video', 'document'].includes(mediaType)
  ) {
    mediaObject.caption = caption;
  }

  if (mediaType === 'document' && fileName) {
    mediaObject.filename = fileName;
  }

  const response = await fetch(
    `${GRAPH_API_BASE}/${encodeURIComponent(phoneNumberId)}/messages`,
    {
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
        recipient_type: 'individual',
        ...recipientFields,
        type: mediaType,
        [mediaType]: mediaObject,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(60000),
    },
  );

  const result = await parseResponse<GraphMessageResponse>(response);
  const messageId = result.messages?.[0]?.id;

  if (!messageId) {
    throw new Error('WhatsApp did not return a sent message ID.');
  }

  return messageId;
}
