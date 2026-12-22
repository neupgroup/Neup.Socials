import { NextResponse } from 'next/server';
import { prisma } from '@neup/core/database/prisma';
import { decrypt } from '@neup/core/helpers/crypto';
import { getAuthenticatedAccountId } from '@/services/oauth/session';
import {
  getInboxAccount,
  getOwnedInboxConversation,
} from '@/services/inbox/account-data';
import {
  getWhatsAppMessageTemplates,
  sendWhatsAppTemplateMessage,
  type WhatsAppMessageTemplate,
} from '@/services/whatsapp/api.templates';
import {
  analyzeWhatsAppTemplate,
  isPhoneRequiredWhatsAppAuthenticationTemplate,
  renderWhatsAppTemplateText,
} from '@/services/whatsapp/template-utils';
import {
  resolveWhatsAppRecipient,
  WhatsAppRecipientError,
} from '@/services/whatsapp/recipient';

export const runtime = 'nodejs';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateParameters(
  value: unknown,
  expected: number,
  label: string,
): string[] {
  if (expected === 0) {
    if (value !== undefined && (!Array.isArray(value) || value.length !== 0)) {
      throw new Error(`${label} parameters were not expected.`);
    }
    return [];
  }

  if (!Array.isArray(value) || value.length !== expected) {
    throw new Error(`Please provide all ${expected} ${label} template value(s).`);
  }

  const parameters = value.map((item) =>
    typeof item === 'string' ? item.trim() : ''
  );

  if (parameters.some((item) => !item || item.length > 1024)) {
    throw new Error(`${label} values must be non-empty and 1024 characters or fewer.`);
  }

  return parameters;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const origin = request.headers.get('origin');

    if (!origin || new URL(origin).host !== new URL(request.url).host) {
      return NextResponse.json(
        { success: false, error: 'Invalid request origin.' },
        { status: 403 },
      );
    }

    try {
      await getAuthenticatedAccountId();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Authentication required.' },
        { status: 401 },
      );
    }

    const { id: conversationId } = await params;

    let input: unknown;
    try {
      input = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request.' },
        { status: 400 },
      );
    }

    if (!isRecord(input)) {
      return NextResponse.json(
        { success: false, error: 'Invalid template request.' },
        { status: 400 },
      );
    }

    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const language = typeof input.language === 'string' ? input.language.trim() : '';

    if (!name || !language) {
      return NextResponse.json(
        { success: false, error: 'Template name and language are required.' },
        { status: 400 },
      );
    }

    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        channelId: true,
        platform: true,
        contactId: true,
        moreDetails: true,
      },
    });

    if (!conversation || conversation.platform !== 'WhatsApp') {
      return NextResponse.json(
        { success: false, error: 'WhatsApp conversation not found.' },
        { status: 404 },
      );
    }

    const account = await getInboxAccount(conversation.channelId, 'WhatsApp');

    if (
      !account ||
      !(await getOwnedInboxConversation(conversationId, account))
    ) {
      return NextResponse.json(
        { success: false, error: 'Conversation not found or access denied.' },
        { status: 404 },
      );
    }

    const recipient = resolveWhatsAppRecipient(
      conversation.moreDetails,
      conversation.contactId,
    );

    if (!account.encryptedToken || !account.platformId) {
      return NextResponse.json(
        { success: false, error: 'WhatsApp account credentials are missing.' },
        { status: 400 },
      );
    }

    const metadata = isRecord(account.metadata) ? account.metadata : {};
    const wabaId = typeof metadata.wabaId === 'string' ? metadata.wabaId : '';

    if (!wabaId) {
      return NextResponse.json(
        { success: false, error: 'Connected WhatsApp Business Account ID is missing.' },
        { status: 400 },
      );
    }

    const accessToken = await decrypt(account.encryptedToken);
    const templates = await getWhatsAppMessageTemplates(accessToken, wabaId);

    // Re-fetch and verify approval server-side. Never trust template data from the browser.
    const template: WhatsAppMessageTemplate | undefined = templates.find(
      (item) =>
        item.name === name &&
        item.language === language &&
        item.status === 'APPROVED',
    );

    if (!template) {
      return NextResponse.json(
        { success: false, error: 'This template is not currently approved for the connected WhatsApp account.' },
        { status: 400 },
      );
    }

    const requiresPhoneNumber =
      isPhoneRequiredWhatsAppAuthenticationTemplate(template);

    if (requiresPhoneNumber && !recipient.to) {
      return NextResponse.json(
        {
          success: false,
          error: 'One-tap, zero-tap, and copy-code WhatsApp authentication templates require a phone number and cannot be sent to a BSUID-only recipient.',
        },
        { status: 400 },
      );
    }

    const analysis = analyzeWhatsAppTemplate(template);

    if (!analysis.supported) {
      return NextResponse.json(
        { success: false, error: analysis.unsupportedReason || 'This template format is not supported yet.' },
        { status: 400 },
      );
    }

    let headerParameters: string[];
    let bodyParameters: string[];

    try {
      const provided = isRecord(input.parameters) ? input.parameters : {};

      headerParameters = validateParameters(
        provided.header,
        analysis.requiredParameters.header.length,
        'header',
      );

      bodyParameters = validateParameters(
        provided.body,
        analysis.requiredParameters.body.length,
        'body',
      );
    } catch (error) {
      return NextResponse.json(
        {
          success: false,
          error: error instanceof Error ? error.message : 'Invalid template parameters.',
        },
        { status: 400 },
      );
    }

    const components: Array<{
      type: 'header' | 'body';
      parameters: Array<{ type: 'text'; text: string }>;
    }> = [];

    if (headerParameters.length) {
      components.push({
        type: 'header',
        parameters: headerParameters.map((text) => ({ type: 'text', text })),
      });
    }

    if (bodyParameters.length) {
      components.push({
        type: 'body',
        parameters: bodyParameters.map((text) => ({ type: 'text', text })),
      });
    }

    const result = await sendWhatsAppTemplateMessage(
      accessToken,
      account.platformId,
      recipient,
      { name, language, components, requiresPhoneNumber },
      typeof metadata.wabaId === 'string' ? metadata.wabaId : undefined,
    );

    const platformMessageId = result.messages?.[0]?.id;

    if (!platformMessageId) {
      throw new Error('WhatsApp did not return a template message ID.');
    }

    const bodyText = renderWhatsAppTemplateText(
      analysis.bodyText,
      bodyParameters,
    );

    const headerText = analysis.headerText
      ? renderWhatsAppTemplateText(analysis.headerText, headerParameters)
      : undefined;

    const preview = bodyText || `Template: ${name}`;
    const now = new Date();

    const savedMessage = await prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          conversationId,
          platform: 'WhatsApp',
          platformMessageId,
          content: preview,
          senderId: null,
          direction: 'sent',
          messageTime: now,
          type: 'template',
          platformInfo: {
            sender: account.id,
            receiver: conversation.contactId,
            status: 'sent',
            template: {
              name,
              language,
              category: template.category,
              ...(headerText ? { headerText } : {}),
              bodyText,
              ...(analysis.footerText ? { footerText: analysis.footerText } : {}),
              buttons: analysis.buttons,
              parameters: {
                header: headerParameters,
                body: bodyParameters,
              },
            },
          },
        },
      });

      await tx.conversation.update({
        where: { id: conversationId },
        data: {
          lastMessage: preview,
          lastMessageAt: now,
          unread: false,
        },
      });

      return message;
    });

    return NextResponse.json({
      success: true,
      message: {
        id: savedMessage.id,
        content: savedMessage.content,
        direction: savedMessage.direction,
        messageTime: savedMessage.messageTime.toISOString(),
        type: savedMessage.type,
        platformInfo: savedMessage.platformInfo,
      },
    });
  } catch (error) {
    if (error instanceof WhatsAppRecipientError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 400 },
      );
    }

    console.error('[WhatsApp template send] Request failed.');

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error
          ? error.message
          : 'Unable to send WhatsApp template.',
      },
      { status: 502 },
    );
  }
}
