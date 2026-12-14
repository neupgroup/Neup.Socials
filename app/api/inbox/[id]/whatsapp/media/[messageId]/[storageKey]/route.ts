import { NextResponse } from 'next/server';
import { prisma } from '@neup/core/database/prisma';
import {
  getInboxAccount,
  getOwnedInboxConversation,
} from '@/services/inbox/account-data';
import { readStoredWhatsAppMedia } from '@/services/whatsapp/media-storage';

type RouteParams = {
  id: string;
  messageId: string;
  storageKey: string;
};

type Attachment = {
  type?: string;
  storageKey?: string;
  mimeType?: string;
  fileName?: string;
  fileSize?: number;
};

const SAFE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/3gpp',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/amr',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'text/csv',
]);

function notFound() {
  return NextResponse.json(
    { error: 'Media not found.' },
    { status: 404 },
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<RouteParams> },
) {
  try {
    const { id, messageId, storageKey } = await params;

    if (
      !id ||
      !messageId ||
      !/^[0-9a-f-]{36}$/i.test(storageKey)
    ) {
      return notFound();
    }

    // Resolve the conversation and its connected WhatsApp account.
    const conversation = await prisma.conversation.findUnique({
      where: { id },
      select: {
        id: true,
        platform: true,
        channelId: true,
      },
    });

    if (!conversation || conversation.platform !== 'WhatsApp') {
      return notFound();
    }

    let account;

    try {
      account = await getInboxAccount(conversation.channelId, 'WhatsApp');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : '';

      if (
        message.includes('Authentication required') ||
        message.includes('Invalid or expired authentication') ||
        message.includes('Authenticated account ID')
      ) {
        return NextResponse.json(
          { error: 'Authentication required.' },
          { status: 401 },
        );
      }

      throw error;
    }

    if (
      !account ||
      !(await getOwnedInboxConversation(id, account))
    ) {
      return notFound();
    }

    // The message must belong to this exact conversation.
    const message = await prisma.message.findFirst({
      where: {
        id: messageId,
        conversationId: id,
        platform: 'WhatsApp',
      },
      select: {
        platformInfo: true,
      },
    });

    if (!message || !isRecord(message.platformInfo)) {
      return notFound();
    }

    const attachments = message.platformInfo.attachments;

    if (!Array.isArray(attachments)) {
      return notFound();
    }

    // A valid UUID alone is not enough: the key must be attached to this message.
    const attachment = attachments.find(
      (item): item is Attachment =>
        isRecord(item) &&
        item.storageKey === storageKey,
    );

    if (!attachment) {
      return notFound();
    }

    const file = await readStoredWhatsAppMedia(storageKey);

    if (!file.length) {
      return notFound();
    }

    const requestedMimeType =
      typeof attachment.mimeType === 'string'
        ? attachment.mimeType.toLowerCase()
        : '';

    const contentType = SAFE_MIME_TYPES.has(requestedMimeType)
      ? requestedMimeType
      : 'application/octet-stream';

    const fileName =
      typeof attachment.fileName === 'string'
        ? attachment.fileName
        : 'whatsapp-attachment';

    const safeAsciiName = fileName
      .replace(/[^\x20-\x7e]/g, '_')
      .replace(/["\\;]/g, '_')
      .slice(0, 150) || 'whatsapp-attachment';

    const encodedFileName = encodeURIComponent(fileName);

    const isPreviewable =
      attachment.type === 'image' ||
      attachment.type === 'video' ||
      attachment.type === 'audio' ||
      attachment.type === 'sticker';

    const headers = new Headers({
      'Content-Type': contentType,
      'Content-Disposition':
        `${isPreviewable ? 'inline' : 'attachment'}; ` +
        `filename="${safeAsciiName}"; ` +
        `filename*=UTF-8''${encodedFileName}`,
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'private, no-store, max-age=0',
      'Content-Length': String(file.length),
    });

    // Support seeking in audio/video players.
    const supportsRange =
      attachment.type === 'audio' ||
      attachment.type === 'video';

    if (supportsRange) {
      headers.set('Accept-Ranges', 'bytes');

      const range = request.headers.get('range');

      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);

        if (!match || (!match[1] && !match[2])) {
          return new NextResponse(null, {
            status: 416,
            headers: {
              'Content-Range': `bytes */${file.length}`,
              'Cache-Control': 'private, no-store',
            },
          });
        }

        const start = match[1]
          ? Number(match[1])
          : Math.max(0, file.length - Number(match[2]));

        const end = match[2] && match[1]
          ? Number(match[2])
          : file.length - 1;

        if (
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start < 0 ||
          end < start ||
          start >= file.length ||
          end >= file.length
        ) {
          return new NextResponse(null, {
            status: 416,
            headers: {
              'Content-Range': `bytes */${file.length}`,
              'Cache-Control': 'private, no-store',
            },
          });
        }

        const chunk = file.subarray(start, end + 1);

        headers.set(
          'Content-Range',
          `bytes ${start}-${end}/${file.length}`,
        );
        headers.set('Content-Length', String(chunk.length));

        return new NextResponse(chunk, {
          status: 206,
          headers,
        });
      }
    }

    return new NextResponse(file, {
      status: 200,
      headers,
    });
  } catch (error) {
    if (
      isRecord(error) &&
      error.code === 'ENOENT'
    ) {
      return notFound();
    }

    console.error('[WhatsApp media] Failed to serve attachment.');

    return NextResponse.json(
      { error: 'Unable to retrieve attachment.' },
      { status: 500 },
    );
  }
}
