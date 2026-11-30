/**
 * @fileoverview Provides Instagram content publishing functionality through
 * the Instagram Graph API.
 *
 * Supports single-image posts, videos, reels, stories, and carousel posts,
 * including media container creation, processing status polling,
 * collaborator configuration, user tagging, and final publication.
 *
 * Handles media URL normalization, MIME type detection, API request
 * serialization, response parsing, and publishing diagnostics.
 * 
 * @module services/instagram/post-content
 */

'use server';

import * as mime from 'mime-types';

import { Link } from '@neup/components/ui/link';

/** Base URL and API version used for Instagram content publishing requests. */
const INSTAGRAM_GRAPH_API_BASE_URL = 'https://graph.instagram.com/v25.0';

/**
 * Represents the possible processing states of an Instagram media container.
 *
 * - EXPIRED: The media container has expired.
 * - ERROR: An error occurred during media processing.
 * - FINISHED: Media processing has completed.
 * - IN_PROGRESS: Media processing is still underway.
 * - PUBLISHED: The media container has already been published.
 */
export type InstagramContainerStatusCode =
  | 'EXPIRED'
  | 'ERROR'
  | 'FINISHED'
  | 'IN_PROGRESS'
  | 'PUBLISHED';

/**
 * Represents the supported video publication formats for Instagram media.
 */
export type InstagramVideoMediaType = 'VIDEO' | 'REELS' | 'STORIES';

/**
 * Represents an Instagram user tag associated with a media item.
 *
 * @property username - The Instagram username of the tagged user.
 * @property x - Optional horizontal position of the user tag.
 * @property y - Optional vertical position of the user tag.
 */
export type InstagramUserTag = {
  username: string;
  x?: number;
  y?: number;
};

/**
 * Represents configuration parameters for Instagram trial reels.
 *
 * @property graduation_strategy - Determines whether the trial reel
 * uses manual or performance-based graduation.
 */
export type InstagramTrialParams = {
  graduation_strategy: 'MANUAL' | 'SS_PERFORMANCE';
};

/**
 * Configuration options for creating an Instagram media container.
 *
 * @property caption - Optional caption associated with the media.
 * @property imageUrl - Optional URL of the image to publish.
 * @property videoUrl - Optional URL of the video to publish.
 * @property mediaType - Optional Instagram media container type.
 * @property isCarouselItem - Whether the media belongs to a carousel.
 * @property altText - Optional alternative text for accessibility.
 * @property collaborators - Optional list of collaborator usernames.
 * @property coverUrl - Optional URL of the video cover image.
 * @property children - Optional identifiers of child media containers.
 * @property locationId - Optional Instagram location identifier.
 * @property shareToFeed - Whether the reel should also appear in the feed.
 * @property thumbOffset - Optional video thumbnail offset in milliseconds.
 * @property trialParams - Optional configuration for trial reels.
 * @property userTags - Optional list of users to tag in the media.
 */
export type InstagramCreateMediaContainerOptions = {
  caption?: string;
  imageUrl?: string;
  videoUrl?: string;
  mediaType?: 'CAROUSEL' | 'REELS' | 'STORIES' | 'VIDEO';
  isCarouselItem?: boolean;
  altText?: string;
  collaborators?: string[];
  coverUrl?: string;
  children?: string[];
  locationId?: string;
  shareToFeed?: boolean;
  thumbOffset?: number;
  trialParams?: InstagramTrialParams;
  userTags?: InstagramUserTag[];
};

