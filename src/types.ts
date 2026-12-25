export type FolderRef = { id: string; resourceKey?: string };
export type DriveFile = { id: string; name: string; mimeType: string; size?: string; resourceKey?: string };
/** `gone`: no longer in Drive, kept because it is saved on the phone. */
export type Part = { id: string; name: string; size: number; mimeType: string; resourceKey?: string; gone?: boolean };
/** `id` is the Drive folder id. A book can be reachable from several sources. */
export type Book = { id: string; title: string; genre: string; parts: Part[]; coverId?: string; sourceIds: string[] };
export type Source = { id: string; name: string; ref: FolderRef; checkedAt: number };
export type Progress = { bookId: string; partId: string; partIndex: number; seconds: number; done: boolean; updatedAt: number };
export type Settings = { id: 'app'; speed: number; currentBookId?: string; queue?: { bookId: string; partId: string; held: boolean }[] };
