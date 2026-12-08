/**
 * @fileoverview Provides server-side actions for managing WhatsApp Embedded
 * Signup, exchanging authorization codes, managing pre-verified phone numbers,
 * requesting verification codes, and recording signup errors.
 * 
 * @module services/whatsapp/embedded-signup
 */

'use server';

import {
  getWhatsAppGraphApiBaseUrl,
  parseWhatsAppGraphApiResponse,
  getWhatsAppGraphApiErrorMessage,
} from '@/services/whatsapp/graph-api';

import { logError } from '@/services/error-logging';
import { createOAuthState, consumeOAuthState } from '@/services/oauth/state';
import { getAuthenticatedAccountId } from '@/services/oauth/session';

/**
 * Represents the standardized result of a WhatsApp server action.
 *
 * @property success Indicates whether the action completed successfully.
 * @property data Optional response data returned by the Graph API.
 * @property error Optional error message describing an unsuccessful action.
 */
type ActionResult = {
  success: boolean;
  data?: unknown;
  error?: string;
};

/** The versioned Meta Graph API base URL used by Embedded Signup actions. */
const GRAPH_BASE_URL = getWhatsAppGraphApiBaseUrl('v25.0');
export async function createWhatsAppEmbeddedSignupStateAction(): Promise<
  ActionResult
> {
  try {
    const state = await createOAuthState('WhatsApp');

    return {
      success: true,
      data: { state },
    };
  } catch (error) {
    await logError({
      process: 'createWhatsAppEmbeddedSignupStateAction',
      location: 'WhatsApp Actions',
      errorMessage: toErrorMessage(error),
    });

    return {
      success: false,
      error: 'Failed to initialize WhatsApp signup.',
    };
  }
}

/**
 * Validates and consumes the one-time OAuth state for WhatsApp Embedded Signup.
 * The state is bound to the currently authenticated account and cannot be reused.
 */
export async function validateWhatsAppEmbeddedSignupStateAction({
  state,
}: {
  state: string;
}): Promise<ActionResult> {
  if (typeof state !== 'string' || !state.trim()) {
    return {
      success: false,
      error: 'Missing WhatsApp signup state.',
    };
  }

  try {
    const authenticatedUserId = await getAuthenticatedAccountId();
    const consumedState = await consumeOAuthState(state, 'WhatsApp');

    if (
      !consumedState ||
      consumedState.userId !== authenticatedUserId
    ) {
      return {
        success: false,
        error: 'Invalid, expired, or already-used WhatsApp signup state.',
      };
    }

    return { success: true };
  } catch (error) {
    await logError({
      process: 'validateWhatsAppEmbeddedSignupStateAction',
      location: 'WhatsApp Actions',
      errorMessage: toErrorMessage(error),
    });

    return {
      success: false,
      error: 'WhatsApp signup state validation failed.',
    };
  }
}
/**
 * Resolves the access token used to authenticate WhatsApp API requests.
 *
 * Prioritizes the explicitly provided access token and falls back to
 * the configured WhatsApp system user token.
 *
 * @param accessToken An optional WhatsApp access token.
 * @returns The resolved access token, or undefined if unavailable.
 */
function resolveWhatsAppToken(accessToken?: string) {
  return accessToken || process.env.SOCIALS_WHATSAPP_SYSTEM_USER_TOKEN;
}

/**
 * Converts an unknown error value into a readable error message.
 *
 * @param error The error value to normalize.
 * @returns The error message or a fallback string representation.
 */
function toErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error ?? 'Unknown error');
}

/**
 * Adds a phone number to a WhatsApp Business Account using the
 * Meta Graph API's add_phone_numbers endpoint.
 *
 * Validates the required parameters, resolves the authentication token,
 * and records unexpected request errors through the centralized error logger.
 *
 * @param params The phone number registration parameters.
 * @param params.businessAccountId The target WhatsApp Business Account ID.
 * @param params.phoneNumber The phone number to add.
 * @param params.accessToken An optional access token overriding the system user token.
 * @returns A promise resolving to the action result containing the API response
 * or an error message.
 */
export async function addPreverifiedWhatsAppNumberAction({
  businessAccountId,
  phoneNumber,
  accessToken,
}: {
  businessAccountId: string;
  phoneNumber: string;
  accessToken?: string;
}): Promise<ActionResult> {
  if (!businessAccountId || !phoneNumber) {
    return { success: false, error: 'Business Account ID and phone number are required.' };
  }

  const token = resolveWhatsAppToken(accessToken);
  if (!token) {
    return { success: false, error: 'Missing WhatsApp system user token in environment.' };
  }

  try {
    const response = await fetch(`${GRAPH_BASE_URL}/${businessAccountId}/add_phone_numbers`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ phone_number: phoneNumber }),
    });

    const data = await parseWhatsAppGraphApiResponse(response);

    if (!response.ok) {
      return {
        success: false,
        error: getWhatsAppGraphApiErrorMessage(data, 'WhatsApp API request failed.'),
        data,
      };
    }

    return { success: true, data };
  } catch (error) {
    await logError({
      process: 'addPreverifiedWhatsAppNumberAction',
      location: 'WhatsApp Actions',
      errorMessage: toErrorMessage(error),
      context: { businessAccountId },
    });

    return { success: false, error: toErrorMessage(error) };
  }
}

