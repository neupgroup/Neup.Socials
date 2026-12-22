import { NextResponse } from 'next/server';
import { prisma } from '@neup/core/database/prisma';
import { decrypt } from '@neup/core/helpers/crypto';
import { getAuthenticatedAccountId } from '@/services/oauth/session';
import {
  getInboxAccount,
  getOwnedInboxConversation,
} from '@/services/inbox/account-data';
import {
  sendWhatsAppInteractiveMessage,
  type WhatsAppInteractiveDraft,
} from '@/services/whatsapp/api.send-message';
import {
  resolveWhatsAppRecipient,
  WhatsAppRecipientError,
} from '@/services/whatsapp/recipient';

export const runtime = 'nodejs';

const CUSTOMER_SERVICE_WINDOW_MS = 24 * 60 * 60 * 1000;
const BUTTON_TITLE_MAX = 20;
const LIST_ROW_TITLE_MAX = 24;
const BODY_MAX = 1024;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function characterCount(value: string): number {
  return Array.from(value).length;
}

function validateDraft(value: unknown):
  | { success: true; draft: WhatsAppInteractiveDraft }
  | { success: false; error: string } {
  if (!isRecord(value)) {
    return { success: false, error: 'Invalid interactive message.' };
  }

  const type = value.type;
  const body = typeof value.body === 'string' ? value.body.trim() : '';
  const rawOptions = value.options;

  if (type !== 'button' && type !== 'list') {
    return { success: false, error: 'Choose buttons or a list message.' };
  }

  if (!body) {
    return { success: false, error: 'Message text is required.' };
  }

  if (characterCount(body) > BODY_MAX) {
    return { success: false, error: 'Message text must be 1024 characters or fewer.' };
  }

  if (!Array.isArray(rawOptions)) {
    return { success: false, error: 'Add at least one option.' };
  }

  const maxOptions = type === 'button' ? 3 : 10;
  if (rawOptions.length < 1 || rawOptions.length > maxOptions) {
    return {
      success: false,
      error: type === 'button'
        ? 'Reply buttons must have between 1 and 3 options.'
        : 'List messages must have between 1 and 10 options.',
    };
  }

  const options = rawOptions.map((option) =>
    typeof option === 'string' ? option.trim() : ''
  );

  if (options.some((option) => !option)) {
    return { success: false, error: 'Every option needs a title.' };
  }

  const maxTitle = type === 'button' ? BUTTON_TITLE_MAX : LIST_ROW_TITLE_MAX;
  if (options.some((option) => characterCount(option) > maxTitle)) {
    return {
      success: false,
      error: type === 'button'
        ? 'Each button title must be 20 characters or fewer.'
        : 'Each list option must be 24 characters or fewer.',
    };
  }

  if (new Set(options.map((option) => option.toLocaleLowerCase())).size !== options.length) {
    return { success: false, error: 'Option titles must be unique.' };
  }

  if (type === 'button') {
    return {
      success: true,
      draft: { type: 'button', body, options },
    };
  }

  return {
    success: true,
    draft: {
      type: 'list',
      body,
      options,
      buttonText: 'Choose an option',
    },
  };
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
    if (!conversationId) {
      return NextResponse.json(
        { success: false, error: 'Conversation ID is required.' },
        { status: 400 },
      );
    }

    let input: unknown;
    try {
      input = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request.' },
        { status: 400 },
      );
    }

    const validation = validateDraft(input);
    if (!validation.success) {
      return NextResponse.json(
        { success: false, error: validation.error },
        { status: 400 },
      );
    }

    const draft = validation.draft;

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

    // Interactive messages are allowed only inside the 24-hour customer-service window.
    const lastInboundMessage = await prisma.message.findFirst({
      where: {
        conversationId,
        platform: 'WhatsApp',
        direction: 'received',
      },
      orderBy: { messageTime: 'desc' },
      select: { messageTime: true },
    });

    const messageAge = lastInboundMessage
      ? Date.now() - lastInboundMessage.messageTime.getTime()
      : Number.POSITIVE_INFINITY;

    if (
      !lastInboundMessage ||
      messageAge < 0 ||
      messageAge >= CUSTOMER_SERVICE_WINDOW_MS
    ) {
      return NextResponse.json(
        {
          success: false,
          error: 'Interactive messages can only be sent within 24 hours of the customer’s latest message. Use an approved WhatsApp template outside this window.',
        },
        { status: 400 },
      );
    }

    const accessToken = await decrypt(account.encryptedToken);
    const metadata = isRecord(account.metadata) ? account.metadata : {};
    const messagingAccountId =
      typeof metadata.wabaId === 'string' ? metadata.wabaId : undefined;

    const result = await sendWhatsAppInteractiveMessage(
      accessToken,
      account.platformId,
      recipient,
    draft,
      messagingAccountId,
    );

    const platformMessageId = result.messages?.[0]?.id;
    if (!platformMessageId) {
      throw new Error('WhatsApp did not return a message ID.');
    }

    const now = new Date();
    const savedMessage = await prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          conversationId,
          platform: 'WhatsApp',
          platformMessageId,
          content: draft.body,
          senderId: null,
          direction: 'sent',
          messageTime: now,
          type: 'interactive',
          platformInfo: {
            sender: account.id,
            receiver: conversation.contactId,
            status: 'sent',
            interactive: {
              type: draft.type,
              body: draft.body,
              options: draft.options,
              ...(draft.type === 'list'
                ? { buttonText: draft.buttonText }
                : {}),
            },
          },
        },
      });

      await tx.conversation.update({
        where: { id: conversationId },
        data: {
          lastMessage: draft.body,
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

    console.error('[WhatsApp interactive send] Request failed.');

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error
          ? error.message
          : 'Unable to send WhatsApp interactive message.',
      },
      { status: 502 },
    );
  }
}
