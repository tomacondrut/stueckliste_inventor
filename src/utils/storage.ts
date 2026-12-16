import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { STAG_LOGO_DATA_URL } from '../assets/stagLogoData';
import type {
  BeistellteilConfig,
  BomEdits,
  ConfigScope,
  FastenerConfig,
  PersistedExportMeta,
  RevisionState,
  SavedFilter,
} from '../types/bom';
import { cleanBaseExportName, formatRevisionDisplay, getActiveBaselineEntry } from './revisionDiff';

export interface PersistedProjectState {
  version: 1;
  scope: ConfigScope;
  fileName: string;
  /** Stable identifier linking an embedded Excel container to its browser FileSystemFileHandle */
  containerId?: string;
  includeDoc: boolean;
  savedFilters: SavedFilter[];
  beistellConfig: BeistellteilConfig;
  fastenerConfig?: FastenerConfig;
  revisionState?: RevisionState;
  exportMeta?: PersistedExportMeta;
  bomEdits?: BomEdits;
  updatedAt: number;
}

export const CONFIG_SHEET_NAME = '_STKL_CONFIG';
export const COVER_SHEET_NAME = 'Stücklisten-Manager';
export const DEFAULT_APP_URL = 'https://tomacondrut.github.io/stueckliste_inventor/';
const CONFIG_MAGIC_HEADER = 'STKL_CONFIG_JSON_V1';
const CHUNK_SIZE = 25000;

/**
 * Returns the shareable browser URL of the STAG Stücklisten-Manager editor.
 * Uses the active origin/path when hosted on a public web server, and falls back
 * to the GitHub Pages URL when running locally (localhost / file:// / Node).
 */
export function getEditorAppUrl(): string {
  try {
    if (
      typeof window !== 'undefined' &&
      window.location &&
      /^https?:$/i.test(window.location.protocol)
    ) {
      const host = window.location.hostname.toLowerCase();
      const isLocal =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '::1' ||
        host === '[::1]' ||
        host.endsWith('.local');
      if (!isLocal && host) {
        const path = window.location.pathname || '/';
        const normalizedPath = path.endsWith('/') || path.endsWith('.html') ? path : `${path}/`;
        return `${window.location.origin}${normalizedPath}`;
      }
    }
  } catch {
    // Fall back to production URL
  }
  return DEFAULT_APP_URL;
}

const STORAGE_PREFIX = 'inventor_bom_tool_v1::';
const GLOBAL_STORAGE_KEY = 'inventor_bom_tool_v1::__GLOBAL_CONFIG__';
const PREF_SCOPE_KEY = 'inventor_bom_tool_v1::__LAST_SCOPE__';
const GLOBAL_EXPORT_META_KEY = 'inventor_bom_tool_v1::__EXPORT_META__';

export function loadGlobalExportMeta(): { authorName: string; orderNumber: string } {
  try {
    const raw = localStorage.getItem(GLOBAL_EXPORT_META_KEY);
    if (!raw) return { authorName: '', orderNumber: '' };
    const parsed = JSON.parse(raw) as Partial<{ authorName: string; orderNumber: string }>;
    return {
      authorName: typeof parsed.authorName === 'string' ? parsed.authorName : '',
      orderNumber: typeof parsed.orderNumber === 'string' ? parsed.orderNumber : '',
    };
  } catch {
    return { authorName: '', orderNumber: '' };
  }
}

export function saveGlobalExportMeta(meta: { authorName?: string; orderNumber?: string }): void {
  try {
    const current = loadGlobalExportMeta();
    localStorage.setItem(
      GLOBAL_EXPORT_META_KEY,
      JSON.stringify({
        authorName: meta.authorName !== undefined ? meta.authorName : current.authorName,
        orderNumber: meta.orderNumber !== undefined ? meta.orderNumber : current.orderNumber,
      })
    );
  } catch {
    // Ignore storage errors silently
  }
}

