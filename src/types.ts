export type FolderRef = { id: string; resourceKey?: string };
export type DriveFile = { id: string; name: string; mimeType: string; size?: string; resourceKey?: string };
export type Part = { id: string; name: string; size: number; mimeType: string; resourceKey?: string };
/** `id` is the Drive folder id. A book can be reachable from several sources. */
export type Book = { id: string; title: string; genre: string; parts: Part[]; coverId?: string; sourceIds: string[] };
export type Source = { id: string; name: string; ref: FolderRef; checkedAt: number };
export type Progress = { bookId: string; partId: string; partIndex: number; seconds: number; done: boolean; updatedAt: number };
export type Settings = { id: 'app'; speed: number; currentBookId?: string };
