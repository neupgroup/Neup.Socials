import { NextResponse } from 'next/server';
import { prisma } from '@neup/core/database/prisma';
import { decrypt } from '@neup/core/helpers/crypto';
import {
  getAuthenticatedAccountId,
} from '@/services/oauth/session';
import {
  getInboxAccount,
  getOwnedInboxConversation,
} from '@/services/inbox/account-data';
import {
  storeWhatsAppMediaBuffer,
  removeStoredWhatsAppMedia,
} from '@/services/whatsapp/media-storage';
import {
  uploadWhatsAppMedia,
  sendWhatsAppMediaMessage,
  type WhatsAppOutgoingMediaType,
} from '@/services/whatsapp/api.send-media';
import {
  resolveWhatsAppRecipient,
  WhatsAppRecipientError,
} from '@/services/whatsapp/recipient';

export const runtime = 'nodejs';

const IMAGE_MAX = 5 * 1024 * 1024;
const AUDIO_VIDEO_MAX = 16 * 1024 * 1024;
const DOCUMENT_MAX = 100 * 1024 * 1024;

type UploadPolicy = {
  type: WhatsAppOutgoingMediaType;
  maxSize: number;
  mimeType: string;
};

const DOCUMENT_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/csv',
]);

function getUploadPolicy(mime: string): UploadPolicy | null {
  const normalized = mime.toLowerCase().trim();
  const baseMime = normalized.split(';')[0].trim();

  if (['image/jpeg', 'image/png'].includes(baseMime)) {
    return { type: 'image', maxSize: IMAGE_MAX, mimeType: baseMime };
  }

  if (baseMime === 'video/mp4') {
    return { type: 'video', maxSize: AUDIO_VIDEO_MAX, mimeType: baseMime };
  }

  if (
    [
      'audio/aac',
      'audio/mp4',
      'audio/mpeg',
      'audio/amr',
    ].includes(baseMime)
  ) {
    return { type: 'audio', maxSize: AUDIO_VIDEO_MAX, mimeType: baseMime };
  }

  if (baseMime === 'audio/ogg') {
    return {
      type: 'audio',
      maxSize: AUDIO_VIDEO_MAX,
      mimeType: 'audio/ogg; codecs=opus',
    };
  }

  if (DOCUMENT_TYPES.has(baseMime)) {
    return { type: 'document', maxSize: DOCUMENT_MAX, mimeType: baseMime };
  }

  return null;
}

function safeFileName(value: string): string {
  return value
    .replace(/[\\/]/g, '_')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim()
    .slice(0, 180) || 'attachment';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  let storedAttachment:
    | Awaited<ReturnType<typeof storeWhatsAppMediaBuffer>>
    | undefined;
  let sentSuccessfully = false;

  try {
    // Basic same-origin protection for the cookie-authenticated POST route.
    const origin = request.headers.get('origin');
    const requestHost = request.headers.get('host');

    let originHost = '';

    try {
      originHost = origin ? new URL(origin).host : '';
    } catch {
      originHost = '';
    }

    if (
      !requestHost ||
      !originHost ||
      originHost.toLowerCase() !== requestHost.toLowerCase()
    ) {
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

    const form = await request.formData();
    const file = form.get('file');
    const caption = String(form.get('caption') || '').trim();

    if (!(file instanceof File)) {
      return NextResponse.json(
        { success: false, error: 'Please select a file.' },
        { status: 400 },
      );
    }

    if (caption.length > 1024) {
      return NextResponse.json(
        { success: false, error: 'Caption must be 1024 characters or fewer.' },
        { status: 400 },
      );
    }

    const policy = getUploadPolicy(file.type);

    if (!policy) {
      return NextResponse.json(
        {
          success: false,
          error: 'Unsupported file type. Use JPEG, PNG, MP4, supported audio, PDF, or Office documents.',
        },
        { status: 415 },
      );
    }

    if (!file.size || file.size > policy.maxSize) {
      return NextResponse.json(
        {
          success: false,
          error: `File exceeds the allowed ${Math.floor(policy.maxSize / (1024 * 1024))} MB limit for this media type.`,
        },
        { status: 413 },
      );
    }

    if (policy.type === 'audio' && caption) {
      return NextResponse.json(
        {
          success: false,
          error: 'Audio messages cannot include a caption. Send the text separately.',
        },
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
        contactName: true,
        avatar: true,
      },
    });

    if (!conversation || conversation.platform !== 'WhatsApp') {
      return NextResponse.json(
        { success: false, error: 'Conversation not found.' },
        { status: 404 },
      );
    }

    const account = await getInboxAccount(
      conversation.channelId,
      'WhatsApp',
    );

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

    const safeName = safeFileName(file.name);
    const buffer = Buffer.from(await file.arrayBuffer());

    const verifiedMime = policy.mimeType.split(';')[0];

    // Persist a private copy for the inbox before contacting Meta.
    storedAttachment = await storeWhatsAppMediaBuffer({
      buffer,
      type: policy.type,
      mimeType: verifiedMime,
      fileName: safeName,
      caption,
    });

    const accessToken = await decrypt(account.encryptedToken);

    const uploadedMediaId = await uploadWhatsAppMedia({
      accessToken,
      phoneNumberId: account.platformId,
      file,
      mimeType: policy.mimeType,
      fileName: safeName,
    });

    const metadata = isRecord(account.metadata)
      ? account.metadata
      : {};

    const messagingAccountId =
      typeof metadata.wabaId === 'string'
        ? metadata.wabaId
        : undefined;

    const platformMessageId = await sendWhatsAppMediaMessage({
      accessToken,
      phoneNumberId: account.platformId,
      messagingAccountId,
      recipient,
      mediaId: uploadedMediaId,
      mediaType: policy.type,
      caption,
      fileName: safeName,
    });

    sentSuccessfully = true;

    const attachmentToSave = storedAttachment;

    if (!attachmentToSave) {
      throw new Error('Uploaded attachment metadata is missing.');
    }

    const preview =
      caption ||
      (policy.type === 'image'
        ? 'Photo'
        : policy.type === 'video'
          ? 'Video'
          : policy.type === 'audio'
            ? 'Audio'
            : safeName);

    const now = new Date();

    const savedMessage = await prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          conversationId,
          platform: 'WhatsApp',
          platformMessageId,
          content: caption,
          senderId: null,
          direction: 'sent',
          messageTime: now,
          type: policy.type,
          platformInfo: {
            sender: account.id,
            receiver: conversation.contactId,
            status: 'sent',
            attachments: [attachmentToSave],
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
    if (storedAttachment && !sentSuccessfully) {
      await removeStoredWhatsAppMedia(storedAttachment.storageKey)
        .catch(() => undefined);
    }

    const message =
      error instanceof Error
        ? error.message
        : 'Unable to send WhatsApp media.';

    if (error instanceof WhatsAppRecipientError) {
      return NextResponse.json(
        { success: false, error: message },
        { status: 400 },
      );
    }

    console.error('[WhatsApp media send] Request failed.');

    return NextResponse.json(
      { success: false, error: message },
      { status: 502 },
    );
  }
}
