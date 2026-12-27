declare const __ECLIPSE_API_URL__: string;
declare const __ECLIPSE_STORAGE_URL__: string;

export const API_URL = __ECLIPSE_API_URL__;

/** Where attached files are. The app loads and saves files from nowhere else. */
export const STORAGE_ORIGIN = __ECLIPSE_STORAGE_URL__;

/** The only origin the packaged interface runs on. */
export const APP_ORIGIN = 'app://eclipse';
