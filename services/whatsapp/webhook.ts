/**
 * @fileoverview Central webhook processing service for WhatsApp Business
 * events received from Meta.
 *
 * Validates incoming webhook payloads, dispatches supported events to their
 * respective service handlers, and records event-processing errors through
 * the centralized error logging service.
 * 
 * @module services/whatsapp/webhook
 */

'use server';

import { logError } from '@/services/error-logging';
import { handleWhatsAppAccountAlerts, handleWhatsAppAccountReviewUpdate, handleWhatsAppAccountSettingsUpdate } from '@/services/whatsapp/webhook.account-update';
import { handleWhatsAppCalls, handleWhatsAppMessages } from '@/services/whatsapp/webhook.get-messages';

/**
 * Processes the incoming webhook payload from WhatsApp.
 * It finds or creates a conversation and adds the message to it.
 *
 * Delegates event-specific processing to the corresponding webhook handlers.
 *
 * Supported webhook fields:
 * - messages: Incoming message-related events.
 * - calls: WhatsApp call-related events.
 * - account_alerts: WhatsApp Business account alerts.
 * - account_review_update: Account review status updates.
 * - account_settings_update: Account settings changes.
 *
 * Payloads that do not belong to a WhatsApp Business Account or contain
 * no entries are skipped. Unrecognized event fields are logged.
 *
 * Errors thrown during individual event processing are caught and forwarded
 * to the centralized error logging service.
 *
 * @param payload The full webhook payload from Meta.
 * @returns A promise that resolves after webhook processing completes
 * or the payload is skipped.
 */
export async function processWhatsAppWebhook(payload: any) {
    console.log('⚡ [Service] Starting webhook processing...');

    if (payload.object !== 'whatsapp_business_account') {
        console.log('⚠️ [Service] Webhook is not from a WhatsApp Business Account, skipping.');
        return;
    }

    if (!payload.entry || !payload.entry.length) {
        console.log('⚠️ [Service] Payload entry matches no expected format.');
        return;
    }

    for (const entry of payload.entry) {
        for (const change of entry.changes) {
            const field = change.field;
            const value = change.value;

            console.log(`Processing field: ${field}`);

            try {
                switch (field) {
                    case 'messages':
                        await handleWhatsAppMessages(value);
                        break;
                    case 'calls':
                        await handleWhatsAppCalls(value);
                        break;
                    case 'account_alerts':
                        await handleWhatsAppAccountAlerts(value);
                        break;
                    case 'account_review_update':
                        await handleWhatsAppAccountReviewUpdate(value);
                        break;
                    case 'account_settings_update':
                        await handleWhatsAppAccountSettingsUpdate(value);
                        break;
                    default:
                        console.log(`⚠️ [Service] Unhandled field: ${field}`);
                }
            } catch (error: any) {
                console.error(`❌ [Service] Error processing field ${field}:`, error);
                await logError({
                    process: 'processWhatsAppWebhook',
                    location: 'Inbox Service',
                    errorMessage: error.message,
                    context: { field, value: JSON.stringify(value) }
                });
            }
        }
    }
}
