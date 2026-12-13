/**
 * Clean wrapper around the Browser File System Access API (Chrome / Edge)
 * with graceful fallback checks for Firefox / Safari.
 */

export interface FsWritableFileStream {
  write: (data: string | Uint8Array | Blob | ArrayBuffer) => Promise<void>;
  close: () => Promise<void>;
}

export interface FsFileHandle {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<FsWritableFileStream>;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

export interface FsDirectoryHandle {
  kind: 'directory';
  name: string;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<FsFileHandle>;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

interface FsWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: { description?: string; accept: Record<string, string[]> }[];
    excludeAcceptAllOption?: boolean;
  }) => Promise<FsFileHandle>;
  showDirectoryPicker?: (options?: {
    mode?: 'read' | 'readwrite';
  }) => Promise<FsDirectoryHandle>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: { description?: string; accept: Record<string, string[]> }[];
  }) => Promise<FsFileHandle[]>;
}

export function supportsFileSystemAccess(): boolean {
  const w = window as unknown as FsWindow;
  return typeof w.showSaveFilePicker === 'function';
}

export function supportsDirectoryPicker(): boolean {
  const w = window as unknown as FsWindow;
  return typeof w.showDirectoryPicker === 'function';
}

export async function pickJsonSaveFile(suggestedName: string): Promise<FsFileHandle | null> {
  const w = window as unknown as FsWindow;
  if (!w.showSaveFilePicker) return null;
  try {
    return await w.showSaveFilePicker({
      suggestedName,
      types: [
        {
          description: 'Stücklisten-Konfiguration (JSON)',
          accept: { 'application/json': ['.json'] },
        },
      ],
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function pickConfigDirectory(): Promise<FsDirectoryHandle | null> {
  const w = window as unknown as FsWindow;
  if (!w.showDirectoryPicker) return null;
  try {
    return await w.showDirectoryPicker({ mode: 'readwrite' });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function pickExcelSaveFile(suggestedName: string): Promise<FsFileHandle | null> {
  const w = window as unknown as FsWindow;
  if (!w.showSaveFilePicker) return null;
  const safeName = suggestedName.toLowerCase().endsWith('.xlsx')
    ? suggestedName
    : `${suggestedName.replace(/\.xls$/i, '')}.xlsx`;
  try {
    return await w.showSaveFilePicker({
      suggestedName: safeName,
      types: [
        {
          description: 'Excel-Arbeitsmappe (.xlsx)',
          accept: {
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
          },
        },
      ],
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function pickJsonOpenFile(): Promise<{ file: File; handle: FsFileHandle } | null> {
  const w = window as unknown as FsWindow;
  if (!w.showOpenFilePicker) return null;
  try {
    const handles = await w.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'Stücklisten-Konfiguration (JSON)',
          accept: { 'application/json': ['.json'] },
        },
      ],
    });
    const handle = handles[0];
    if (!handle) return null;
    const file = await handle.getFile();
    return { file, handle };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function ensureWritePermission(
  handle: FsFileHandle | FsDirectoryHandle
): Promise<boolean> {
  try {
    if (handle.queryPermission) {
      const q = await handle.queryPermission({ mode: 'readwrite' });
      if (q === 'granted') return true;
    }
    if (handle.requestPermission) {
      const r = await handle.requestPermission({ mode: 'readwrite' });
      return r === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

export async function writeTextToFileHandle(handle: FsFileHandle, text: string): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await writable.write(text);
  } finally {
    await writable.close();
  }
}

export async function writeBytesToFileHandle(
  handle: FsFileHandle,
  bytes: Uint8Array
): Promise<void> {
  const writable = await handle.createWritable();
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writable.write(copy);
  } finally {
    await writable.close();
  }
}