/**
 * Configuration options for publishing content to an Instagram account.
 *
 * Combines media-specific publication settings with media container
 * processing and polling configuration.
 *
 * @property collaborators - Optional list of collaborator usernames.
 * @property locationId - Optional Instagram location identifier.
 * @property shareToFeed - Whether a reel should also appear in the feed.
 * @property thumbOffset - Optional video thumbnail offset in milliseconds.
 * @property coverUrl - Optional URL of the video cover image.
 * @property trialParams - Optional configuration for trial reels.
 * @property userTags - Optional list of users to tag in the media.
 * @property altText - Optional alternative text for image accessibility.
 * @property videoPostType - Optional video publication format.
 * Defaults to VIDEO when creating a single video container.
 * @property pollIntervalMs - Optional delay between container status checks
 * in milliseconds. Defaults to 60000.
 * @property maxPollAttempts - Optional maximum number of container status
 * checks. Defaults to 5.
 */
export type InstagramPublishOptions = {
  collaborators?: string[];
  locationId?: string;
  shareToFeed?: boolean;
  thumbOffset?: number;
  coverUrl?: string;
  trialParams?: InstagramTrialParams;
  userTags?: InstagramUserTag[];
  altText?: string;
  videoPostType?: InstagramVideoMediaType;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
};

/**
 * Represents the response returned after creating an Instagram media container.
 *
 * @property id - The unique identifier of the newly created media container.
 */
export type InstagramCreateMediaContainerResponse = {
  id: string;
};

/**
 * Represents the processing status of an Instagram media container.
 *
 * @property id - Optional unique identifier of the media container.
 * @property status - Optional descriptive processing status.
 * @property status_code - Optional standardized container processing status.
 */
export type InstagramContainerStatusResponse = {
  id?: string;
  status?: string;
  status_code?: InstagramContainerStatusCode;
};

/**
 * Represents the response returned after publishing an Instagram media container.
 *
 * @property id - The unique identifier of the published Instagram media.
 */
export type InstagramPublishMediaResponse = {
  id: string;
};

/**
 * Represents the error response structure returned by the Instagram Graph API.
 *
 * @property error - Optional details describing the API error.
 * @property error.message - Human-readable description of the error.
 * @property error.type - API error classification.
 * @property error.code - Numeric API error code.
 * @property error.error_subcode - Additional numeric error classification.
 * @property error.fbtrace_id - Trace identifier used for API diagnostics.
 */
type InstagramApiErrorResponse = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

/**
 * Default delay between Instagram media container status checks.
 *
 * Expressed in milliseconds and equivalent to 60 seconds.
 */
const DEFAULT_POLL_INTERVAL_MS = 60_000;

/**
 * Default maximum number of attempts to check whether an Instagram
 * media container is ready for publication.
 */
const DEFAULT_MAX_POLL_ATTEMPTS = 5;

/**
 * Writes an informational log entry for Instagram publishing operations.
 *
 * Prefixes log messages with the Instagram Publishing identifier and
 * includes optional contextual information for diagnostics.
 *
 * @param event - The name or description of the publishing event.
 * @param details - Optional key-value pairs containing event context.
 * @returns Nothing.
 */
function logInstagram(event: string, details: Record<string, unknown> = {}) {
  console.info(`[Instagram Publishing] ${event}`, details);
}

/**
 * Converts a relative media URL into a complete URL.
 *
 * Preserves existing HTTP and HTTPS URLs. Relative paths are combined
 * with the application base URL obtained through the Link utility.
 *
 * @param url - The original absolute or relative media URL.
 * @returns The complete media URL, or the original value if empty
 * or already an HTTP or HTTPS URL.
 */
function getFullMediaUrl(url: string): string {
  if (!url) {
    return url;
  }

  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }

  const baseUrl = Link.takesTo('/').get();
  return `${baseUrl}${url.startsWith('/') ? url : `/${url}`}`;
}

/**
 * Normalizes a list of Instagram collaborator usernames.
 *
 * Removes leading and trailing whitespace, filters empty values,
 * and eliminates duplicate usernames.
 *
 * @param collaborators - Optional array of collaborator usernames.
 * @returns An array of unique, non-empty usernames, or undefined
 * if no valid values remain.
 */
function normalizeCollaborators(collaborators?: string[]): string[] | undefined {
  const values = Array.from(new Set((collaborators ?? []).map((item) => item.trim()).filter(Boolean)));
  return values.length > 0 ? values : undefined;
}