/**
 * Exchanges a WhatsApp Embedded Signup authorization code for an
 * access token through the Meta Graph API.
 *
 * Uses the configured Facebook application credentials to authenticate
 * the token exchange request.
 *
 * @param params The authorization code exchange parameters.
 * @param params.code The authorization code received from Embedded Signup.
 * @param params.redirectUri The redirect URI associated with the authorization request.
 * @returns A promise resolving to the token exchange result containing
 * the API response or an error message.
 */
export async function exchangeWhatsAppAccessTokenAction({
  code,
  redirectUri,
}: {
  code: string;
  redirectUri: string;
}): Promise<ActionResult> {
  if (!code || !redirectUri) {
    return { success: false, error: 'Authorization code and redirect URI are required.' };
  }

  const clientId = process.env.SOCIALS_FACEBOOK_APP_ID;
  const clientSecret = process.env.SOCIALS_FACEBOOK_APP_SECRET;

  if (!clientId || !clientSecret) {
    return { success: false, error: 'Missing FB app credentials in environment.' };
  }

  try {
    const response = await fetch(`${GRAPH_BASE_URL}/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        code,
      }),
    });

    const data = await parseWhatsAppGraphApiResponse(response);

    if (!response.ok) {
      return {
        success: false,
        error: getWhatsAppGraphApiErrorMessage(data, 'Token exchange failed.'),
        data,
      };
    }

    return { success: true, data };
  } catch (error) {
    await logError({
      process: 'exchangeWhatsAppAccessTokenAction',
      location: 'WhatsApp Actions',
      errorMessage: toErrorMessage(error),
    });

    return { success: false, error: toErrorMessage(error) };
  }
}

/**
 * Requests a verification code for a pre-verified WhatsApp phone number
 * through the Meta Graph API.
 *
 * Supports verification code delivery through SMS or voice calls,
 * with an optional language preference.
 *
 * @param params The verification code request parameters.
 * @param params.preverifiedId The identifier of the pre-verified phone number.
 * @param params.codeMethod The verification code delivery method, either SMS or VOICE.
 * @param params.language An optional language code for the verification message.
 * @param params.accessToken An optional access token overriding the system user token.
 * @returns A promise resolving to the verification code request result
 * containing the API response or an error message.
 */
export async function requestPreverifiedWhatsAppNumberCodeAction({
  preverifiedId,
  codeMethod,
  language,
  accessToken,
}: {
  preverifiedId: string;
  codeMethod: 'SMS' | 'VOICE';
  language?: string;
  accessToken?: string;
}): Promise<ActionResult> {
  if (!preverifiedId || !codeMethod) {
    return { success: false, error: 'Pre-verified ID and code method are required.' };
  }

  const token = resolveWhatsAppToken(accessToken);
  if (!token) {
    return { success: false, error: 'Missing WhatsApp system user token in environment.' };
  }

  const params = new URLSearchParams({
    code_method: codeMethod,
  });

  if (language) {
    params.set('language', language);
  }

  try {
    const response = await fetch(`${GRAPH_BASE_URL}/${preverifiedId}/request_code?${params.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    const data = await parseWhatsAppGraphApiResponse(response);

    if (!response.ok) {
      return {
        success: false,
        error: getWhatsAppGraphApiErrorMessage(data, 'Failed to request verification code.'),
        data,
      };
    }

    return { success: true, data };
  } catch (error) {
    await logError({
      process: 'requestPreverifiedWhatsAppNumberCodeAction',
      location: 'WhatsApp Actions',
      errorMessage: toErrorMessage(error),
      context: { preverifiedId },
    });

    return { success: false, error: toErrorMessage(error) };
  }
}

/**
 * Submits a verification code to verify a pre-verified WhatsApp
 * phone number through the Meta Graph API.
 *
 * @param params The phone number verification parameters.
 * @param params.preverifiedId The identifier of the pre-verified phone number.
 * @param params.code The verification code received through SMS or voice call.
 * @param params.accessToken An optional access token overriding the system user token.
 * @returns A promise resolving to the phone number verification result
 * containing the API response or an error message.
 */
export async function verifyPreverifiedWhatsAppNumberCodeAction({
  preverifiedId,
  code,
  accessToken,
}: {
  preverifiedId: string;
  code: string;
  accessToken?: string;
}): Promise<ActionResult> {
  if (!preverifiedId || !code) {
    return { success: false, error: 'Pre-verified ID and verification code are required.' };
  }

  const token = resolveWhatsAppToken(accessToken);
  if (!token) {
    return { success: false, error: 'Missing WhatsApp system user token in environment.' };
  }

  const params = new URLSearchParams({ code });

  try {
    const response = await fetch(`${GRAPH_BASE_URL}/${preverifiedId}/verify_code?${params.toString()}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });

    const data = await parseWhatsAppGraphApiResponse(response);

    if (!response.ok) {
      return {
        success: false,
        error: getWhatsAppGraphApiErrorMessage(data, 'Failed to verify pre-verified number.'),
        data,
      };
    }

    return { success: true, data };
  } catch (error) {
    await logError({
      process: 'verifyPreverifiedWhatsAppNumberCodeAction',
      location: 'WhatsApp Actions',
      errorMessage: toErrorMessage(error),
      context: { preverifiedId },
    });

    return { success: false, error: toErrorMessage(error) };
  }
}

/**
 * Retrieves pre-verified WhatsApp phone numbers associated with a
 * Meta Business ID.
 *
 * Falls back to the configured business ID when none is explicitly provided
 * and supports optional filtering by code verification status.
 *
 * @param params The pre-verified phone number retrieval parameters.
 * @param params.businessId An optional Meta Business ID overriding the configured ID.
 * @param params.status An optional code verification status filter.
 * @param params.accessToken An optional access token overriding the system user token.
 * @returns A promise resolving to the retrieval result containing
 * the API response or an error message.
 */
export async function listPreverifiedWhatsAppNumbersAction({
  businessId,
  status,
  accessToken,
}: {
  businessId?: string;
  status?: string;
  accessToken?: string;
}): Promise<ActionResult> {
  const resolvedBusinessId = businessId || process.env.SOCIALS_WHATSAPP_BUSINESS_ID;
  if (!resolvedBusinessId) {
    return { success: false, error: 'Missing WhatsApp business ID in environment.' };
  }

  const token = resolveWhatsAppToken(accessToken);
  if (!token) {
    return { success: false, error: 'Missing WhatsApp system user token in environment.' };
  }

  const params = new URLSearchParams();
  if (status) {
    params.set('code_verification_status', status);
  }

  try {
    const response = await fetch(`${GRAPH_BASE_URL}/${resolvedBusinessId}/preverified_numbers?${params.toString()}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    const data = await parseWhatsAppGraphApiResponse(response);

    if (!response.ok) {
      return {
        success: false,
        error: getWhatsAppGraphApiErrorMessage(data, 'Failed to load pre-verified numbers.'),
        data,
      };
    }

    return { success: true, data };
  } catch (error) {
    await logError({
      process: 'listPreverifiedWhatsAppNumbersAction',
      location: 'WhatsApp Actions',
      errorMessage: toErrorMessage(error),
      context: { businessId: resolvedBusinessId },
    });

    return { success: false, error: toErrorMessage(error) };
  }
}

/**
 * Records errors and unsuccessful exit events reported during the
 * WhatsApp Embedded Signup process.
 *
 * Generates a fallback error message when none is provided and forwards
 * the event metadata to the centralized error logging service.
 *
 * @param data The Embedded Signup error event information.
 * @param data.eventType The type of signup event being reported.
 * @param data.errorMessage An optional error message describing the failure.
 * @param data.errorCode An optional error code associated with the event.
 * @param data.currentStep The signup step at which the event occurred.
 * @param data.sessionId The identifier of the Embedded Signup session.
 * @param data.timestamp The timestamp associated with the event.
 * @param data.businessId The associated Meta Business ID.
 * @param data.wabaId The associated WhatsApp Business Account ID.
 * @param data.phoneNumberId The associated WhatsApp phone number ID.
 * @returns A promise that resolves when the error logging operation completes.
 */
export async function logWhatsAppEmbeddedSignupErrorAction(data: {
  eventType: string;
  errorMessage?: string | null;
  errorCode?: string | number | null;
  currentStep?: string | null;
  sessionId?: string | null;
  timestamp?: string | number | null;
  businessId?: string | null;
  wabaId?: string | null;
  phoneNumberId?: string | null;
}) {
  const errorMessage =
    data.errorMessage ||
    (data.currentStep ? `Embedded signup exited at ${data.currentStep}.` : 'Embedded signup error reported.');

  await logError({
    process: 'whatsapp-embedded-signup',
    location: 'Embedded Signup',
    errorMessage,
    context: {
      eventType: data.eventType,
      errorCode: data.errorCode ?? undefined,
      currentStep: data.currentStep ?? undefined,
      sessionId: data.sessionId ?? undefined,
      timestamp: data.timestamp ?? undefined,
      businessId: data.businessId ?? undefined,
      wabaId: data.wabaId ?? undefined,
      phoneNumberId: data.phoneNumberId ?? undefined,
    },
  });
}
