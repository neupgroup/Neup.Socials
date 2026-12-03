
import { NextResponse } from 'next/server';
import { processWhatsAppWebhook } from '@/services/whatsapp/webhook';
import { logError } from '@/services/error-logging';
import { createHmac, timingSafeEqual } from 'node:crypto';

function verifyWhatsAppWebhookSignature(
    rawBody: string,
    signature: string | null
  ): boolean {
    const appSecret = process.env.SOCIALS_FACEBOOK_APP_SECRET;

    if (!appSecret || !signature) {
      return false;
    }

    const expectedSignature =
      'sha256=' +
      createHmac('sha256', appSecret)
        .update(rawBody, 'utf8')
        .digest('hex');

    const signatureBuffer = Buffer.from(signature, 'utf8');
    const expectedBuffer = Buffer.from(expectedSignature, 'utf8');

    if (signatureBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return timingSafeEqual(signatureBuffer, expectedBuffer);
  }


  export async function POST(request: Request) {
    try {
        const rawBody = await request.text();
        const signature = request.headers.get('x-hub-signature-256');

        if (!verifyWhatsAppWebhookSignature(rawBody, signature)) {
            console.warn('[Webhook] Invalid WhatsApp webhook signature');

            return NextResponse.json(
                { error: 'Invalid webhook signature' },
                { status: 401 }
            );
        }

        const body = JSON.parse(rawBody);

        await processWhatsAppWebhook(body);

        return NextResponse.json({
            status: 'success',
            message: 'Webhook received and processed',
        });

    } catch (error: unknown) {
        const errorMessage =
            error instanceof Error
                ? error.message
                : 'Unknown webhook processing error';

        console.error('[Webhook] Error processing request');

        await logError({
            process: 'whatsapp-webhook-post',
            location: 'Webhook Handler',
            errorMessage,
        });

        return new NextResponse(
            'Error processing request',
            { status: 500 }
        );
    }
}


export async function GET(request: Request) {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get('hub.mode');
    const token = searchParams.get('hub.verify_token');
    const challenge = searchParams.get('hub.challenge');

    if (mode === 'subscribe' && token) {
        // Hardcoded verification token for WhatsApp webhook
        const verifyToken = process.env.SOCIALS_WHATSAPP_VERIFY_TOKEN;

        if (token === verifyToken) {
            console.log('WhatsApp webhook verified successfully.');
            return new NextResponse(challenge, { status: 200 });
        } else {
            console.warn(`WhatsApp webhook verification failed: Token mismatch.`);
            return new NextResponse('Forbidden', { status: 403 });
        }
    } else {
        console.warn('WhatsApp webhook verification failed: Missing mode or token.');
        return new NextResponse('Forbidden', { status: 403 });
    }
}