/**
 * Determines whether a media URL represents an image or a video.
 *
 * Normalizes the media URL, removes its query string, and uses
 * the MIME type lookup utility to identify the media category.
 *
 * @param mediaUrl - The URL of the media item to evaluate.
 * @returns The detected media category, either image or video.
 * @throws {Error} If the media type cannot be identified as an image or video.
 *
 * @remarks
 * Media classification is based on MIME type lookup from the URL path.
 * The actual media content is not downloaded or inspected.
 */
function inferMediaKind(mediaUrl: string): 'image' | 'video' {
  const normalizedUrl = getFullMediaUrl(mediaUrl);
  const cleanUrl = normalizedUrl.split('?')[0];
  const mimeType = mime.lookup(cleanUrl) || '';

  if (mimeType.startsWith('image/')) {
    return 'image';
  }

  if (mimeType.startsWith('video/')) {
    return 'video';
  }

  throw new Error(`Unsupported Instagram media type for URL: ${mediaUrl}`);
}

/**
 * Parses and validates an HTTP response from the Instagram Graph API.
 *
 * Reads the response body as text and parses non-empty responses as JSON.
 * Empty response bodies are represented by an empty object.
 *
 * For unsuccessful HTTP responses, throws an error containing the
 * API-provided error message or a fallback HTTP status message.
 *
 * @template T - The expected type of the successful API response.
 * @param res - The HTTP response returned by the Fetch API.
 * @returns A promise resolving to the parsed response as type T.
 * @throws {Error} If the HTTP response indicates an unsuccessful request.
 * @throws {SyntaxError} If the response body contains invalid JSON.
 *
 * @remarks
 * The parsed response is cast to the expected type without runtime
 * schema validation.
 */
async function handleInstagramApiResponse<T>(res: Response): Promise<T> {
  const raw = await res.text();
  const json = raw ? (JSON.parse(raw) as T | InstagramApiErrorResponse) : ({} as T);

  if (!res.ok) {
    const error = json as InstagramApiErrorResponse;
    throw new Error(error.error?.message || `Instagram API request failed with status ${res.status}.`);
  }

  return json as T;
}

/**
 * Executes an authenticated HTTP request to the Instagram Graph API.
 *
 * Supports GET and POST requests with optional URL-encoded form data.
 * Excludes undefined and null values, serializes arrays as comma-separated
 * strings, and serializes objects as JSON strings.
 *
 * Authenticates requests using a Bearer access token, disables request
 * caching, logs response metadata, and delegates response validation
 * to handleInstagramApiResponse.
 *
 * @template T - The expected type of the successful API response.
 * @param path - The endpoint path relative to the Instagram Graph API base URL.
 * @param options - Configuration options for the API request.
 * @param options.method - The HTTP request method. Defaults to GET.
 * @param options.accessToken - The Instagram access token used for authentication.
 * @param options.body - Optional key-value pairs serialized as URL-encoded form data.
 * @returns A promise resolving to the parsed API response as type T.
 * @throws {Error} If the request fails or the API returns an unsuccessful response.
 * @throws {SyntaxError} If the response body contains invalid JSON.
 * @see handleInstagramApiResponse
 */
async function instagramRequest<T>(
  path: string,
  {
    method = 'GET',
    accessToken,
    body,
  }: {
    method?: 'GET' | 'POST';
    accessToken: string;
    body?: Record<string, unknown>;
  }
): Promise<T> {
  const url = `${INSTAGRAM_GRAPH_API_BASE_URL}${path}`;

  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(body ?? {})) {
    if (value === undefined || value === null) {
      continue;
    }

    if (Array.isArray(value)) {
      form.set(key, value.join(','));
    } else if (typeof value === 'object') {
      form.set(key, JSON.stringify(value));
    } else {
      form.set(key, String(value));
    }
  }

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
    },
    ...(body ? { body: form } : {}),
    cache: 'no-store',
  });

  logInstagram('API response', {
    method,
    path,
    status: res.status,
    ok: res.ok,
    body: body ? Object.fromEntries(form.entries()) : undefined,
  });

  return handleInstagramApiResponse<T>(res);
}

