import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const API_VERSION = 'v25.0';
const GRAPH_API_BASE = `https://graph.facebook.com/${API_VERSION}`;
const MAX_MEDIA_BYTES = 100 * 1024 * 1024;

export class WhatsAppMediaTooLargeError extends Error {
  constructor(
    public readonly maxBytes: number,
    public readonly actualBytes?: number,
  ) {
    super('WhatsApp media exceeds the supported file size.');
    this.name = 'WhatsAppMediaTooLargeError';
  }
}

function getMediaSizeLimit(type: WhatsAppMediaType): number {
  if (type === 'image') return 5 * 1024 * 1024;
  if (type === 'video' || type === 'audio') return 16 * 1024 * 1024;
  if (type === 'sticker') return 500 * 1024;
  return MAX_MEDIA_BYTES;
}

export type WhatsAppMediaType =
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'sticker';

export type StoredWhatsAppAttachment = {
  type: WhatsAppMediaType;
  storageKey: string;
  mimeType: string;
  fileName: string;
  fileSize: number;
  sha256: string;
  caption?: string;
  voice?: boolean;
};

type DownloadMediaParams = {
  mediaId: string;
  phoneNumberId: string;
  accessToken: string;
  type: WhatsAppMediaType;
  fileName?: string;
  caption?: string;
  expectedSha256?: string;
  voice?: boolean;
};

type MetaMediaResponse = {
  url?: string;
  mime_type?: string;
  sha256?: string;
  file_size?: number;
};

function getStorageDirectory(): string {
  const configuredDirectory =
    process.env.WHATSAPP_MEDIA_STORAGE_DIR?.trim();

  return path.resolve(
    /*turbopackIgnore: true*/ configuredDirectory ||
      path.join(process.cwd(), '.private', 'whatsapp-media'),
  );
}

function getSafeFileName(
  suppliedName: string | undefined,
  fallback: string,
): string {
  const normalized = (suppliedName || fallback)
    .replace(/[\\/]/g, '_')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .trim()
    .slice(0, 180);

  return path.basename(normalized) || fallback;
}

function getExtension(mimeType: string): string {
  const extensions: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'video/mp4': '.mp4',
    'video/3gpp': '.3gp',
    'audio/ogg': '.ogg',
    'audio/mpeg': '.mp3',
    'audio/mp4': '.m4a',
    'audio/aac': '.aac',
    'audio/amr': '.amr',
    'application/pdf': '.pdf',
    'application/msword': '.doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  };

  return extensions[mimeType] || '.bin';
}

function validateMediaHost(value: string): string {
  const url = new URL(value);

  const allowedHost =
    url.hostname === 'lookaside.fbsbx.com' ||
    url.hostname.endsWith('.fbsbx.com') ||
    url.hostname.endsWith('.fbcdn.net');

  if (url.protocol !== 'https:' || !allowedHost) {
    throw new Error('WhatsApp returned an invalid media URL.');
  }

  return url.toString();
}

function verifySha256(buffer: Buffer, expected?: string): string {
  const digest = createHash('sha256').update(buffer).digest();
  const actualHex = digest.toString('hex');
  const actualBase64 = digest.toString('base64');

  if (expected) {
    const normalizedExpected = expected.trim();

    const isHex = /^[a-f\d]{64}$/i.test(normalizedExpected);

    const matches = isHex
      ? actualHex.toLowerCase() === normalizedExpected.toLowerCase()
      : actualBase64 === normalizedExpected;

    if (!matches) {
      throw new Error('WhatsApp media integrity verification failed.');
    }
  }

  return actualBase64;
}

function hasPrefix(buffer: Buffer, prefix: string): boolean {
  return buffer.length >= Buffer.byteLength(prefix) &&
    buffer.subarray(0, Buffer.byteLength(prefix)).equals(Buffer.from(prefix));
}

function isMp4Container(buffer: Buffer): boolean {
  return buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp';
}