export function generateContainerId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    }
  } catch {
    // Fallback below
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export function buildContainerEditorUrl(
  containerId: string,
  fileName: string,
  baseUrl?: string
): string {
  const base = (baseUrl || getEditorAppUrl()).split('?')[0].split('#')[0];
  const params = new URLSearchParams();
  if (containerId) params.set('container', containerId);
  if (fileName) params.set('file', fileName);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export function getStorageKey(fileName: string): string {
  return `${STORAGE_PREFIX}${fileName.trim().toLowerCase()}`;
}

export function getNormalizedProjectStorageKey(fileName: string): string {
  const norm = cleanBaseExportName(fileName).toLowerCase();
  return `${STORAGE_PREFIX}proj::${norm || fileName.trim().toLowerCase()}`;
}

export function loadProjectState(fileName: string): PersistedProjectState | null {
  try {
    const normRaw = localStorage.getItem(getNormalizedProjectStorageKey(fileName));
    if (normRaw) {
      const parsed = JSON.parse(normRaw) as PersistedProjectState;
      if (parsed && parsed.version === 1) {
        return { ...parsed, scope: parsed.scope ?? 'current_file' };
      }
    }
    const exactRaw = localStorage.getItem(getStorageKey(fileName));
    if (exactRaw) {
      const parsed = JSON.parse(exactRaw) as PersistedProjectState;
      if (parsed && parsed.version === 1) {
        return { ...parsed, scope: parsed.scope ?? 'current_file' };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function saveProjectState(state: PersistedProjectState): void {
  const toSave: PersistedProjectState = { ...state, scope: 'current_file' };
  const exactKey = getStorageKey(state.fileName);
  const normKey = getNormalizedProjectStorageKey(state.fileName);

  const tryWrite = (payload: PersistedProjectState) => {
    const serialized = JSON.stringify(payload);
    localStorage.setItem(normKey, serialized);
    // Clean up legacy duplicate key so localStorage never stores two multi-MB copies
    if (exactKey !== normKey) {
      try {
        localStorage.removeItem(exactKey);
      } catch {
        // Ignore cleanup errors
      }
    }
  };

  try {
    tryWrite(toSave);
  } catch {
    // If localStorage quota is tight because of multiple historical revision BOM snapshots,
    // keep only the active comparison baseline + newest snapshot and retry.
    try {
      if (toSave.revisionState && toSave.revisionState.history.length > 2) {
        const baselineId = toSave.revisionState.compareBaselineId;
        const newest = toSave.revisionState.history[toSave.revisionState.history.length - 1];
        const kept = toSave.revisionState.history.filter(
          (h) => h.id === baselineId || h.id === newest.id
        );
        tryWrite({
          ...toSave,
          revisionState: {
            ...toSave.revisionState,
            history: kept,
          },
        });
      }
    } catch {
      // Ignore persistent storage quota errors
    }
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
    revisionState: undefined,
    bomEdits: undefined,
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

const COVER_COLOR = {
  petrol: 'FF00918E',
  petrolDark: 'FF006E6C',
  petrolSoft: 'FFE6F5F4',
  anthrazit: 'FF181716',
  slate: 'FF475569',
  muted: 'FF666B6B',
  white: 'FFFFFFFF',
  border: 'FFD6DCDC',
  zebraLight: 'FFF8FAFA',
  amberSoft: 'FFFFFBEB',
  amberBorder: 'FFF59E0B',
  amberText: 'FF92400E',
};

const COVER_THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COVER_COLOR.border } },
  bottom: { style: 'thin', color: { argb: COVER_COLOR.border } },
  left: { style: 'thin', color: { argb: COVER_COLOR.border } },
  right: { style: 'thin', color: { argb: COVER_COLOR.border } },
};

function formatDateTimeDe(timestamp: number): string {
  try {
    const d = new Date(timestamp || Date.now());
    return (
      d.toLocaleDateString('de-DE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }) +
      ', ' +
      d.toLocaleTimeString('de-DE', {
        hour: '2-digit',
        minute: '2-digit',
      }) +
      ' Uhr'
    );
  } catch {
    return '-';
  }
}

function populateCoverSheet(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  state: PersistedProjectState,
  primaryContentSheetName: string | null,
  deepLinkUrl: string,
  displayBaseUrl: string,
  reusableLogoImageId?: number
): void {
  ws.views = [{ showGridLines: false }];
  ws.columns = [
    { width: 3 },  // A: left margin
    { width: 29 }, // B: labels
    { width: 26 }, // C: content left
    { width: 24 }, // D: content mid
    { width: 25 }, // E: content right / logo
    { width: 3 },  // F: right margin
  ];

  // Row 1: top breathing space
  ws.getRow(1).height = 10;

  // Rows 2-3: STAG Header Banner
  ws.mergeCells('B2:D2');
  ws.mergeCells('B3:D3');
  ws.getRow(2).height = 28;
  ws.getRow(3).height = 20;

  const cTitle = ws.getCell('B2');
  cTitle.value = 'STAG STÜCKLISTEN-MANAGER';
  cTitle.font = { name: 'Calibri', size: 17, bold: true, color: { argb: COVER_COLOR.anthrazit } };
  cTitle.alignment = { vertical: 'middle', horizontal: 'left' };

  const cSub = ws.getCell('B3');
  cSub.value = 'Konfigurations-Container & Direktlink zur Bearbeitungsseite';
  cSub.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: COVER_COLOR.petrolDark } };
  cSub.alignment = { vertical: 'middle', horizontal: 'left' };

  // Embed STAG PNG logo in E2:E3 (800x255 ≈ 3.14:1 aspect ratio).
  // Reuse existing media ID on repeated Auto-Sync saves to prevent orphaned duplicate PNGs.
  try {
    const imgId =
      typeof reusableLogoImageId === 'number' && !Number.isNaN(reusableLogoImageId)
        ? reusableLogoImageId
        : wb.addImage({
            base64: STAG_LOGO_DATA_URL,
            extension: 'png',
          });
    ws.addImage(imgId, {
      tl: {
        nativeCol: 4,
        nativeColOff: 220000,
        nativeRow: 1,
        nativeRowOff: 38100,
      } as unknown as ExcelJS.Anchor,
      br: {
        nativeCol: 4,
        nativeColOff: 1620000,
        nativeRow: 2,
        nativeRowOff: 210000,
      } as unknown as ExcelJS.Anchor,
      editAs: 'oneCell',
    });
  } catch {
    // Ignore if logo embedding fails
  }

  // Row 4: STAG Petrol accent line
  ws.getRow(4).height = 4.5;
  for (let c = 2; c <= 5; c++) {
    ws.getRow(4).getCell(c).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: COVER_COLOR.petrol },
    };
  }

  // Row 5: spacer
  ws.getRow(5).height = 12;

  // Rows 6-10: Call-to-Action Card (Clickable link to web editor)
  const cardBorderColor = { argb: COVER_COLOR.petrol };
  ws.mergeCells('B6:E6');
  ws.mergeCells('B7:E7');
  ws.mergeCells('B8:E8');
  ws.mergeCells('B9:E9');
  ws.mergeCells('B10:E10');

  ws.getRow(6).height = 22;
  ws.getRow(7).height = 34;
  ws.getRow(8).height = 22;
  ws.getRow(9).height = 22;
  ws.getRow(10).height = 8;

  for (let rowIdx = 6; rowIdx <= 10; rowIdx++) {
    for (let c = 2; c <= 5; c++) {
      const cell = ws.getRow(rowIdx).getCell(c);
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: COVER_COLOR.petrolSoft },
      };
      cell.border = {
        top: rowIdx === 6 ? { style: 'medium', color: cardBorderColor } : undefined,
        bottom: rowIdx === 10 ? { style: 'medium', color: cardBorderColor } : undefined,
        left: c === 2 ? { style: 'medium', color: cardBorderColor } : undefined,
        right: c === 5 ? { style: 'medium', color: cardBorderColor } : undefined,
      };
    }
  }

  const cCardLabel = ws.getCell('B6');
  cCardLabel.value = 'BEARBEITUNGSSEITE IM BROWSER ÖFFNEN';
  cCardLabel.font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: COVER_COLOR.petrolDark } };
  cCardLabel.alignment = { vertical: 'bottom', horizontal: 'center' };

  const cBtn = ws.getCell('B7');
  cBtn.value = {
    text: '▶   STAG Stücklisten-Manager jetzt im Browser öffnen',
    hyperlink: deepLinkUrl,
    tooltip: `Bearbeitungsseite öffnen & Datei direkt laden: ${displayBaseUrl}`,
  };
  cBtn.font = {
    name: 'Calibri',
    size: 12.5,
    bold: true,
    underline: true,
    color: { argb: COVER_COLOR.white },
  };
  cBtn.alignment = { vertical: 'middle', horizontal: 'center' };
  for (let c = 2; c <= 5; c++) {
    const cell = ws.getRow(7).getCell(c);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: COVER_COLOR.petrol },
    };
  }

  const cUrl = ws.getCell('B8');
  cUrl.value = {
    text: displayBaseUrl,
    hyperlink: deepLinkUrl,
    tooltip: `Direktlink inkl. Datei-Verknüpfung: ${displayBaseUrl}`,
  };
  cUrl.font = {
    name: 'Calibri',
    size: 10,
    bold: true,
    underline: true,
    color: { argb: COVER_COLOR.petrolDark },
  };
  cUrl.alignment = { vertical: 'middle', horizontal: 'center' };

  const cTip = ws.getCell('B9');
  cTip.value =
    'Tipp: Auf bekannten Geräten (Chrome/Edge) wird diese Excel-Datei beim Klick automatisch bzw. mit 1 Klick geladen.';
  cTip.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: COVER_COLOR.slate } };
  cTip.alignment = { vertical: 'middle', horizontal: 'center' };

  // Row 11: spacer
  ws.getRow(11).height = 12;

  let r = 12;
  const addSectionHeader = (title: string) => {
    ws.mergeCells(`B${r}:E${r}`);
    const row = ws.getRow(r);
    row.height = 22;
    const cell = row.getCell(2);
    cell.value = title;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COVER_COLOR.white } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    for (let c = 2; c <= 5; c++) {
      row.getCell(c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: COVER_COLOR.anthrazit },
      };
    }
    r++;
  };

  // Section 1: 3-Step Guide
  addSectionHeader('KURZANLEITUNG (3 SCHRITTE)');
  const steps: [string, string][] = [
    [
      '1. Bearbeitungsseite öffnen',
      'Klicken Sie oben auf den blauen/türkisen Button oder Link, um den Stücklisten-Manager im Browser zu starten.',
    ],
    [
      '2. Diese Excel-Datei laden',
      'Ziehen Sie diese Excel-Datei per Drag & Drop in das Fenster oder wählen Sie sie über „Datei öffnen“ aus.',
    ],
    [
      '3. Direkt weiterarbeiten',
      'Alle Beistellteile, Einkäufer, Kategorien, Hinweise und Filter werden automatisch aus dieser Datei geladen.',
    ],
  ];

  steps.forEach(([stepTitle, stepDesc], idx) => {
    ws.mergeCells(`C${r}:E${r}`);
    const row = ws.getRow(r);
    row.height = 22;
    const bg = idx % 2 === 0 ? COVER_COLOR.zebraLight : COVER_COLOR.white;
    const c1 = row.getCell(2);
    const c2 = row.getCell(3);
    c1.value = stepTitle;
    c2.value = stepDesc;
    c1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COVER_COLOR.petrolDark } };
    c2.font = { name: 'Calibri', size: 10, color: { argb: COVER_COLOR.anthrazit } };
    c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    c2.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    for (let c = 2; c <= 5; c++) {
      row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
      row.getCell(c).border = COVER_THIN_BORDER;
    }
    r++;
  });

  // Spacer
  ws.getRow(r).height = 12;
  r++;

  // Section 2: Embedded Config Summary
  addSectionHeader('EINGEBETTETE KONFIGURATION (ÜBERSICHT)');

  const prepared = sanitizeStateForScope(state, state.scope);
  const bc = prepared.beistellConfig;
  const suppliedPartsCount = bc.suppliedPartNumbers?.length ?? 0;
  const suppliedPosCount = bc.suppliedPositions?.length ?? 0;
  const notesCount = Object.values(bc.notes || {}).filter((v) => String(v || '').trim() !== '').length;
  const buyers = bc.buyers || [];
  const categories = bc.categories || [];
  const activeFiltersCount = (prepared.savedFilters || []).filter((f) => f.enabled).length;
  const totalFiltersCount = (prepared.savedFilters || []).length;
  const fastenerKwCount = prepared.fastenerConfig?.keywords?.length ?? 0;

  const beistellSummary =
    suppliedPosCount > 0
      ? `${suppliedPartsCount} Artikelnummern, ${suppliedPosCount} Einzelpositionen`
      : `${suppliedPartsCount} Artikelnummern`;

  const buyersSummary =
    buyers.length > 0
      ? `${buyers.length} definiert (${buyers
          .slice(0, 4)
          .map((b) => b.name)
          .join(', ')}${buyers.length > 4 ? ', …' : ''})`
      : 'Keine definiert';

  const categoriesSummary =
    categories.length > 0
      ? `${categories.length} definiert (${categories
          .slice(0, 4)
          .map((c) => c.name)
          .join(', ')}${categories.length > 4 ? ', …' : ''})`
      : 'Keine definiert';

  const revState = state.revisionState;
  const baselineForCover = revState ? getActiveBaselineEntry(revState) : null;
  const revisionCoverSummary =
    revState && revState.released
      ? `${formatRevisionDisplay(revState.currentRevision)}  |  ${revState.history.length} Stand/Stände in Historie${baselineForCover ? `  |  Vergleichsbasis: ${formatRevisionDisplay(baselineForCover.revision)}` : ''}`
      : 'Entwurf (noch nicht freigegeben)';

  const qtyEditCount = Object.keys(state.bomEdits?.quantityOverrides || {}).length;
  const addedPosCount = state.bomEdits?.addedItems?.length ?? 0;
  const removedPosCount = state.bomEdits?.removedItemIds?.length ?? 0;
  const hasBomEditsForCover = qtyEditCount > 0 || addedPosCount > 0 || removedPosCount > 0;
  const bomEditsCoverSummary = hasBomEditsForCover
    ? `${qtyEditCount} Mengenänderung(en)  |  ${addedPosCount} angehängt  |  ${removedPosCount} entfernt`
    : 'Keine (Original-Stückliste unverändert)';

  const metaRows: [string, string][] = [
    ['Quelldatei', state.fileName || '-'],
    ['Revision & Historie', revisionCoverSummary],
    ['Bauteiländerungen', bomEditsCoverSummary],
    ['Zuletzt aktualisiert', formatDateTimeDe(state.updatedAt)],
    [
      'Gültigkeitsbereich',
      state.scope === 'global'
        ? 'Global (projektübergreifend über mehrere Excel-Tabellen)'
        : 'Nur für diese Excel-Datei (inkl. Positions-Ausnahmen)',
    ],
    ['Beistellteile', beistellSummary],
    ['Einkäufer', buyersSummary],
    ['Kategorien', categoriesSummary],
    ['Hinweise', `${notesCount} Artikel/Positionen mit gespeichertem Hinweis`],
    [
      'Filter & Befestigungsmaterial',
      `${activeFiltersCount} von ${totalFiltersCount} Filtern aktiv  |  ${fastenerKwCount} Befestigungs-Suchbegriffe  |  DOC: ${prepared.includeDoc ? 'ein' : 'aus'}`,
    ],
  ];

  for (const [label, val] of metaRows) {
    ws.mergeCells(`C${r}:E${r}`);
    const row = ws.getRow(r);
    row.height = 20;
    const c1 = row.getCell(2);
    const c2 = row.getCell(3);
    c1.value = label;
    c2.value = val;
    c1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COVER_COLOR.muted } };
    c2.font = { name: 'Calibri', size: 10, color: { argb: COVER_COLOR.anthrazit } };
    c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COVER_COLOR.zebraLight } };
    c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    c2.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    for (let c = 3; c <= 5; c++) {
      row.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COVER_COLOR.white } };
    }
    for (let c = 2; c <= 5; c++) {
      row.getCell(c).border = COVER_THIN_BORDER;
    }
    r++;
  }

  // Row with direct internal jump link to the untouched BOM content sheet
  if (primaryContentSheetName) {
    ws.mergeCells(`C${r}:E${r}`);
    const row = ws.getRow(r);
    row.height = 22;
    const c1 = row.getCell(2);
    const c2 = row.getCell(3);
    c1.value = 'Original-Stückliste';
    const escapedSheet = primaryContentSheetName.replace(/'/g, "''").replace(/"/g, '""');
    const jumpLabel = `▶  Zum unveränderten Tabellenblatt „${primaryContentSheetName}“ wechseln`;
    const escapedLabel = jumpLabel.replace(/"/g, '""');
    c2.value = {
      formula: `HYPERLINK("#'${escapedSheet}'!A1","${escapedLabel}")`,
      result: jumpLabel,
    };
    c1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COVER_COLOR.muted } };
    c2.font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      underline: true,
      color: { argb: COVER_COLOR.petrolDark },
    };
    c1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COVER_COLOR.zebraLight } };
    c1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    c2.alignment = { vertical: 'middle', horizontal: 'left' };
    for (let c = 3; c <= 5; c++) {
      row.getCell(c).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: COVER_COLOR.petrolSoft },
      };
    }
    for (let c = 2; c <= 5; c++) {
      row.getCell(c).border = COVER_THIN_BORDER;
    }
    r++;
  }

  // Spacer
  ws.getRow(r).height = 12;
  r++;

  // Footer Notice Box (Amber)
  ws.mergeCells(`B${r}:E${r}`);
  const noticeRow = ws.getRow(r);
  noticeRow.height = 34;
  const cNotice = noticeRow.getCell(2);
  const contentRef = primaryContentSheetName
    ? `Das Tabellenblatt „${primaryContentSheetName}“ enthält Ihre unveränderte Original-Stückliste. `
    : 'Das ursprüngliche Stücklisten-Tabellenblatt bleibt vollständig unverändert. ';
  cNotice.value =
    `Hinweis: ${contentRef}Bitte löschen oder verändern Sie das ausgeblendete Blatt „${CONFIG_SHEET_NAME}“ nicht, ` +
    `damit alle gespeicherten Einstellungen beim nächsten Öffnen im Stücklisten-Manager automatisch geladen werden.`;
  cNotice.font = { name: 'Calibri', size: 9.5, color: { argb: COVER_COLOR.amberText } };
  cNotice.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
  for (let c = 2; c <= 5; c++) {
    const cell = noticeRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COVER_COLOR.amberSoft } };
    cell.border = {
      top: { style: 'thin', color: { argb: COVER_COLOR.amberBorder } },
      bottom: { style: 'thin', color: { argb: COVER_COLOR.amberBorder } },
      left: c === 2 ? { style: 'medium', color: { argb: COVER_COLOR.amberBorder } } : undefined,
      right: c === 5 ? { style: 'thin', color: { argb: COVER_COLOR.amberBorder } } : undefined,
    };
  }
}

