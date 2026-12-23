import { NextResponse } from 'next/server';
import { prisma } from '@neup/core/database/prisma';
import { decrypt } from '@neup/core/helpers/crypto';
import { getAuthenticatedAccountId } from '@/services/oauth/session';
import {
  getInboxAccount,
  getOwnedInboxConversation,
} from '@/services/inbox/account-data';
import {
  getWhatsAppGraphApiBaseUrl,
  parseWhatsAppGraphApiResponse,
} from '@/services/whatsapp/graph-api';
import {
  assertWhatsAppRecipient,
  resolveWhatsAppRecipient,
} from '@/services/whatsapp/recipient';

export const runtime = 'nodejs';

const API_VERSION = 'v25.0';
const ACTIVE_CALL_STATUSES = new Set([
  'initiating',
  'ringing',
  'connecting',
  'accepted',
  'connected',
]);

type WhatsAppCallState = {
  attemptId: string;
  callId?: string;
  messagingAccountId?: string;
  status: string;
  startedAt: string;
  updatedAt: string;
  answerSdp?: string | null;
  answerConsumedAt?: string;
  error?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCallState(value: unknown): value is WhatsAppCallState {
  return isRecord(value) && typeof value.attemptId === 'string';
}

function getMoreDetails(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

/** Keep the same Messaging Account selection used by WhatsApp message sends. */
function getMessagingAccountId(metadata: unknown): string | undefined {
  if (!isRecord(metadata)) return undefined;
  return typeof metadata.wabaId === 'string' && metadata.wabaId
    ? metadata.wabaId
    : undefined;
}

function getCallState(moreDetails: unknown): WhatsAppCallState | null {
  const call = getMoreDetails(moreDetails).whatsappCall;
  return isCallState(call) ? call : null;
}

function getRequestHost(request: Request): string | null {
  return request.headers.get('host')?.toLowerCase() ?? null;
}

function hasValidOrigin(request: Request): boolean {
  const host = getRequestHost(request);
  const origin = request.headers.get('origin');
  if (!host || !origin) return false;

  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

async function getAuthorizedConversation(conversationId: string) {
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
    return { response: NextResponse.json(
      { success: false, error: 'WhatsApp conversation not found.' },
      { status: 404 },
    ) };
  }

  const account = await getInboxAccount(conversation.channelId, 'WhatsApp');
  if (
    !account ||
    !account.platformId ||
    !account.encryptedToken ||
    !(await getOwnedInboxConversation(conversationId, account))
  ) {
    return { response: NextResponse.json(
      { success: false, error: 'Conversation not found or access denied.' },
      { status: 404 },
    ) };
  }

  return { conversation, account };
}

async function saveCallState(
  conversationId: string,
  callState: WhatsAppCallState,
) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { moreDetails: true },
  });
  const moreDetails = getMoreDetails(conversation?.moreDetails);
  await prisma.conversation.update({
    where: { id: conversationId },
    data: {
      moreDetails: {
        ...moreDetails,
        whatsappCall: callState,
      },
    },
  });
}

function getMetaError(payload: unknown) {
  const error = isRecord(payload) && isRecord(payload.error)
    ? payload.error
    : {};
  return {
    message: typeof error.message === 'string' ? error.message : '',
    code: typeof error.code === 'number' ? error.code : undefined,
  };
}

function getFriendlyCallError(payload: unknown) {
  const metaError = getMetaError(payload);
  if (metaError.code === 138000) {
    return 'WhatsApp Calling is not enabled for this business phone number. Enable Calling for the number in Meta, then try again.';
  }
  if (metaError.code === 138006) {
    return 'This WhatsApp customer has not given the business number permission to call. Ask them to call your business first, or send a WhatsApp call permission request.';
  }
  if (metaError.message) {
    return `WhatsApp could not start this call: ${metaError.message}`;
  }
  return 'WhatsApp could not start this call. Check that Calling API is enabled for the connected business number and try again.';
}

