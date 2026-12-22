/** Recipient fields accepted by WhatsApp Cloud API message requests. */
export type WhatsAppRecipient = {
  to?: string;
  recipient?: string;
};

export class WhatsAppRecipientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WhatsAppRecipientError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPhoneNumber(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const phoneNumber = value.trim();
  return /^\+?\d+$/.test(phoneNumber) ? phoneNumber : undefined;
}

function isAsciiAlphanumeric(value: string): boolean {
  if (!value.length || value.length > 128) return false;
  return Array.from(value).every((character) => {
    const code = character.charCodeAt(0);
    return (
      (code >= 48 && code <= 57) ||
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122)
    );
  });
}

function isUppercaseCountryCode(value: string): boolean {
  return value.length === 2 && Array.from(value).every((character) => {
    const code = character.charCodeAt(0);
    return code >= 65 && code <= 90;
  });
}

/** Accepts ordinary `CC.ID` and parent `CC.ENT.ID` BSUIDs. */
function isWhatsAppBusinessScopedUserId(value: string): boolean {
  const segments = value.split('.');

  if (segments.length === 2) {
    return isUppercaseCountryCode(segments[0]) && isAsciiAlphanumeric(segments[1]);
  }

  if (segments.length === 3) {
    return (
      isUppercaseCountryCode(segments[0]) &&
      segments[1] === 'ENT' &&
      isAsciiAlphanumeric(segments[2])
    );
  }

  return false;
}

/**
 * Resolves a saved WhatsApp profile to Cloud API recipient fields.
 * A legacy contactId is accepted only when it is clearly a phone number;
 * BSUIDs must come from whatsappProfile.userId and are passed through intact.
 */
export function resolveWhatsAppRecipient(
  moreDetails: unknown,
  contactId?: unknown,
): WhatsAppRecipient {
  const details = isRecord(moreDetails) ? moreDetails : {};
  const profile = isRecord(details.whatsappProfile)
    ? details.whatsappProfile
    : {};

  const phoneNumber =
    readPhoneNumber(profile.phoneNumber) ?? readPhoneNumber(contactId);
  const userId = typeof profile.userId === 'string' && profile.userId.trim()
    ? profile.userId
    : undefined;

  if (!phoneNumber && !userId) {
    throw new WhatsAppRecipientError(
      'This WhatsApp conversation has no valid phone number or business-scoped user ID. Refresh the conversation after receiving a message, then try again.',
    );
  }

  return {
    ...(phoneNumber ? { to: phoneNumber } : {}),
    ...(userId ? { recipient: userId } : {}),
  };
}

/** Rejects malformed API input and prevents a BSUID from being sent in `to`. */
export function assertWhatsAppRecipient(
  recipient: WhatsAppRecipient,
): WhatsAppRecipient {
  const phoneNumber = typeof recipient.to === 'string'
    ? readPhoneNumber(recipient.to)
    : undefined;
  const businessScopedUserId = typeof recipient.recipient === 'string'
    ? recipient.recipient
    : undefined;

  if (recipient.to && !phoneNumber) {
    throw new WhatsAppRecipientError(
      'The WhatsApp `to` recipient must be a phone number, not a business-scoped user ID.',
    );
  }

  if (
    businessScopedUserId !== undefined &&
    !isWhatsAppBusinessScopedUserId(businessScopedUserId)
  ) {
    throw new WhatsAppRecipientError(
      'The WhatsApp `recipient` value must be a complete ordinary or parent business-scoped user ID (for example, `US.123...` or `US.ENT.123...`) with no surrounding whitespace.',
    );
  }

  if (!phoneNumber && !businessScopedUserId) {
    throw new WhatsAppRecipientError(
      'A WhatsApp phone number or business-scoped user ID is required.',
    );
  }

  return {
    ...(phoneNumber ? { to: phoneNumber } : {}),
    ...(businessScopedUserId ? { recipient: businessScopedUserId } : {}),
  };
}

/** Builds the stable fallback contact label from a phone number only. */
export function getWhatsAppFallbackName(phoneNumber?: unknown): string {
  const phone = readPhoneNumber(phoneNumber);
  const suffix = phone?.replace(/\D/g, '').slice(-6);
  return suffix ? `WhatsApp User ${suffix}` : 'WhatsApp User';
}
