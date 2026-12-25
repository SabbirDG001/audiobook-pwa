export const APP_NAME = 'Audacity';
/** Visible to anyone who opens the app. Google limits it to this site and to the Drive API. */
export const DRIVE_KEY: string = import.meta.env.VITE_DRIVE_KEY ?? '';
export const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
