declare const __ECLIPSE_API_URL__: string;
declare const __ECLIPSE_STORAGE_URL__: string;
declare const __ECLIPSE_MEDIA_URL__: string;
declare const __ECLIPSE_UPDATE_URL__: string | null;

export const API_URL = __ECLIPSE_API_URL__;

/**
 * The bucket with attached files, ending in a slash. The app loads and saves files from nowhere
 * else, also not from other buckets of the same provider.
 */
export const STORAGE_URL = __ECLIPSE_STORAGE_URL__;

/** LiveKit. The app sends sound and pictures nowhere else. */
export const MEDIA_URL = __ECLIPSE_MEDIA_URL__;

/** Where new versions are. Null for a build that does not update itself. */
export const UPDATE_URL = __ECLIPSE_UPDATE_URL__;

/** The only origin the packaged interface runs on. */
export const APP_ORIGIN = 'app://eclipse';
