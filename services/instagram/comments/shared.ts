/**
 * @fileoverview Shared types, constants, and HTTP request utilities for
 * Instagram comment management services.
 *
 * Provides centralized API configuration, URL construction, authentication,
 * response parsing, pagination types, and API error handling.
 * 
 * @module services/instagram/comments/shared
 */

/**
 * Base URL for Instagram Graph API requests.
 *
 * Specifies the API host and version used by Instagram comment services.
 */
export const INSTAGRAM_GRAPH_API_BASE_URL = 'https://graph.instagram.com/v25.0';

/**
 * Represents cursor-based pagination metadata returned by the Instagram Graph API.
 *
 * @property cursors - Optional pagination cursors.
 * @property cursors.before - Cursor for retrieving the previous page.
 * @property cursors.after - Cursor for retrieving the next page.
 * @property next - URL for retrieving the next page of results.
 */
export type InstagramPaging = {
  cursors?: {
    before?: string;
    after?: string;
  };
  next?: string;
};

/**
 * Represents identifying information about an Instagram comment author.
 *
 * @property id - The unique identifier of the comment author.
 * @property username - The Instagram username of the comment author.
 */
export type InstagramCommentAuthor = {
  id?: string;
  username?: string;
};

/**
 * Represents an Instagram comment or comment reply.
 *
 * Contains comment content, author information, engagement metrics,
 * moderation status, associated media, and nested replies.
 *
 * @property id - The unique identifier of the comment.
 * @property text - The text content of the comment.
 * @property timestamp - The timestamp indicating when the comment was created.
 * @property hidden - Whether the comment is hidden.
 * @property like_count - The number of likes received by the comment.
 * @property parent_id - The identifier of the parent comment, if applicable.
 * @property user - The user identifier associated with the comment.
 * @property username - The Instagram username of the comment author.
 * @property from - Identifying information about the comment author.
 * @property media - The media item associated with the comment.
 * @property media.id - The unique identifier of the associated media item.
 * @property replies - Nested replies associated with the comment.
 * @property replies.data - Array of nested Instagram comment replies.
 * @property replies.paging - Pagination information for nested replies.
 */
export type InstagramComment = {
  id: string;
  text?: string;
  timestamp?: string;
  hidden?: boolean;
  like_count?: number;
  parent_id?: string;
  user?: string;
  username?: string;
  from?: InstagramCommentAuthor;
  media?: {
    id?: string;
  };
  replies?: {
    data?: InstagramComment[];
    paging?: InstagramPaging;
  };
};

/**
 * Represents the Instagram Graph API response for retrieving media comments.
 *
 * @property data - Array of comments associated with the media item.
 * @property paging - Optional pagination metadata for additional comments.
 */
export type InstagramCommentsResponse = {
  data: InstagramComment[];
  paging?: InstagramPaging;
};

/**
 * Represents the Instagram Graph API response for retrieving comment replies.
 *
 * @property data - Array of replies associated with the parent comment.
 * @property paging - Optional pagination metadata for additional replies.
 */
export type InstagramCommentRepliesResponse = {
  data: InstagramComment[];
  paging?: InstagramPaging;
};

/**
 * Represents the Instagram Graph API response after creating a comment reply.
 *
 * @property id - The unique identifier of the newly created reply.
 */
export type InstagramReplyCommentResponse = {
  id: string;
};

/**
 * Represents a success-status response returned by the Instagram Graph API.
 *
 * Commonly used for comment deletion, visibility updates, and changes
 * to media commenting settings.
 *
 * @property success - Whether the requested operation was successful.
 */
export type InstagramSuccessResponse = {
  success: boolean;
};

/**
 * Represents the error response structure returned by the Instagram Graph API.
 *
 * @property error - Optional details describing the API error.
 * @property error.message - Human-readable description of the error.
 * @property error.type - The category or type of the API error.
 * @property error.code - The numeric API error code.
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
 * Constructs a complete Instagram Graph API request URL.
 *
 * Combines the configured API base URL with the specified endpoint path
 * and appends valid query parameters.
 *
 * Undefined, null, and empty string query values are excluded.
 * Numeric and boolean values are converted to strings.
 *
 * @param path - The API endpoint path relative to the configured base URL.
 * @param query - Optional key-value pairs representing URL query parameters.
 * @returns The complete API request URL as a string.
 * @throws {TypeError} If the constructed URL is invalid.
 */
function buildInstagramUrl(path: string, query?: Record<string, string | number | boolean | undefined>): string {
  const url = new URL(`${INSTAGRAM_GRAPH_API_BASE_URL}${path}`);

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') {
      continue;
    }

    url.searchParams.set(key, String(value));
  }

  return url.toString();
}

/**
 * Parses and validates an HTTP response from the Instagram Graph API.
 *
 * Reads the response body as text and parses it as JSON when content
 * is available. Empty response bodies are represented by an empty object.
 *
 * For unsuccessful HTTP responses, throws an error containing the API
 * error message or a fallback message based on the HTTP status code.
 *
 * @template T - The expected type of the successful API response.
 * @param res - The HTTP response returned by the fetch request.
 * @returns A promise resolving to the parsed API response as type T.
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
 * Supports GET, POST, and DELETE requests with optional query parameters
 * and JSON request bodies.
 *
 * Authenticates requests using a Bearer access token and automatically
 * sets the JSON content type when a request body is provided.
 *
 * Disables request caching and delegates response parsing and HTTP error
 * handling to handleInstagramApiResponse.
 *
 * @template T - The expected type of the successful API response.
 * @param path - The API endpoint path relative to the configured base URL.
 * @param options - Configuration options for the API request.
 * @param options.method - The HTTP request method. Defaults to GET.
 * @param options.accessToken - The Instagram access token used for authentication.
 * @param options.query - Optional query parameters appended to the request URL.
 * @param options.body - Optional request payload serialized as JSON.
 * @returns A promise resolving to the parsed API response as type T.
 * @throws {Error} If the network request fails or the API returns an
 * unsuccessful HTTP response.
 * @throws {SyntaxError} If the response body contains invalid JSON.
 * @see buildInstagramUrl
 * @see handleInstagramApiResponse
 */
export async function instagramRequest<T>(
  path: string,
  {
    method = 'GET',
    accessToken,
    query,
    body,
  }: {
    method?: 'GET' | 'POST' | 'DELETE';
    accessToken: string;
    query?: Record<string, string | number | boolean | undefined>;
    body?: Record<string, unknown>;
  }
): Promise<T> {
  const res = await fetch(buildInstagramUrl(path, query), {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
  });

  return handleInstagramApiResponse<T>(res);
}