function validateMediaContent(
  buffer: Buffer,
  type: WhatsAppMediaType,
  mimeType: string,
): void {
  const mime = mimeType.split(';')[0].trim().toLowerCase();

  const jpeg = buffer.length >= 3 &&
    buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const png = buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const webp = hasPrefix(buffer, 'RIFF') &&
    buffer.toString('ascii', 8, 12) === 'WEBP';
  const mp4 = isMp4Container(buffer);
  const oggOpus =
    hasPrefix(buffer, 'OggS') &&
    buffer.includes(Buffer.from('OpusHead'));
  const mp3 = hasPrefix(buffer, 'ID3') ||
    (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
  const aac = buffer.length >= 2 &&
    buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0;
  const amr = hasPrefix(buffer, '#!AMR');
  const pdf = hasPrefix(buffer, '%PDF-');
  const zip = buffer.length >= 4 && buffer.subarray(0, 2).equals(Buffer.from('PK'));
  const ole = buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
    );

  if (type === 'image' || type === 'sticker') {
    if (
      !((mime === 'image/jpeg' && jpeg) ||
        (mime === 'image/png' && png) ||
        (mime === 'image/webp' && webp))
    ) {
      throw new Error('Image content does not match its declared file type.');
    }
    return;
  }

  if (type === 'video') {
    if (!['video/mp4', 'video/3gpp'].includes(mime) || !mp4) {
      throw new Error('Video content does not match its declared file type.');
    }
    return;
  }

  if (type === 'audio') {
    if (
      !((mime === 'audio/ogg' && oggOpus) ||
        (mime === 'audio/mpeg' && mp3) ||
        (mime === 'audio/aac' && aac) ||
        (mime === 'audio/amr' && amr) ||
        (mime === 'audio/mp4' && mp4))
    ) {
      throw new Error('Audio content does not match its declared file type.');
    }
    return;
  }

  if (mime === 'application/pdf' && !pdf) {
    throw new Error('Invalid PDF document content.');
  }

  if (mime.includes('officedocument') && !zip) {
    throw new Error('Invalid Office document container.');
  }

  if (
    ['application/msword', 'application/vnd.ms-excel',
     'application/vnd.ms-powerpoint'].includes(mime) &&
    !ole
  ) {
    throw new Error('Invalid legacy Office document content.');
  }

  if (
    (mime === 'text/plain' || mime === 'text/csv') &&
    buffer.includes(0)
  ) {
    throw new Error('Text document contains binary data.');
  }
}

async function readResponseWithLimit(
  response: Response,
  maxBytes: number,
): Promise<Buffer> {
  if (!response.body) {
    throw new Error('WhatsApp media response has no file body.');
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      total += value.byteLength;

      if (total > maxBytes) {
        await reader.cancel();
        throw new WhatsAppMediaTooLargeError(maxBytes, total);
      }

      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total);
}

async function fetchWhatsAppMediaFile(
  initialUrl: string,
  accessToken: string,
): Promise<Response> {
  let currentUrl = validateMediaHost(initialUrl);

  for (let redirectCount = 0; redirectCount <= 3; redirectCount++) {
    const response = await fetch(currentUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(60000),
    });

    if (response.status < 300 || response.status >= 400) {
      return response;
    }

    const location = response.headers.get('location');

    await response.body?.cancel().catch(() => undefined);

    if (!location || redirectCount === 3) {
      throw new Error('WhatsApp media returned an invalid redirect.');
    }

    currentUrl = validateMediaHost(new URL(location, currentUrl).toString());
  }

  throw new Error('WhatsApp media exceeded the redirect limit.');
}

/**
 * Downloads media using the WhatsApp Cloud API and saves it privately.
 * Never returns the temporary Meta media URL.
 */
