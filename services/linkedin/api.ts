/**
 * @fileoverview Core LinkedIn API integration services.
 *
 * Handles OAuth token exchange, user profile retrieval, media uploads,
 * post publishing, and feed retrieval through LinkedIn API endpoints.
 * 
 * @module services/linkedin/api
 */

'use server';

import { logError } from '@/services/error-logging';

/** Base URL for LinkedIn v2 API endpoints. */
const API_BASE_URL = 'https://api.linkedin.com/v2';

/** Base URL for LinkedIn REST API endpoints. */
const REST_API_BASE_URL = 'https://api.linkedin.com/rest';

/** LinkedIn OAuth endpoint for exchanging authorization codes for tokens. */
const OAUTH_URL = 'https://www.linkedin.com/oauth/v2/accessToken';

/**
 * Represents the OAuth token response returned by LinkedIn.
 *
 * @property access_token - Access token used to authenticate API requests.
 * @property expires_in - Access token lifetime in seconds.
 * @property refresh_token - Optional token used to renew access.
 * @property refresh_token_expires_in - Optional refresh token lifetime in seconds.
 * @property scope - Permissions granted to the access token.
 */
type AccessTokenResponse = {
    access_token: string;
    expires_in: number;
    refresh_token?: string;
    refresh_token_expires_in?: number;
    scope: string;
};

/**
 * Represents an error response returned by the LinkedIn API.
 *
 * @property error - OAuth or API error identifier.
 * @property error_description - Human-readable description of the error.
 * @property message - Detailed API error message.
 * @property serviceErrorCode - LinkedIn-specific service error code.
 * @property code - Additional error identifier.
 * @property status - HTTP status code associated with the error.
 */
type ErrorResponse = {
    error?: string;
    error_description?: string;
    message?: string; // Adding this to catch more error details
    serviceErrorCode?: number;
    code?: string;
    status?: number;
};

/**
 * Represents a LinkedIn member's profile retrieved through OpenID Connect.
 *
 * @property sub - Unique LinkedIn member identifier.
 * @property name - Full display name of the member.
 * @property given_name - Member's given name.
 * @property family_name - Member's family name.
 * @property picture - Optional profile picture URL.
 * @property email - Optional email address.
 * @property email_verified - Whether the email address has been verified.
 */
type LinkedInProfile = {
    sub: string; // OIDC uses 'sub' for user ID
    name: string;
    given_name: string;
    family_name: string;
    picture?: string;
    email?: string;
    email_verified?: boolean;
}

/**
 * Represents the response returned after successfully creating a LinkedIn post.
 *
 * @property id - Unique identifier of the created post.
 */
type PostResponse = {
    id: string;
}

/**
 * Represents an individual post retrieved from a LinkedIn member's feed.
 *
 * @property id - Unique LinkedIn post identifier or URN.
 * @property author - URN identifying the post author.
 * @property commentary - Text content of the post.
 * @property createdAt - Post creation timestamp in milliseconds.
 * @property publishedAt - Post publication timestamp in milliseconds.
 */
type FeedPost = {
    id: string; // e.g., "urn:li:share:..."
    author: string;
    commentary: string;
    createdAt: number;
    publishedAt: number;
};

/**
 * Represents a collection of posts returned by the LinkedIn feed API.
 *
 * @property elements - Array of retrieved LinkedIn posts.
 * @property paging - Pagination metadata returned by LinkedIn.
 */
type FeedResponse = {
    elements: FeedPost[];
    paging: object;
};

/**
 * Represents the response returned when registering a media upload.
 *
 * @property value - Media upload registration details.
 * @property value.uploadMechanism - Available media upload mechanism.
 * @property value.asset - URN identifying the registered media asset.
 */
type RegisterUploadResponse = {
    value: {
        uploadMechanism: {
            "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest": {
                uploadUrl: string;
            }
        },
        asset: string;
    }
}

/**
 * Processes a LinkedIn API response and normalizes its returned data.
 *
 * Extracts detailed error messages from unsuccessful responses, retrieves
 * resource identifiers from HTTP 201 response headers, and parses successful
 * JSON responses. Returns an empty object when a successful response body
 * cannot be parsed as JSON.
 *
 * @template T - Expected response data type.
 * @param res - HTTP response returned by the LinkedIn API.
 * @returns A promise resolving to the processed response data.
 * @throws {Error} When the API returns an unsuccessful HTTP response.
 */