/**
 * Constructs an Instagram Graph API media container creation payload.
 *
 * Converts application-level option names into their corresponding API
 * field names, normalizes media URLs and collaborator usernames,
 * and conditionally includes supported publication properties.
 *
 * Preserves explicit boolean values for feed sharing and converts
 * thumbnail offsets into non-negative integers.
 *
 * @param options - Configuration options for creating a media container.
 * @returns A key-value object containing the media container API payload.
 *
 * @remarks
 * Optional properties are included according to their corresponding
 * conditions. This function does not perform platform-specific
 * compatibility validation between media types and publishing options.
 *
 * @see getFullMediaUrl
 * @see normalizeCollaborators
 */
function createMediaPayload(options: InstagramCreateMediaContainerOptions): Record<string, unknown> {
  const payload: Record<string, unknown> = {};

  if (options.caption) {
    payload.caption = options.caption;
  }

  if (options.imageUrl) {
    payload.image_url = getFullMediaUrl(options.imageUrl);
  }

  if (options.videoUrl) {
    payload.video_url = getFullMediaUrl(options.videoUrl);
  }

  if (options.mediaType) {
    payload.media_type = options.mediaType;
  }

  if (options.isCarouselItem) {
    payload.is_carousel_item = true;
  }

  if (options.altText) {
    payload.alt_text = options.altText;
  }

  const collaborators = normalizeCollaborators(options.collaborators);
  if (collaborators) {
    payload.collaborators = collaborators;
  }

  if (options.coverUrl) {
    payload.cover_url = getFullMediaUrl(options.coverUrl);
  }

  if (options.children && options.children.length > 0) {
    payload.children = options.children.join(',');
  }

  if (options.locationId) {
    payload.location_id = options.locationId;
  }

  if (typeof options.shareToFeed === 'boolean') {
    payload.share_to_feed = options.shareToFeed;
  }

  if (typeof options.thumbOffset === 'number') {
    payload.thumb_offset = Math.max(0, Math.trunc(options.thumbOffset));
  }

  if (options.trialParams) {
    payload.trial_params = options.trialParams;
  }

  if (options.userTags && options.userTags.length > 0) {
    payload.user_tags = options.userTags;
  }

  return payload;
}

/**
 * Creates a media container for a specified Instagram account.
 *
 * Constructs the media payload from the supplied options and sends
 * an authenticated POST request to the account's media endpoint.
 *
 * Media containers are used to prepare images, videos, reels, stories,
 * and carousel items before final publication.
 *
 * @param instagramAccountId - The platform-specific identifier of the Instagram account.
 * @param accessToken - The Instagram access token used for authentication.
 * @param options - Configuration options for the media container.
 * @returns A promise resolving to the newly created media container identifier.
 * @throws {Error} If the media container creation request fails.
 * @see createMediaPayload
 */
export async function createInstagramMediaContainer(
  instagramAccountId: string,
  accessToken: string,
  options: InstagramCreateMediaContainerOptions
): Promise<InstagramCreateMediaContainerResponse> {
  const payload = createMediaPayload(options);
  logInstagram('Creating media container', {
    instagramAccountId,
    options: payload,
  });

  return instagramRequest<InstagramCreateMediaContainerResponse>(`/${instagramAccountId}/media`, {
    method: 'POST',
    accessToken,
    body: payload,
  });
}

/**
 * Retrieves the current processing status of an Instagram media container.
 *
 * Requests the container identifier, descriptive status, and standardized
 * status code from the Instagram Graph API.
 *
 * @param containerId - The unique identifier of the Instagram media container.
 * @param accessToken - The Instagram access token used for authentication.
 * @returns A promise resolving to the current media container status.
 * @throws {Error} If the container status retrieval request fails.
 */