/**
 * Loads an existing Excel workbook buffer into ExcelJS.
 * Falls back to converting legacy `.xls` / other SheetJS-readable workbooks to `.xlsx` first.
 */
async function loadWorkbookForEmbedding(sourceExcelBuffer: ArrayBuffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(sourceExcelBuffer);
    if (wb.worksheets.length > 0) {
      return wb;
    }
  } catch {
    // Fallback for legacy .xls or non-standard OOXML buffers
  }

  const xwb = XLSX.read(sourceExcelBuffer, { type: 'array' });
  const converted = XLSX.write(xwb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const fallbackWb = new ExcelJS.Workbook();
  await fallbackWb.xlsx.load(converted);
  return fallbackWb;
}

/**
 * Embeds the configuration JSON into a hidden `_STKL_CONFIG` worksheet AND places a nicely
 * formatted `Stücklisten-Manager` start sheet (with a clickable link to the web editor) as
 * the first tab, while leaving the original BOM content worksheet(s) completely untouched.
 */
export async function embedConfigIntoExcelBuffer(
  sourceExcelBuffer: ArrayBuffer,
  state: PersistedProjectState,
  editorUrl?: string
): Promise<Uint8Array> {
  const wb = await loadWorkbookForEmbedding(sourceExcelBuffer);
  const resolvedBaseUrl = (editorUrl || getEditorAppUrl()).split('?')[0].split('#')[0];
  const containerId = state.containerId || generateContainerId();
  const stateWithContainer: PersistedProjectState = {
    ...state,
    containerId,
  };
  const deepLinkUrl = buildContainerEditorUrl(containerId, state.fileName, resolvedBaseUrl);

  // Remove previously generated cover / config sheets so repeated saves stay idempotent
  // while all original BOM content sheets remain completely untouched.
  let reusableLogoImageId: number | undefined;
  const existingCover = wb.getWorksheet(COVER_SHEET_NAME);
  if (existingCover) {
    const prevImages = existingCover.getImages();
    if (prevImages.length > 0) {
      const parsedId = Number(prevImages[0].imageId);
      if (!Number.isNaN(parsedId)) {
        reusableLogoImageId = parsedId;
      }
    }
    wb.removeWorksheet(existingCover.id);
  }
  const existingConfig = wb.getWorksheet(CONFIG_SHEET_NAME);
  if (existingConfig) {
    wb.removeWorksheet(existingConfig.id);
  }

  // Keep reference to the untouched original content sheet(s) in their exact existing order.
  // IMPORTANT: Fix ExcelJS's `<sheetFormatPr customHeight="1"/>` bug on loaded sheets that lacked
  // an explicit `defaultRowHeight` (e.g. SheetJS-saved files), because ECMA-376 requires `defaultRowHeight`
  // whenever `<sheetFormatPr>` is emitted; omitting it causes Excel to report an XML error on sheet1.xml!
  const originalSheets = [...wb.worksheets];
  for (const sheet of originalSheets) {
    if (
      !sheet.properties.defaultRowHeight ||
      Number.isNaN(sheet.properties.defaultRowHeight) ||
      sheet.properties.defaultRowHeight <= 0
    ) {
      sheet.properties.defaultRowHeight = 15;
    }
    if (
      sheet.properties.dyDescent === undefined ||
      Number.isNaN(sheet.properties.dyDescent) ||
      sheet.properties.dyDescent <= 0 ||
      sheet.properties.dyDescent > 10
    ) {
      sheet.properties.dyDescent = 0.25;
    }
  }
  const primaryContentSheetName = originalSheets[0]?.name ?? null;

  // 1. Add formatted start / cover sheet with clickable link to the web editor
  const coverWs = wb.addWorksheet(COVER_SHEET_NAME, {
    properties: {
      tabColor: { argb: COVER_COLOR.petrol },
      defaultRowHeight: 15,
      dyDescent: 0.25,
    },
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalDpi: 300,
      verticalDpi: 300,
    },
  });
  populateCoverSheet(
    wb,
    coverWs,
    stateWithContainer,
    primaryContentSheetName,
    deepLinkUrl,
    resolvedBaseUrl,
    reusableLogoImageId
  );

  // 2. Add hidden `_STKL_CONFIG` sheet containing the serialized configuration JSON
  const configWs = wb.addWorksheet(CONFIG_SHEET_NAME, {
    state: 'hidden',
    properties: {
      defaultRowHeight: 15,
      dyDescent: 0.25,
    },
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      horizontalDpi: 300,
      verticalDpi: 300,
    },
  });
  // Always preserve per-file revision history & BOM edits when embedding inside a source Excel file,
  // even if the user's current config scope is 'global'.
  const sanitizedForEmbed = sanitizeStateForScope(stateWithContainer, stateWithContainer.scope);
  const embeddedPayload: PersistedProjectState = {
    ...sanitizedForEmbed,
    fileName: stateWithContainer.fileName,
    revisionState: stateWithContainer.revisionState,
    bomEdits: stateWithContainer.bomEdits,
    exportMeta: stateWithContainer.exportMeta,
  };
  const json = JSON.stringify(embeddedPayload);
  configWs.getCell(1, 1).value = CONFIG_MAGIC_HEADER;
  let chunkRow = 2;
  for (let i = 0; i < json.length; i += CHUNK_SIZE) {
    configWs.getCell(chunkRow, 1).value = json.slice(i, i + CHUNK_SIZE);
    chunkRow++;
  }

  // 3. Place cover sheet first (index 0), untouched original sheet(s) next, hidden config last
  const orderedSheets = [coverWs, ...originalSheets, configWs];
  orderedSheets.forEach((sheet, idx) => {
    (sheet as unknown as { orderNo: number }).orderNo = idx;
  });

  // Open the workbook directly on the formatted start sheet
  wb.views = [
    {
      x: 0,
      y: 0,
      width: 16000,
      height: 10000,
      firstSheet: 0,
      activeTab: 0,
      visibility: 'visible',
    },
  ];

  const rawOut = await wb.xlsx.writeBuffer();
  if (rawOut instanceof ArrayBuffer) {
    return new Uint8Array(rawOut);
  }
  const view = rawOut as unknown as Uint8Array;
  return new Uint8Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength));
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
