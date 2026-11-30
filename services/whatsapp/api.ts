/**
 * @fileoverview Central export module for WhatsApp API services.
 *
 * Provides a unified entry point for retrieving WhatsApp Business account
 * information and sending WhatsApp messages.
 * 
 * @module services/whatsapp/api
 */

'use server';

/** Re-exports the WhatsApp Business account name retrieval service. */
export { getWhatsAppAccountName } from '@/services/whatsapp/api.get-account-name';

/** Re-exports the WhatsApp text messaging service. */
export { sendTextMessage } from '@/services/whatsapp/api.send-message';