export async function getInstagramMediaContainerStatus(
  containerId: string,
  accessToken: string
): Promise<InstagramContainerStatusResponse> {
  return instagramRequest<InstagramContainerStatusResponse>(
    `/${containerId}?fields=id,status,status_code`,
    {
      accessToken,
    }
  );
}

/**
 * Polls an Instagram media container until it is considered ready
 * for publication or the configured attempt limit is reached.
 *
 * Retrieves and logs the container processing status on each attempt.
 * Returns immediately when the status code is missing, FINISHED,
 * or PUBLISHED.
 *
 * Containers reporting ERROR or EXPIRED are rejected immediately.
 * Other statuses are retried after the configured polling interval.
 *
 * @param containerId - The unique identifier of the Instagram media container.
 * @param accessToken - The Instagram access token used for authentication.
 * @param options - Optional media container polling configuration.
 * @param options.pollIntervalMs - Delay between polling attempts in milliseconds.
 * Defaults to DEFAULT_POLL_INTERVAL_MS.
 * @param options.maxPollAttempts - Maximum number of polling attempts.
 * Defaults to DEFAULT_MAX_POLL_ATTEMPTS.
 * @returns A promise resolving to the accepted media container status.
 * @throws {Error} If the container expires, encounters a processing error,
 * fails to become publishable within the configured attempts, or
 * the status retrieval request fails.
 *
 * @remarks
 * A missing status code is treated as an acceptable result by the
 * current implementation. The first status check occurs immediately,
 * and no delay is applied after the final polling attempt.
 *
 * @see getInstagramMediaContainerStatus
 */
export async function waitForInstagramMediaContainer(
  containerId: string,
  accessToken: string,
  options?: {
    pollIntervalMs?: number;
    maxPollAttempts?: number;
  }
): Promise<InstagramContainerStatusResponse> {
  const pollIntervalMs = options?.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const maxPollAttempts = options?.maxPollAttempts ?? DEFAULT_MAX_POLL_ATTEMPTS;

  for (let attempt = 1; attempt <= maxPollAttempts; attempt += 1) {
    const status = await getInstagramMediaContainerStatus(containerId, accessToken);
    const statusCode = status.status_code;

    logInstagram('Media container status', {
      containerId,
      attempt,
      maxPollAttempts,
      statusCode,
      status: status.status,
    });

    if (!statusCode || statusCode === 'FINISHED' || statusCode === 'PUBLISHED') {
      return status;
    }

    if (statusCode === 'ERROR' || statusCode === 'EXPIRED') {
      throw new Error(`Instagram media container ${containerId} is not publishable: ${statusCode}`);
    }

    if (attempt < maxPollAttempts) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }

  throw new Error(`Instagram media container ${containerId} did not become publishable in time.`);
}

/**
 * Publishes a previously created Instagram media container.
 *
 * Sends an authenticated POST request to the account's media publication
 * endpoint using the media container creation identifier.
 *
 * @param instagramAccountId - The platform-specific identifier of the Instagram account.
 * @param accessToken - The Instagram access token used for authentication.
 * @param creationId - The unique identifier of the media container to publish.
 * @returns A promise resolving to the published Instagram media identifier.
 * @throws {Error} If the media publication request fails.
 *
 * @remarks
 * This function does not independently verify the processing status
 * of the media container before attempting publication.
 */
export async function publishInstagramMediaContainer(
  instagramAccountId: string,
  accessToken: string,
  creationId: string
): Promise<InstagramPublishMediaResponse> {
  logInstagram('Publishing media container', {
    instagramAccountId,
    creationId,
  });

  return instagramRequest<InstagramPublishMediaResponse>(`/${instagramAccountId}/media_publish`, {
    method: 'POST',
    accessToken,
    body: {
      creation_id: creationId,
    },
  });
}

