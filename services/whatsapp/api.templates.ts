/**
 * WhatsApp approved message-template API operations.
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

const API_VERSION = 'v25.0';
const GRAPH_API_BASE_URL = getWhatsAppGraphApiBaseUrl(API_VERSION);

export type WhatsAppTemplateComponent = {
  type?: string;
  format?: string;
  text?: string;
  example?: {
    header_text?: string[] | string[][];
    body_text?: string[][];
  };
  buttons?: Array<{
    type?: string;
    otp_type?: string;
    text?: string;
    url?: string;
  }>;
};

export type WhatsAppMessageTemplate = {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  components: WhatsAppTemplateComponent[];
};

type TemplateListResponse = {
  data?: WhatsAppMessageTemplate[];
  paging?: {
    cursors?: {
      after?: string;
    };
  };
};

type SendTemplateResponse = {
  messaging_product: 'whatsapp';
  contacts?: Array<{ input: string; wa_id: string }>;
  messages?: Array<{ id: string }>;
};

export async function getWhatsAppMessageTemplates(
  accessToken: string,
  wabaId: string,
): Promise<WhatsAppMessageTemplate[]> {
  if (!accessToken || !wabaId) {
    throw new Error('WhatsApp access token or Business Account ID is missing.');
  }

  const templates: WhatsAppMessageTemplate[] = [];
  const seenCursors = new Set<string>();
  let after: string | undefined;

  // Bound pagination so an unexpected API response cannot cause an endless loop.
  for (let pageNumber = 0; pageNumber < 10; pageNumber += 1) {
    const url = new URL(`${GRAPH_API_BASE_URL}/${encodeURIComponent(wabaId)}/message_templates`);
    url.searchParams.set('fields', 'id,name,status,category,language,components');
    url.searchParams.set('limit', '100');

    if (after) url.searchParams.set('after', after);

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });

    const payload = await parseWhatsAppGraphApiResponse<TemplateListResponse>(response);

    if (!response.ok) {
      throw new Error(
        getWhatsAppGraphApiErrorMessage(
          payload,
          'Unable to retrieve WhatsApp message templates.',
        ),
      );
    }

    if (!payload) {
      throw new Error('Unable to parse WhatsApp template response.');
    }

    if (Array.isArray(payload.data)) {
      templates.push(...payload.data);
    }

    const nextCursor = payload.paging?.cursors?.after;

    if (
      !nextCursor ||
      nextCursor === after ||
      seenCursors.has(nextCursor) ||
      !payload.data?.length
    ) {
      break;
    }

    seenCursors.add(nextCursor);
    after = nextCursor;
  }

  return templates;
}

export async function sendWhatsAppTemplateMessage(
  accessToken: string,
  phoneNumberId: string,
  recipient: WhatsAppRecipient,
  template: {
    name: string;
    language: string;
    requiresPhoneNumber?: boolean;
    components?: Array<{
      type: 'header' | 'body';
      parameters: Array<{ type: 'text'; text: string }>;
    }>;
  },
  messagingAccountId?: string,
): Promise<SendTemplateResponse> {
  if (!accessToken || !phoneNumberId) {
    throw new Error('WhatsApp credentials or recipient are missing.');
  }

  const recipientFields = assertWhatsAppRecipient(recipient);

  if (template.requiresPhoneNumber && !recipientFields.to) {
    throw new Error(
      'One-tap, zero-tap, and copy-code WhatsApp authentication templates require a phone number and cannot be sent to a BSUID-only recipient.',
    );
  }

  if (!template.name || !template.language) {
    throw new Error('Template name and language are required.');
  }

  const endpoint = `${GRAPH_API_BASE_URL}/${phoneNumberId}/messages`;

  const response = await fetch(endpoint, {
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
      type: 'template',
      template: {
        name: template.name,
        language: { code: template.language },
        ...(template.components?.length
          ? { components: template.components }
          : {}),
      },
    }),
  });

  const payload = await parseWhatsAppGraphApiResponse<SendTemplateResponse & {
    error?: { message?: string };
  }>(response);

  if (!response.ok) {
    throw new Error(
      getWhatsAppGraphApiErrorMessage(
        payload,
        'Unable to send WhatsApp template message.',
      ),
    );
  }

  if (!payload) {
    throw new Error('Unable to parse WhatsApp template send response.');
  }

  return payload;
}