export async function downloadAndStoreWhatsAppMedia({
  mediaId,
  phoneNumberId,
  accessToken,
  type,
  fileName,
  caption,
  expectedSha256,
  voice,
}: DownloadMediaParams): Promise<StoredWhatsAppAttachment> {
  const mediaSizeLimit = getMediaSizeLimit(type);

  if (!mediaId || !phoneNumberId || !accessToken) {
    throw new Error('WhatsApp media ID, phone number ID, or access token is missing.');
  }

  // Step 1: Retrieve the temporary media URL and verify its phone number.
  const metadataUrl = new URL(
    `${GRAPH_API_BASE}/${encodeURIComponent(mediaId)}`,
  );
  metadataUrl.searchParams.set('phone_number_id', phoneNumberId);

  const metadataResponse = await fetch(metadataUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    },
  );

  if (!metadataResponse.ok) {
    throw new Error(
      `WhatsApp media metadata request failed (${metadataResponse.status}).`,
    );
  }

  const metadata =
    (await metadataResponse.json()) as MetaMediaResponse;

  if (!metadata.url) {
    throw new Error('WhatsApp did not return a media download URL.');
  }

  const mediaUrl = validateMediaHost(metadata.url);

  // Step 2: Download the actual file using the same account token.
  const mediaResponse = await fetchWhatsAppMediaFile(
    mediaUrl,
    accessToken,
  );

  if (!mediaResponse.ok) {
    throw new Error(
      `WhatsApp media download failed (${mediaResponse.status}).`,
    );
  }

  const contentLength = Number(
    mediaResponse.headers.get('content-length') || metadata.file_size || 0,
  );

  if (contentLength > mediaSizeLimit) {
    throw new WhatsAppMediaTooLargeError(
      mediaSizeLimit,
      contentLength,
    );
  }

  const mimeType = (
    metadata.mime_type ||
    mediaResponse.headers.get('content-type') ||
    'application/octet-stream'
  )
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (
    (type === 'image' || type === 'sticker') &&
    !mimeType.startsWith('image/')
  ) {
    throw new Error('Downloaded media does not match the image type.');
  }

  if (type === 'video' && !mimeType.startsWith('video/')) {
    throw new Error('Downloaded media does not match the video type.');
  }

  if (type === 'audio' && !mimeType.startsWith('audio/')) {
    throw new Error('Downloaded media does not match the audio type.');
  }

  const buffer = await readResponseWithLimit(
    mediaResponse,
    mediaSizeLimit,
  );

  if (buffer.length === 0) {
    throw new Error('Downloaded WhatsApp media has an invalid file size.');
  }

  validateMediaContent(buffer, type, mimeType);

  const sha256 = verifySha256(
    buffer,
    metadata.sha256 || expectedSha256,
  );

  // Step 3: Store it outside the public directory.
  const storageDirectory = getStorageDirectory();

  await mkdir(storageDirectory, {
    recursive: true,
    mode: 0o700,
  });

  const storageKey = randomUUID();
  const fallbackName =
    `whatsapp-${type}-${mediaId}${getExtension(mimeType)}`;

  const safeFileName = getSafeFileName(fileName, fallbackName);

  await writeFile(
    path.join(/*turbopackIgnore: true*/ storageDirectory, storageKey),
    buffer,
    {
      flag: 'wx',
      mode: 0o600,
    },
  );

  return {
    type,
    storageKey,
    mimeType,
    fileName: safeFileName,
    fileSize: buffer.length,
    sha256,
    ...(caption ? { caption } : {}),
    ...(voice !== undefined ? { voice } : {}),
  };
}

/** Reads a previously stored file using its generated storage key. */
export async function readStoredWhatsAppMedia(
  storageKey: string,
): Promise<Buffer> {
  if (!/^[0-9a-f-]{36}$/i.test(storageKey)) {
    throw new Error('Invalid WhatsApp media storage key.');
  }

  return readFile(path.join(/*turbopackIgnore: true*/ getStorageDirectory(), storageKey));
}

/** Removes an attachment if its corresponding message could not be saved. */
export async function removeStoredWhatsAppMedia(
  storageKey: string,
): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(storageKey)) {
    return;
  }

  await rm(path.join(/*turbopackIgnore: true*/ getStorageDirectory(), storageKey), {
    force: true,
  });
}

/** Saves a browser-uploaded file privately for an outgoing WhatsApp message. */
export async function storeWhatsAppMediaBuffer(params: {
  buffer: Buffer;
  type: WhatsAppMediaType;
  mimeType: string;
  fileName: string;
  caption?: string;
}): Promise<StoredWhatsAppAttachment> {
  const { buffer, type, mimeType, fileName, caption } = params;

  if (!buffer.length || buffer.length > getMediaSizeLimit(type)) {
    throw new Error('Invalid WhatsApp media file size.');
  }

  const normalizedMimeType = mimeType.split(';')[0].trim().toLowerCase();

  validateMediaContent(buffer, type, normalizedMimeType);

  const validType =
    (type === 'image' && normalizedMimeType.startsWith('image/')) ||
    (type === 'video' && normalizedMimeType.startsWith('video/')) ||
    (type === 'audio' && normalizedMimeType.startsWith('audio/')) ||
    type === 'document';

  if (!validType) {
    throw new Error('File type does not match the WhatsApp media type.');
  }

  const sha256 = verifySha256(buffer);
  const storageDirectory = getStorageDirectory();

  await mkdir(storageDirectory, {
    recursive: true,
    mode: 0o700,
  });

  const storageKey = randomUUID();
  const safeFileName = getSafeFileName(fileName, `whatsapp-${type}${getExtension(normalizedMimeType)}`);

  await writeFile(
    path.join(/*turbopackIgnore: true*/ storageDirectory, storageKey),
    buffer,
    { flag: 'wx', mode: 0o600 },
  );

  return {
    type,
    storageKey,
    mimeType: normalizedMimeType,
    fileName: safeFileName,
    fileSize: buffer.length,
    sha256,
    ...(caption ? { caption } : {}),
  };
}