async function handleApiResponse<T>(res: Response): Promise<T> {
    if (!res.ok) {
        const json = await res.json().catch(() => ({})); // Catch JSON parsing errors
        const error = json as ErrorResponse;
        console.error('LinkedIn API Error:', error);
        // Use a more detailed error message if available
        const message = error.message || error.error_description || 'An unknown LinkedIn API error occurred.';
        throw new Error(message);
    }
    // For 201 Created from Posts API, the ID is in headers, body is empty
    if (res.status === 201) {
        const id = res.headers.get('x-restli-id');
        return { id: id } as T;
    }
    return res.json().catch(() => ({} as T)); // Handle empty JSON body on success
}

/**
 * Exchanges a LinkedIn OAuth authorization code for an access token.
 *
 * Submits the authorization code, configured application credentials,
 * and redirect URI to the LinkedIn OAuth token endpoint.
 *
 * @param code - Authorization code received from the LinkedIn OAuth callback.
 * @returns A promise resolving to the access token and associated token metadata.
 * @throws {Error} When the token exchange request fails.
 */
export async function exchangeCodeForToken(code: string): Promise<AccessTokenResponse> {
    const params = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: process.env.SOCIALS_LINKEDIN_CLIENT_ID!,
        client_secret: process.env.SOCIALS_LINKEDIN_CLIENT_SECRET!,
        redirect_uri: 'https://khanalcwani.com/bridge/callback.v1/auth.linkedin',
    });

    const res = await fetch(OAUTH_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: params.toString()
    });

    return handleApiResponse<AccessTokenResponse>(res);
}

/**
 * Retrieves the authenticated LinkedIn member's basic profile information.
 *
 * Uses the OpenID Connect userinfo endpoint to obtain the member's
 * unique identifier, name, and other available profile details.
 *
 * @param accessToken - Valid LinkedIn OAuth access token.
 * @returns A promise resolving to the authenticated member's profile.
 * @throws {Error} When the profile retrieval request fails.
 */
export async function getUserProfile(accessToken: string): Promise<LinkedInProfile> {
    const res = await fetch(`${API_BASE_URL}/userinfo`, {
        headers: {
            'Authorization': `Bearer ${accessToken}`,
        }
    });
    return handleApiResponse<LinkedInProfile>(res);
}

/**
 * Converts a relative media URL into a URL using the configured site domain.
 *
 * URLs beginning with "http" and empty values are returned unchanged.
 *
 * @param url - Media URL or relative media path.
 * @returns The resolved media URL.
 */
const getFullMediaUrl = (url: string) => {
    return url && !url.startsWith('http') ? `https://neupgroup.com${url}` : url;
};

/**
 * Registers an image asset for upload to LinkedIn.
 *
 * Performs the first step of the LinkedIn image publishing workflow by
 * registering a feed-share image asset under the specified author.
 *
 * @param accessToken - Valid LinkedIn OAuth access token.
 * @param authorUrn - URN identifying the owner of the media asset.
 * @returns A promise resolving to the upload URL and registered asset URN.
 * @throws {Error} When the media registration request fails.
 */
async function registerLinkedInImageUpload(accessToken: string, authorUrn: string): Promise<{ uploadUrl: string, assetUrn: string }> {
    const registerUploadRequest = {
        registerUploadRequest: {
            recipes: ["urn:li:digitalmediaRecipe:feedshare-image"],
            owner: authorUrn,
            serviceRelationships: [
                {
                    relationshipType: "OWNER",
                    identifier: "urn:li:userGeneratedContent"
                }
            ]
        }
    };

    const res = await fetch(`${API_BASE_URL}/assets?action=registerUpload`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'X-Restli-Protocol-Version': '2.0.0',
        },
        body: JSON.stringify(registerUploadRequest)
    });

    const responseData = await handleApiResponse<RegisterUploadResponse>(res);

    return {
        uploadUrl: responseData.value.uploadMechanism["com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"].uploadUrl,
        assetUrn: responseData.value.asset
    };
}


/**
 * Uploads an image's binary content to a registered LinkedIn upload URL.
 *
 * Resolves the source media URL, retrieves the image as an array buffer,
 * and transfers its binary content to the LinkedIn media upload endpoint.
 *
 * @param uploadUrl - Upload endpoint provided during media registration.
 * @param mediaUrl - Source image URL or relative media path.
 * @param accessToken - Valid LinkedIn OAuth access token.
 * @returns A promise that resolves when the image upload completes.
 * @throws {Error} When the source image cannot be retrieved or uploaded.
 */