async function callGraphApi(
  phoneNumberId: string,
  accessToken: string,
  body: Record<string, unknown>,
) {
  const response = await fetch(
    `${getWhatsAppGraphApiBaseUrl(API_VERSION)}/${encodeURIComponent(phoneNumberId)}/calls`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    },
  );
  const payload = await parseWhatsAppGraphApiResponse<unknown>(response);
  return { response, payload };
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await getAuthenticatedAccountId();
    const { id: conversationId } = await params;
    const attemptId = new URL(request.url).searchParams.get('attemptId');
    if (!attemptId) {
      return NextResponse.json(
        { success: false, error: 'Call attempt ID is required.' },
        { status: 400 },
      );
    }

    const authorized = await getAuthorizedConversation(conversationId);
    if ('response' in authorized) return authorized.response;

    const callState = getCallState(authorized.conversation.moreDetails);
    if (!callState || callState.attemptId !== attemptId) {
      return NextResponse.json(
        { success: false, error: 'Call attempt not found.' },
        { status: 404 },
      );
    }

    const startedAt = Date.parse(callState.startedAt);
    if (
      callState.status === 'initiating' &&
      Number.isFinite(startedAt) &&
      Date.now() - startedAt > 60_000
    ) {
      callState.status = 'failed';
      callState.error = 'WhatsApp did not confirm the call. Check that the calls webhook is subscribed, then try again.';
      callState.updatedAt = new Date().toISOString();
      await saveCallState(conversationId, callState);
    }

    const answerSdp =
      ACTIVE_CALL_STATUSES.has(callState.status) &&
      callState.answerSdp &&
      !callState.answerConsumedAt
      ? callState.answerSdp
      : undefined;
    if (answerSdp) {
      callState.answerSdp = null;
      callState.answerConsumedAt = new Date().toISOString();
      callState.updatedAt = callState.answerConsumedAt;
      await saveCallState(conversationId, callState);
    }

    return NextResponse.json(
      {
        success: true,
        status: callState.status,
        callId: callState.callId ?? null,
        answerSdp,
        error: callState.error ?? null,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unable to read WhatsApp call status.',
      },
      { status: 401 },
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!hasValidOrigin(request)) {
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

  try {
    const { id: conversationId } = await params;
    const body = await request.json().catch(() => null);
    if (!isRecord(body) || typeof body.action !== 'string') {
      return NextResponse.json(
        { success: false, error: 'A valid call action is required.' },
        { status: 400 },
      );
    }

    const authorized = await getAuthorizedConversation(conversationId);
    if ('response' in authorized) return authorized.response;
    const { conversation, account } = authorized;
    const accessToken = await decrypt(account.encryptedToken!);
    const selectedMessagingAccountId = getMessagingAccountId(account.metadata);

    if (body.action === 'terminate') {
      const attemptId = typeof body.attemptId === 'string' ? body.attemptId : '';
      const callState = getCallState(conversation.moreDetails);
      if (!attemptId || !callState || callState.attemptId !== attemptId) {
        return NextResponse.json(
          { success: false, error: 'Call attempt not found.' },
          { status: 404 },
        );
      }

      if (callState.callId && ACTIVE_CALL_STATUSES.has(callState.status)) {
        const callMessagingAccountId =
          callState.messagingAccountId ?? selectedMessagingAccountId;
        const { response, payload } = await callGraphApi(
          account.platformId!,
          accessToken,
          {
            messaging_product: 'whatsapp',
            ...(callMessagingAccountId
              ? { messaging_account_id: callMessagingAccountId }
              : {}),
            call_id: callState.callId,
            action: 'terminate',
          },
        );
        if (!response.ok) {
          return NextResponse.json(
            { success: false, error: getFriendlyCallError(payload) },
            { status: 502 },
          );
        }
      }

      callState.status = 'ended';
      callState.answerSdp = null;
      callState.updatedAt = new Date().toISOString();
      await saveCallState(conversation.id, callState);
      return NextResponse.json({ success: true, status: 'ended' });
    }

    if (body.action !== 'connect' && body.action !== 'request_permission') {
      return NextResponse.json(
        { success: false, error: 'Unsupported WhatsApp call action.' },
        { status: 400 },
      );
    }

    const attemptId = typeof body.attemptId === 'string' ? body.attemptId : '';
    const offerSdp = typeof body.offerSdp === 'string' ? body.offerSdp : '';
    if (body.action === 'connect' && (
      !/^[0-9a-f-]{36}$/i.test(attemptId) ||
      !offerSdp.startsWith('v=0') ||
      offerSdp.length > 64_000
    )) {
      return NextResponse.json(
        { success: false, error: 'A valid call attempt and WebRTC audio offer are required.' },
        { status: 400 },
      );
    }

    const existingCall = getCallState(conversation.moreDetails);
    if (body.action === 'connect' && existingCall?.attemptId === attemptId) {
      return NextResponse.json({
        success: true,
        status: existingCall.status,
        callId: existingCall.callId ?? null,
      });
    }
    if (body.action === 'connect' && existingCall && ACTIVE_CALL_STATUSES.has(existingCall.status)) {
      return NextResponse.json(
        { success: false, error: 'Another WhatsApp call is already active for this conversation.' },
        { status: 409 },
      );
    }

    let recipient: ReturnType<typeof resolveWhatsAppRecipient>;
    try {
      recipient = assertWhatsAppRecipient(
        resolveWhatsAppRecipient(conversation.moreDetails, conversation.contactId),
      );
    } catch (error) {
      return NextResponse.json(
        {
          success: false,
          error: error instanceof Error ? error.message : 'WhatsApp recipient is unavailable.',
        },
        { status: 400 },
      );
    }

    if (body.action === 'request_permission') {
      const latestInboundMessage = await prisma.message.findFirst({
        where: { conversationId: conversation.id, direction: 'received' },
        orderBy: { messageTime: 'desc' },
        select: { messageTime: true },
      });
      const customerServiceWindowMs = 24 * 60 * 60 * 1000;
      if (
        !latestInboundMessage ||
        Date.now() - latestInboundMessage.messageTime.getTime() >= customerServiceWindowMs
      ) {
        return NextResponse.json(
          {
            success: false,
            error: 'WhatsApp call permission requests can be sent as a free-form message only while the 24-hour customer service window is open. Use an approved call-permission template after the window closes.',
          },
          { status: 409 },
        );
      }

      const requestText = 'Our support team would like to call you about your recent conversation. Do you allow us to call you on WhatsApp?';
      const response = await fetch(
        `${getWhatsAppGraphApiBaseUrl(API_VERSION)}/${encodeURIComponent(account.platformId!)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            ...(selectedMessagingAccountId
              ? { messaging_account_id: selectedMessagingAccountId }
              : {}),
            recipient_type: 'individual',
            ...(recipient.to ? { to: recipient.to.replace(/^\+/, '') } : {}),
            ...(recipient.recipient ? { recipient: recipient.recipient } : {}),
            type: 'interactive',
            interactive: {
              type: 'call_permission_request',
              body: { text: requestText },
              action: { name: 'call_permission_request' },
            },
          }),
          cache: 'no-store',
        },
      );
      const payload = await parseWhatsAppGraphApiResponse<unknown>(response);
      if (!response.ok) {
        return NextResponse.json(
          { success: false, error: getFriendlyCallError(payload) },
          { status: 502 },
        );
      }

      const messageId = isRecord(payload) && Array.isArray(payload.messages) && isRecord(payload.messages[0])
        ? payload.messages[0].id
        : undefined;
      if (typeof messageId === 'string' && messageId) {
        const sentAt = new Date();
        await prisma.message.create({
          data: {
            conversationId: conversation.id,
            platform: 'WhatsApp',
            platformMessageId: messageId,
            content: 'WhatsApp call permission request',
            senderId: null,
            direction: 'sent',
            messageTime: sentAt,
            type: 'interactive',
            platformInfo: {
              sender: account.id,
              ...(recipient.to ? { receiver: recipient.to } : {}),
              interactive: {
                type: 'call_permission_request',
                body: requestText,
              },
              status: 'sent',
            },
          },
        });
        await prisma.conversation.update({
          where: { id: conversation.id },
          data: {
            lastMessage: 'WhatsApp call permission request',
            lastMessageAt: sentAt,
            unread: false,
          },
        });
      }

      return NextResponse.json({ success: true, message: 'Call permission request sent.' });
    }

    const now = new Date().toISOString();
    const callState: WhatsAppCallState = {
      attemptId,
      ...(selectedMessagingAccountId
        ? { messagingAccountId: selectedMessagingAccountId }
        : {}),
      status: 'initiating',
      startedAt: now,
      updatedAt: now,
    };
    const latestConversation = await prisma.conversation.findUnique({
      where: { id: conversation.id },
      select: { moreDetails: true },
    });
    await prisma.conversation.update({
      where: { id: conversation.id },
      data: {
        moreDetails: {
          ...getMoreDetails(latestConversation?.moreDetails),
          whatsappCall: callState,
        },
      },
    });

    const callbackData = `neup-call:v1:${conversation.id}:${attemptId}`;
    try {
      const { response, payload } = await callGraphApi(
        account.platformId!,
        accessToken,
        {
          messaging_product: 'whatsapp',
          ...(selectedMessagingAccountId
            ? { messaging_account_id: selectedMessagingAccountId }
            : {}),
          ...recipient,
          ...(recipient.to ? { to: recipient.to.replace(/^\+/, '') } : {}),
          action: 'connect',
          session: { sdp_type: 'offer', sdp: offerSdp },
          biz_opaque_callback_data: callbackData,
        },
      );

      if (!response.ok) {
        const errorMessage = getFriendlyCallError(payload);
        const failedState = { ...callState, status: 'failed', error: errorMessage, updatedAt: new Date().toISOString() };
        await saveCallState(conversation.id, failedState);
        return NextResponse.json(
          { success: false, error: errorMessage },
          { status: 502 },
        );
      }

      const callId = isRecord(payload) && Array.isArray(payload.calls) && isRecord(payload.calls[0])
        ? payload.calls[0].id
        : undefined;
      if (typeof callId !== 'string' || !callId) {
        const errorMessage = 'WhatsApp accepted the request but did not return a call ID.';
        await saveCallState(conversation.id, {
          ...callState,
          status: 'failed',
          error: errorMessage,
          updatedAt: new Date().toISOString(),
        });
        return NextResponse.json(
          { success: false, error: errorMessage },
          { status: 502 },
        );
      }

      const afterRequest = await prisma.conversation.findUnique({
        where: { id: conversation.id },
        select: { moreDetails: true },
      });
      const latestCallState = getCallState(afterRequest?.moreDetails);
      if (latestCallState?.attemptId === attemptId) {
        if (latestCallState.status === 'ended') {
          await callGraphApi(account.platformId!, accessToken, {
            messaging_product: 'whatsapp',
            ...(latestCallState.messagingAccountId
              ? { messaging_account_id: latestCallState.messagingAccountId }
              : {}),
            call_id: callId,
            action: 'terminate',
          }).catch(() => undefined);
        }
        await saveCallState(conversation.id, {
          ...latestCallState,
          callId,
          ...(latestCallState.status === 'initiating' ? { status: 'ringing' } : {}),
          updatedAt: new Date().toISOString(),
        });
      }

      return NextResponse.json({ success: true, status: 'ringing', callId });
    } catch (error) {
      const errorMessage = error instanceof Error
        ? error.message
        : 'Unable to connect to the WhatsApp Calling API.';
      await saveCallState(conversation.id, {
        ...callState,
        status: 'failed',
        error: errorMessage,
        updatedAt: new Date().toISOString(),
      });
      return NextResponse.json(
        { success: false, error: errorMessage },
        { status: 502 },
      );
    }
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unable to start WhatsApp call.',
      },
      { status: 500 },
    );
  }
}