/**
 * Creates an Instagram media container for a single image or video.
 *
 * Automatically detects the media category from the supplied URL
 * and constructs a container using the appropriate publishing options.
 *
 * Image containers support captions, alternative text, collaborators,
 * location identifiers, and user tags.
 *
 * Video containers use the configured video publication format,
 * defaulting to VIDEO when no format is specified.
 *
 * @param instagramAccountId - The platform-specific identifier of the Instagram account.
 * @param accessToken - The Instagram access token used for authentication.
 * @param caption - The caption associated with the media.
 * @param mediaUrl - The URL of the image or video to publish.
 * @param options - Configuration options for media publication.
 * @returns A promise resolving to the newly created media container identifier.
 * @throws {Error} If the media type is unsupported or container creation fails.
 *
 * @remarks
 * Collaborators are excluded for containers using the VIDEO media type.
 * Feed sharing and trial parameters are included only for REELS.
 * This function creates the container without waiting for its processing
 * to complete.
 *
 * @see inferMediaKind
 * @see createInstagramMediaContainer
 */
async function createSingleInstagramMediaContainer(
  instagramAccountId: string,
  accessToken: string,
  caption: string,
  mediaUrl: string,
  options: InstagramPublishOptions
): Promise<string> {
  const mediaKind = inferMediaKind(mediaUrl);

  if (mediaKind === 'image') {
    const response = await createInstagramMediaContainer(instagramAccountId, accessToken, {
      imageUrl: mediaUrl,
      caption,
      altText: options.altText,
      collaborators: options.collaborators,
      locationId: options.locationId,
      userTags: options.userTags,
    });
    return response.id;
  }

  const mediaType = options.videoPostType ?? 'VIDEO';
  const response = await createInstagramMediaContainer(instagramAccountId, accessToken, {
    videoUrl: mediaUrl,
    caption,
    mediaType,
    collaborators: mediaType === 'VIDEO' ? undefined : options.collaborators,
    coverUrl: options.coverUrl,
    shareToFeed: mediaType === 'REELS' ? options.shareToFeed : undefined,
    thumbOffset: options.thumbOffset,
    trialParams: mediaType === 'REELS' ? options.trialParams : undefined,
    userTags: options.userTags,
    locationId: options.locationId,
  });

  return response.id;
}

/**
 * Creates an Instagram carousel media container from multiple media items.
 *
 * Detects the media category of each supplied URL, creates individual
 * child containers, and waits for each child container to become
 * publishable before creating the parent carousel container.
 *
 * Child containers are created sequentially, preserving the order
 * of the original media URLs.
 *
 * @param instagramAccountId - The platform-specific identifier of the Instagram account.
 * @param accessToken - The Instagram access token used for authentication.
 * @param caption - The caption associated with the carousel post.
 * @param mediaUrls - Array of image and video URLs included in the carousel.
 * @param options - Configuration options for carousel publication and polling.
 * @returns A promise resolving to the parent carousel container identifier.
 * @throws {Error} If more than 10 media items are supplied, a media type
 * is unsupported, container creation fails, or child processing fails.
 *
 * @remarks
 * This implementation limits carousel posts to a maximum of 10 media items.
 * User tags are applied to image child containers but excluded from
 * video child containers.
 *
 * Collaborators and location information are applied to the parent
 * carousel container. The parent container is returned without
 * waiting for its own processing to complete.
 *
 * @see createInstagramMediaContainer
 * @see waitForInstagramMediaContainer
 */
