/**
 * @fileoverview Provides server-side configuration access for the
 * WhatsApp Embedded Signup integration.
 * 
 * @module services/whatsapp/embedded-signup-config
 */

'use server';

/**
 * Retrieves the configured WhatsApp Embedded Signup URL from the
 * server environment.
 *
 * @returns A promise resolving to the configured signup URL,
 * or null if the environment variable is not defined.
 */
export async function getWhatsAppEmbeddedSignupUrl() {
  return process.env.SOCIALS_WHATSAPP_EMBEDED_SIGNUP_URL ?? null;
}
