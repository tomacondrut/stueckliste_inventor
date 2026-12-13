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

export function supportsOpenFilePicker(): boolean {
  const w = window as unknown as FsWindow;
  return typeof w.showOpenFilePicker === 'function';
}

export async function pickExcelOpenFile(): Promise<{ file: File; handle: FsFileHandle } | null> {
  const w = window as unknown as FsWindow;
  if (!w.showOpenFilePicker) return null;
  try {
    const handles = await w.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'Excel-Stückliste (.xlsx, .xls, .csv)',
          accept: {
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
            'application/vnd.ms-excel': ['.xls'],
            'text/csv': ['.csv'],
          },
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

export async function queryReadPermission(
  handle: FsFileHandle
): Promise<'granted' | 'denied' | 'prompt'> {
  try {
    if (handle.queryPermission) {
      return await handle.queryPermission({ mode: 'read' });
    }
    return 'granted';
  } catch {
    return 'prompt';
  }
}

export async function ensureReadPermission(handle: FsFileHandle): Promise<boolean> {
  try {
    if (handle.queryPermission) {
      const q = await handle.queryPermission({ mode: 'read' });
      if (q === 'granted') return true;
    }
    if (handle.requestPermission) {
      const r = await handle.requestPermission({ mode: 'read' });
      return r === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

// --- IndexedDB persistence for FileSystemFileHandle (auto-open from Excel container links) ---

const HANDLE_DB_NAME = 'stag_stueckliste_handles_v1';
const HANDLE_STORE_NAME = 'excel_containers';

export interface StoredContainerHandleRecord {
  key: string;
  containerId?: string;
  fileName: string;
  handle: FsFileHandle;
  savedAt: number;
}

function openHandleDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(HANDLE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(HANDLE_STORE_NAME)) {
          db.createObjectStore(HANDLE_STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function normalizeHandleFileNameKey(fileName: string): string {
  return `file::${fileName.trim().toLowerCase()}`;
}

function normalizeHandleContainerKey(containerId: string): string {
  return `id::${containerId.trim()}`;
}

/**
 * Persists a FileSystemFileHandle in IndexedDB (indexed by both containerId and normalized fileName)
 * so clicking the link inside the Excel container can re-open the exact file automatically or in 1 click.
 */
export async function saveContainerFileHandle(
  containerId: string | null | undefined,
  fileName: string,
  handle: FsFileHandle
): Promise<void> {
  const db = await openHandleDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(HANDLE_STORE_NAME, 'readwrite');
      const store = tx.objectStore(HANDLE_STORE_NAME);
      const now = Date.now();
      if (containerId && containerId.trim()) {
        const recById: StoredContainerHandleRecord = {
          key: normalizeHandleContainerKey(containerId),
          containerId: containerId.trim(),
          fileName,
          handle,
          savedAt: now,
        };
        store.put(recById);
      }
      if (fileName && fileName.trim()) {
        const recByFile: StoredContainerHandleRecord = {
          key: normalizeHandleFileNameKey(fileName),
          containerId: containerId?.trim() || undefined,
          fileName,
          handle,
          savedAt: now,
        };
        store.put(recByFile);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } finally {
    db.close();
  }
}

export async function loadContainerFileHandle(
  containerId: string | null | undefined,
  fileName: string | null | undefined
): Promise<StoredContainerHandleRecord | null> {
  const db = await openHandleDb();
  if (!db) return null;
  try {
    const readByKey = (key: string) =>
      new Promise<StoredContainerHandleRecord | null>((resolve) => {
        const tx = db.transaction(HANDLE_STORE_NAME, 'readonly');
        const store = tx.objectStore(HANDLE_STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => resolve((req.result as StoredContainerHandleRecord) || null);
        req.onerror = () => resolve(null);
      });

    if (containerId && containerId.trim()) {
      const byId = await readByKey(normalizeHandleContainerKey(containerId));
      if (byId?.handle) return byId;
    }
    if (fileName && fileName.trim()) {
      const byFile = await readByKey(normalizeHandleFileNameKey(fileName));
      if (byFile?.handle) return byFile;
    }
    return null;
  } finally {
    db.close();
  }
}
