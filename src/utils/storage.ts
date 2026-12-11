import type { BeistellteilConfig, FastenerConfig, SavedFilter } from '../types/bom';

export interface PersistedProjectState {
  version: 1;
  fileName: string;
  includeDoc: boolean;
  savedFilters: SavedFilter[];
  beistellConfig: BeistellteilConfig;
  fastenerConfig?: FastenerConfig;
  updatedAt: number;
}

const STORAGE_PREFIX = 'inventor_bom_tool_v1::';

export function getStorageKey(fileName: string): string {
  return `${STORAGE_PREFIX}${fileName.trim().toLowerCase()}`;
}

export function loadProjectState(fileName: string): PersistedProjectState | null {
  try {
    const raw = localStorage.getItem(getStorageKey(fileName));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedProjectState;
    if (parsed && parsed.version === 1) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function saveProjectState(state: PersistedProjectState): void {
  try {
    localStorage.setItem(getStorageKey(state.fileName), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function exportProjectConfigJson(state: PersistedProjectState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const base = state.fileName.replace(/\.xlsx?$/i, '').replace(/[^a-zA-Z0-9äöüÄÖÜß_-]+/g, '_');
  a.href = url;
  a.download = `${base}_konfiguration.json`;
  a.click();
  URL.revokeObjectURL(url);
}
