import { NextResponse } from 'next/server';
import { prisma } from '@neup/core/database/prisma';
import { decrypt } from '@neup/core/helpers/crypto';
import { getAuthenticatedAccountId } from '@/services/oauth/session';
import {
  getInboxAccount,
  getOwnedInboxConversation,
} from '@/services/inbox/account-data';
import { getWhatsAppMessageTemplates } from '@/services/whatsapp/api.templates';
import { analyzeWhatsAppTemplate } from '@/services/whatsapp/template-utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    try {
      await getAuthenticatedAccountId();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Authentication required.' },
        { status: 401 },
      );
    }

    const { id: conversationId } = await params;

    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { id: true, channelId: true, platform: true },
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

    const approvedTemplates = templates
      .filter((template) => template.status === 'APPROVED')
      .map((template) => ({
        id: template.id,
        name: template.name,
        language: template.language,
        category: template.category,
        status: template.status,
        components: template.components || [],
        ...analyzeWhatsAppTemplate(template),
      }));

    return NextResponse.json(
      { success: true, templates: approvedTemplates },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    console.error('[WhatsApp templates] Unable to retrieve templates.');

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error
          ? error.message
          : 'Unable to retrieve WhatsApp templates.',
      },
      { status: 502 },
    );
  }
}
