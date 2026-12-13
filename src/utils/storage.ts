import * as XLSX from 'xlsx';
import type { BeistellteilConfig, ConfigScope, FastenerConfig, SavedFilter } from '../types/bom';

export interface PersistedProjectState {
  version: 1;
  scope: ConfigScope;
  fileName: string;
  includeDoc: boolean;
  savedFilters: SavedFilter[];
  beistellConfig: BeistellteilConfig;
  fastenerConfig?: FastenerConfig;
  updatedAt: number;
}

export const CONFIG_SHEET_NAME = '_STKL_CONFIG';
const CONFIG_MAGIC_HEADER = 'STKL_CONFIG_JSON_V1';
const CHUNK_SIZE = 25000;

const STORAGE_PREFIX = 'inventor_bom_tool_v1::';
const GLOBAL_STORAGE_KEY = 'inventor_bom_tool_v1::__GLOBAL_CONFIG__';
const PREF_SCOPE_KEY = 'inventor_bom_tool_v1::__LAST_SCOPE__';

export function getStorageKey(fileName: string): string {
  return `${STORAGE_PREFIX}${fileName.trim().toLowerCase()}`;
}

export function loadProjectState(fileName: string): PersistedProjectState | null {
  try {
    const raw = localStorage.getItem(getStorageKey(fileName));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedProjectState;
    if (parsed && parsed.version === 1) {
      return { ...parsed, scope: parsed.scope ?? 'current_file' };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveProjectState(state: PersistedProjectState): void {
  try {
    const toSave: PersistedProjectState = { ...state, scope: 'current_file' };
    localStorage.setItem(getStorageKey(state.fileName), JSON.stringify(toSave));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function loadGlobalProjectState(): PersistedProjectState | null {
  try {
    const raw = localStorage.getItem(GLOBAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedProjectState;
    if (parsed && parsed.version === 1) {
      return { ...parsed, scope: 'global' };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveGlobalProjectState(state: PersistedProjectState): void {
  try {
    const cleaned = sanitizeStateForScope(state, 'global');
    localStorage.setItem(GLOBAL_STORAGE_KEY, JSON.stringify(cleaned));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function clearGlobalProjectState(): void {
  try {
    localStorage.removeItem(GLOBAL_STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export function loadPreferredScope(): ConfigScope {
  try {
    const v = localStorage.getItem(PREF_SCOPE_KEY);
    if (v === 'global' || v === 'current_file') return v;
  } catch {
    // Ignore
  }
  return 'current_file';
}

export function savePreferredScope(scope: ConfigScope): void {
  try {
    localStorage.setItem(PREF_SCOPE_KEY, scope);
  } catch {
    // Ignore
  }
}

/**
 * Prepares a configuration object for the chosen scope:
 * - 'current_file': keeps everything including position-specific overrides (e.g. "1.1.3.4").
 * - 'global': keeps part-number-based rules, buyers, categories, part-grouped filters & fastener keywords
 *   so the config transfers cleanly across multiple Excel BOMs without stale position IDs.
 */
export function sanitizeStateForScope(
  state: PersistedProjectState,
  scope: ConfigScope
): PersistedProjectState {
  if (scope === 'current_file') {
    return { ...state, scope: 'current_file' };
  }

  // Filter out position-specific keys (Objekt paths like "1.2.3") from global maps where possible,
  // preserving part-number-keyed entries (and keeping non-Objekt keys).
  const isPositionId = (k: string) => /^\d+(\.\d+)+(#\d+)?$/.test(k.trim());

  const filteredNotes: Record<string, string> = {};
  for (const [k, v] of Object.entries(state.beistellConfig.notes || {})) {
    if (!isPositionId(k)) filteredNotes[k] = v;
  }

  const filteredBuyerAssign: Record<string, string> = {};
  for (const [k, v] of Object.entries(state.beistellConfig.buyerAssignments || {})) {
    if (!isPositionId(k)) filteredBuyerAssign[k] = v;
  }

  const filteredCatAssign: Record<string, string> = {};
  for (const [k, v] of Object.entries(state.beistellConfig.categoryAssignments || {})) {
    if (!isPositionId(k)) filteredCatAssign[k] = v;
  }

  return {
    ...state,
    scope: 'global',
    fileName: '*',
    savedFilters: (state.savedFilters || []).filter((f) => f.groupMode === 'by_part'),
    beistellConfig: {
      ...state.beistellConfig,
      suppliedPositions: [],
      excludedPositions: [],
      notes: filteredNotes,
      buyerAssignments: filteredBuyerAssign,
      categoryAssignments: filteredCatAssign,
    },
  };
}

export function buildConfigJsonString(state: PersistedProjectState): string {
  const prepared = sanitizeStateForScope(state, state.scope);
  return JSON.stringify(prepared, null, 2);
}

export function getSuggestedConfigFileName(state: PersistedProjectState): string {
  if (state.scope === 'global') {
    return 'stueckliste_globale_konfiguration.json';
  }
  const base = state.fileName
    .replace(/\.xlsx?$/i, '')
    .replace(/[^a-zA-Z0-9äöüÄÖÜß_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `${base || 'stueckliste'}_konfiguration.json`;
}

export function downloadConfigJsonFallback(state: PersistedProjectState, fileName?: string): void {
  const json = buildConfigJsonString(state);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName || getSuggestedConfigFileName(state);
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Extracts an embedded configuration from the hidden `_STKL_CONFIG` sheet of an Excel workbook, if present.
 */
export function extractEmbeddedConfigFromWorkbook(
  workbook: XLSX.WorkBook
): PersistedProjectState | null {
  const ws = workbook.Sheets[CONFIG_SHEET_NAME];
  if (!ws) return null;

  try {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    if (rows.length < 2) return null;
    const header = String(rows[0]?.[0] ?? '').trim();
    if (header !== CONFIG_MAGIC_HEADER) return null;

    let json = '';
    for (let r = 1; r < rows.length; r++) {
      const chunk = String(rows[r]?.[0] ?? '');
      if (chunk) json += chunk;
    }
    if (!json) return null;

    const parsed = JSON.parse(json) as PersistedProjectState;
    if (parsed && parsed.version === 1) {
      return {
        ...parsed,
        scope: parsed.scope ?? 'current_file',
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Embeds the configuration JSON into a hidden `_STKL_CONFIG` worksheet inside a copy of the
 * original source Excel workbook and returns the resulting `.xlsx` Uint8Array.
 */
export function embedConfigIntoExcelBuffer(
  sourceExcelBuffer: ArrayBuffer,
  state: PersistedProjectState
): Uint8Array {
  const wb = XLSX.read(sourceExcelBuffer, { type: 'array' });
  const json = buildConfigJsonString(state);

  const chunks: string[][] = [[CONFIG_MAGIC_HEADER]];
  for (let i = 0; i < json.length; i += CHUNK_SIZE) {
    chunks.push([json.slice(i, i + CHUNK_SIZE)]);
  }
  const configWs = XLSX.utils.aoa_to_sheet(chunks);

  const existingIdx = wb.SheetNames.indexOf(CONFIG_SHEET_NAME);
  if (existingIdx === -1) {
    wb.SheetNames.push(CONFIG_SHEET_NAME);
  }
  wb.Sheets[CONFIG_SHEET_NAME] = configWs;

  // Mark `_STKL_CONFIG` as hidden so it stays out of the way in Excel
  if (!wb.Workbook) wb.Workbook = {};
  if (!wb.Workbook.Sheets) {
    wb.Workbook.Sheets = wb.SheetNames.map((name) => ({ name }));
  }
  while (wb.Workbook.Sheets.length < wb.SheetNames.length) {
    wb.Workbook.Sheets.push({ name: wb.SheetNames[wb.Workbook.Sheets.length] });
  }
  const sheetIdx = wb.SheetNames.indexOf(CONFIG_SHEET_NAME);
  if (sheetIdx >= 0) {
    wb.Workbook.Sheets[sheetIdx] = {
      ...(wb.Workbook.Sheets[sheetIdx] || {}),
      name: CONFIG_SHEET_NAME,
      Hidden: 1,
    };
  }

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export function downloadExcelBytesFallback(bytes: Uint8Array, fileName: string): void {
  const safeName = fileName.toLowerCase().endsWith('.xlsx')
    ? fileName
    : `${fileName.replace(/\.xls$/i, '')}.xlsx`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  a.click();
  URL.revokeObjectURL(url);
}