async function uploadImageToLinkedIn(uploadUrl: string, mediaUrl: string, accessToken: string) {
    const imageUrl = getFullMediaUrl(mediaUrl);
    const imageResponse = await fetch(imageUrl);
    if (!imageResponse.ok) {
        throw new Error(`Failed to fetch image from URL: ${imageUrl}`);
    }
    const imageBuffer = await imageResponse.arrayBuffer();

    const res = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/octet-stream',
        },
        body: imageBuffer
    });

    if (!res.ok) {
        throw new Error(`LinkedIn image binary upload failed with status: ${res.status}`);
    }
}


/**
 * Publishes a public post to a LinkedIn member's feed using the UGC Posts API.
 *
 * Supports text-only posts and posts containing a single image. When multiple
 * media URLs are provided, only the first image is processed.
 *
 * If image registration or upload fails, the error is logged and publishing
 * falls back to a text-only post containing the intended image URL.
 *
 * @param accessToken - Valid LinkedIn OAuth access token with publishing permissions.
 * @param authorUrn - URN identifying the post author (e.g., 'urn:li:person:xxxx').
 * @param content - Text content of the post.
 * @param mediaUrls - Optional array of media URLs. Only the first image is used.
 * @returns A promise resolving to an object containing the created post ID.
 * @throws {Error} When the post publishing request fails.
 */
export async function publishToLinkedIn(
    accessToken: string,
    authorUrn: string,
    content: string,
    mediaUrls?: string[]
): Promise<PostResponse> {
    const postData: any = {
        author: authorUrn,
        lifecycleState: 'PUBLISHED',
        specificContent: {
            'com.linkedin.ugc.ShareContent': {
                shareCommentary: {
                    text: content,
                },
                shareMediaCategory: 'NONE',
            },
        },
        visibility: {
            'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC',
        },
    };

    if (mediaUrls && mediaUrls.length > 0) {
        // LinkedIn's UGC Posts API for members supports one image or one video.
        // We'll implement for one image for now.
        const mediaUrl = mediaUrls[0];

        try {
            // Step 1 & 2: Register and upload the image
            const { uploadUrl, assetUrn } = await registerLinkedInImageUpload(accessToken, authorUrn);
            await uploadImageToLinkedIn(uploadUrl, mediaUrl, accessToken);

            // Step 3: Include the asset in the post
            postData.specificContent['com.linkedin.ugc.ShareContent'].shareMediaCategory = 'IMAGE';
            postData.specificContent['com.linkedin.ugc.ShareContent'].media = [
                {
                    status: 'READY',
                    media: assetUrn,
                }
            ];

        } catch (error: any) {
            console.error("LinkedIn image upload failed:", error);
            // Fallback to a text-only post if image upload fails
            await logError({
                process: 'publishToLinkedIn',
                location: 'LinkedIn Image Upload',
                errorMessage: 'Image upload failed, falling back to text-only post.',
                context: { originalError: error.message, authorUrn },
            });
            postData.specificContent['com.linkedin.ugc.ShareContent'].shareCommentary.text = `${content}\n\n(Image intended: ${getFullMediaUrl(mediaUrl)})`;
        }
    }

    const res = await fetch(`${API_BASE_URL}/ugcPosts`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'X-Restli-Protocol-Version': '2.0.0',
        },
        body: JSON.stringify(postData),
    });

    return handleApiResponse<PostResponse>(res);
}


/**
 * Retrieves posts published by a specified LinkedIn member.
 *
 * Uses the LinkedIn REST Posts API to retrieve up to 25 posts,
 * sorted by creation time. Additional pages are not retrieved.
 *
 * @param accessToken - Valid LinkedIn OAuth access token with required read permissions.
 * @param authorUrn - URN identifying the author whose posts are retrieved.
 * @returns A promise resolving to the retrieved posts and pagination metadata.
 * @throws {Error} When the post retrieval request fails.
 */
export async function getLinkedInPosts(accessToken: string, authorUrn: string): Promise<FeedResponse> {
    const params = new URLSearchParams({
        q: 'author',
        author: authorUrn,
        count: '25', // Fetch up to 25 posts
        sortBy: 'CREATED'
    });

    const res = await fetch(`${REST_API_BASE_URL}/posts?${params.toString()}`, {
        headers: {
            'Authorization': `Bearer ${accessToken}`,
            'X-Restli-Protocol-Version': '2.0.0',
            'Linkedin-Version': '202402',
        }
    });

    return handleApiResponse<FeedResponse>(res);
}