async function createInstagramCarouselContainer(
  instagramAccountId: string,
  accessToken: string,
  caption: string,
  mediaUrls: string[],
  options: InstagramPublishOptions
): Promise<string> {
  if (mediaUrls.length > 10) {
    throw new Error('Instagram carousel posts support a maximum of 10 media items.');
  }

  const childContainerIds: string[] = [];

  for (const mediaUrl of mediaUrls) {
    const mediaKind = inferMediaKind(mediaUrl);

    const childContainer = await createInstagramMediaContainer(instagramAccountId, accessToken, {
      ...(mediaKind === 'image'
        ? {
            imageUrl: mediaUrl,
          }
        : {
            videoUrl: mediaUrl,
            mediaType: 'VIDEO',
          }),
      isCarouselItem: true,
      userTags: mediaKind === 'video' ? undefined : options.userTags,
    });

    await waitForInstagramMediaContainer(childContainer.id, accessToken, {
      pollIntervalMs: options.pollIntervalMs,
      maxPollAttempts: options.maxPollAttempts,
    });

    childContainerIds.push(childContainer.id);
  }

  const carouselContainer = await createInstagramMediaContainer(instagramAccountId, accessToken, {
    caption,
    mediaType: 'CAROUSEL',
    children: childContainerIds,
    collaborators: options.collaborators,
    locationId: options.locationId,
  });

  return carouselContainer.id;
}

/**
 * Publishes content to a specified Instagram account.
 *
 * Validates the supplied media URLs and automatically determines whether
 * to create a single media container or a carousel container based on
 * the number of media items.
 *
 * Waits for the resulting media container to become publishable before
 * submitting the final publication request to the Instagram Graph API.
 *
 * Supports images, videos, reels, stories, and mixed-media carousel posts
 * through the corresponding media container creation workflows.
 *
 * @param instagramAccountId - The platform-specific identifier of the Instagram account.
 * @param accessToken - The Instagram access token used for authentication.
 * @param caption - The caption associated with the Instagram publication.
 * @param mediaUrls - Array of publicly accessible image or video URLs.
 * At least one media URL is required.
 * @param options - Optional configuration for media publication,
 * collaborator settings, user tagging, and container status polling.
 * Defaults to an empty configuration object.
 * @returns A promise resolving to the response containing the published
 * Instagram media identifier.
 * @throws {Error} If no media URLs are provided, the media type is unsupported,
 * the carousel item limit is exceeded, media container creation fails,
 * container processing fails, or final publication fails.
 *
 * @remarks
 * Single media items are handled through the single-container workflow,
 * while multiple media items are handled through the carousel workflow.
 *
 * Publication progress is logged throughout the process, including
 * container creation, processing status, API responses, and the
 * final published media identifier.
 *
 * The function does not create or update local database records.
 *
 * @see createSingleInstagramMediaContainer
 * @see createInstagramCarouselContainer
 * @see waitForInstagramMediaContainer
 * @see publishInstagramMediaContainer
 */
export async function publishToInstagramAccount(
  instagramAccountId: string,
  accessToken: string,
  caption: string,
  mediaUrls?: string[],
  options: InstagramPublishOptions = {}
): Promise<InstagramPublishMediaResponse> {
  logInstagram('Starting Instagram publish', {
    instagramAccountId,
    caption,
    mediaUrls,
    mediaCount: mediaUrls?.length ?? 0,
    options,
  });

  if (!Array.isArray(mediaUrls) || mediaUrls.length === 0) {
    throw new Error('Instagram publishing requires at least one public image or video URL.');
  }

  const creationId =
    mediaUrls.length === 1
      ? await createSingleInstagramMediaContainer(
          instagramAccountId,
          accessToken,
          caption,
          mediaUrls[0],
          options
        )
      : await createInstagramCarouselContainer(
          instagramAccountId,
          accessToken,
          caption,
          mediaUrls,
          options
        );

  await waitForInstagramMediaContainer(creationId, accessToken, {
    pollIntervalMs: options.pollIntervalMs,
    maxPollAttempts: options.maxPollAttempts,
  });

  const published = await publishInstagramMediaContainer(instagramAccountId, accessToken, creationId);
  logInstagram('Instagram publish completed', {
    instagramAccountId,
    creationId,
    publishedMediaId: published.id,
  });

  return published;
}
