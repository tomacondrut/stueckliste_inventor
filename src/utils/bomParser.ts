import * as XLSX from 'xlsx';
import type {
  AggregatedBeistellteil,
  AggregatedFastener,
  AssemblyBeistellEntry,
  AssemblyBeistellGroup,
  BeistellteilConfig,
  BomItem,
  Buyer,
  Category,
  FastenerConfig,
  LieferabstimmungItem,
  LieferabstimmungSupplierGroup,
  ParsedBom,
  PhantomContainedPart,
  SavedFilter,
  SortMode,
} from '../types/bom';
import {
  CONFIG_SHEET_NAME,
  COVER_SHEET_NAME,
  extractEmbeddedConfigFromWorkbook,
  type PersistedProjectState,
} from './storage';

export const BUYER_COLOR_PALETTE: string[] = [
  '#00918e', // STAG Petrol
  '#181716', // STAG Anthrazit
  '#d97706', // Amber
  '#2563eb', // Blue
  '#7c3aed', // Purple
  '#16a34a', // Green
  '#e11d48', // Rose
  '#51504f', // Warm Gray
];

export const DEFAULT_BUYERS: Buyer[] = [
  {
    id: 'buyer_eigenfertigung',
    name: 'STAG (Eigenfertigung)',
    color: '#00918e',
    description: 'Baugruppen / Bauteile aus eigener Fertigung',
  },
  {
    id: 'buyer_zukauf_wir',
    name: 'STAG (Zukauf / Bestellung)',
    color: '#d97706',
    description: 'Einzelteile von uns bestellt (z.B. Sensoren, Schalter, Tragrollen)',
  },
  {
    id: 'buyer_zwischenlieferant',
    name: 'Zwischenlieferant',
    color: '#262626',
    description: 'Beschaffung durch zwischengeschalteten Lieferanten (z.B. Schrauben / Normteile)',
  },
];

export const UNASSIGNED_BUYER_ID = '__unassigned__';

export const DEFAULT_CATEGORIES: Category[] = [
  {
    id: 'cat_befestigung',
    name: 'Befestigungsmaterial',
    color: '#0d9488',
    description: 'Schrauben, Scheiben, Muttern, Bohrschrauben, Gewindestangen etc.',
  },
  {
    id: 'cat_emsr',
    name: 'EMSR-Technik',
    color: '#2563eb',
    description: 'Sensoren, Schalter, Motoren, Drehzahlwächter, Elektrotechnik',
  },
  {
    id: 'cat_bandzubehoer',
    name: 'Bandzubehör',
    color: '#d97706',
    description: 'Tragrollen, Folien, Abstreifer, Dichtungen, Luftanschlüsse etc.',
  },
  {
    id: 'cat_mechanik',
    name: 'Stahlbau / Mechanik',
    color: '#475569',
    description: 'Lager, Führungen, Bleche, Schweiß- und Mechanikteile',
  },
];

export const UNASSIGNED_CATEGORY_ID = '__no_category__';

export function createEmptyBeistellConfig(): BeistellteilConfig {
  return {
    suppliedPartNumbers: [],
    suppliedPositions: [],
    excludedPositions: [],
    notes: {},
    buyers: DEFAULT_BUYERS.map((b) => ({ ...b })),
    buyerAssignments: {},
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    categoryAssignments: {},
    phantomPartNumbers: [],
    allowDoubleCounting: false,
  };
}

export function normalizeBeistellConfig(
  raw?: Partial<BeistellteilConfig> | null
): BeistellteilConfig {
  if (!raw) return createEmptyBeistellConfig();
  return {
    suppliedPartNumbers: Array.isArray(raw.suppliedPartNumbers) ? raw.suppliedPartNumbers : [],
    suppliedPositions: Array.isArray(raw.suppliedPositions) ? raw.suppliedPositions : [],
    excludedPositions: Array.isArray(raw.excludedPositions) ? raw.excludedPositions : [],
    notes: raw.notes && typeof raw.notes === 'object' ? raw.notes : {},
    buyers:
      Array.isArray(raw.buyers) && raw.buyers.length > 0
        ? raw.buyers
        : DEFAULT_BUYERS.map((b) => ({ ...b })),
    buyerAssignments:
      raw.buyerAssignments && typeof raw.buyerAssignments === 'object'
        ? raw.buyerAssignments
        : {},
    categories:
      Array.isArray(raw.categories) && raw.categories.length > 0
        ? raw.categories
        : DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    categoryAssignments:
      raw.categoryAssignments && typeof raw.categoryAssignments === 'object'
        ? raw.categoryAssignments
        : {},
    phantomPartNumbers: Array.isArray(raw.phantomPartNumbers) ? raw.phantomPartNumbers : [],
    allowDoubleCounting: Boolean(raw.allowDoubleCounting),
  };
}

export function isItemPhantomAssembly(item: BomItem, config: BeistellteilConfig): boolean {
  return Boolean(item.bauteilnummer && config.phantomPartNumbers.includes(item.bauteilnummer));
}

export function getItemBuyerId(item: BomItem, config: BeistellteilConfig): string | null {
  const raw =
    config.buyerAssignments[item.id] ??
    (item.bauteilnummer ? config.buyerAssignments[item.bauteilnummer] : undefined) ??
    null;
  if (!raw) return null;
  // Ensure referenced buyer still exists
  if (!config.buyers.some((b) => b.id === raw)) return null;
  return raw;
}

export function getBuyerById(config: BeistellteilConfig, buyerId: string | null): Buyer | null {
  if (!buyerId) return null;
  return config.buyers.find((b) => b.id === buyerId) ?? null;
}

export function matchesBuyerFilter(
  buyerId: string | null,
  selectedBuyerIds?: string[] | null
): boolean {
  if (!selectedBuyerIds) return true;
  if (buyerId === null) return selectedBuyerIds.includes(UNASSIGNED_BUYER_ID);
  return selectedBuyerIds.includes(buyerId);
}

export function getItemCategoryId(item: BomItem, config: BeistellteilConfig): string | null {
  const raw =
    config.categoryAssignments[item.id] ??
    (item.bauteilnummer ? config.categoryAssignments[item.bauteilnummer] : undefined) ??
    null;
  if (!raw) return null;
  if (!config.categories.some((c) => c.id === raw)) return null;
  return raw;
}

export function getCategoryById(
  config: BeistellteilConfig,
  categoryId: string | null
): Category | null {
  if (!categoryId) return null;
  return config.categories.find((c) => c.id === categoryId) ?? null;
}

export function matchesCategoryFilter(
  categoryId: string | null,
  selectedCategoryIds?: string[] | null
): boolean {
  if (!selectedCategoryIds) return true;
  if (categoryId === null) return selectedCategoryIds.includes(UNASSIGNED_CATEGORY_ID);
  return selectedCategoryIds.includes(categoryId);
}

/**
 * Natural numeric path parser for Inventor "Objekt" column like "1.12.3.1"
 */
export function parsePathSegments(objekt: string): number[] {
  return objekt
    .trim()
    .split('.')
    .map((seg) => {
      const parsed = parseInt(seg.trim(), 10);
      return Number.isNaN(parsed) ? 0 : parsed;
    });
}

export function comparePathSegments(a: number[], b: number[]): number {
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const va = a[i] ?? -1;
    const vb = b[i] ?? -1;
    if (va !== vb) return va - vb;
  }
  return 0;
}

export function isDocNumber(bauteilnummer: string): boolean {
  const trimmed = bauteilnummer.trim();
  if (!trimmed) return false;
  return /^DOC/i.test(trimmed);
}

/**
 * Generates a stable grouping key for a part (used by Filter Popup and Beistellteile aggregation)
 */
export function getPartGroupKey(item: BomItem): string {
  const bn = item.bauteilnummer.trim();
  if (bn) return `BN:${bn}`;
  return `NO_BN:${item.bezeichnung1.trim()}|${item.bezeichnung2.trim()}`;
}

function normalizeHeader(h: unknown): string {
  return String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function parseNumber(val: unknown): { num: number; raw: string } {
  if (typeof val === 'number' && !Number.isNaN(val)) {
    return { num: Math.max(0, val), raw: String(val) };
  }
  const raw = String(val ?? '').trim();
  if (!raw) return { num: 1, raw: '1' };
  let normalized = raw;
  if (normalized.includes('.') && normalized.includes(',')) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      // German format: 1.200,5 -> 1200.5
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      // English format: 1,200.5 -> 1200.5
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.');
  }
  const cleaned = normalized.match(/-?\d+(\.\d+)?/);
  if (cleaned) {
    const num = parseFloat(cleaned[0]);
    return { num: Number.isNaN(num) ? 1 : Math.max(0, num), raw };
  }
  return { num: 1, raw };
}

/**
 * Parses an ArrayBuffer of an Inventor Excel/CSV export into a full hierarchical ParsedBom
 * and also extracts any embedded `_STKL_CONFIG` configuration sheet if present.
 */
export function parseBomWithEmbeddedConfig(
  buffer: ArrayBuffer,
  fileName: string
): { bom: ParsedBom; embeddedConfig: PersistedProjectState | null } {
  const workbook = XLSX.read(buffer, { type: 'array' });
  const embeddedConfig = extractEmbeddedConfigFromWorkbook(workbook);

  // Skip internal config sheet and formatted start/cover sheet; prefer the first
  // remaining worksheet that actually contains a recognizable BOM header row.
  const candidateSheets = workbook.SheetNames.filter(
    (n) => n !== CONFIG_SHEET_NAME && n !== COVER_SHEET_NAME
  );
  let sheetName: string | undefined;
  for (const name of candidateSheets) {
    const ws = workbook.Sheets[name];
    if (!ws) continue;
    const preview: unknown[][] = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: '',
      raw: true,
      range: 0,
    });
    const hasBomHeader = preview.slice(0, 10).some((row) =>
      Array.isArray(row) &&
      row.some((cell) => {
        const norm = normalizeHeader(cell);
        return (
          norm === 'objekt' ||
          norm === 'item' ||
          norm === 'bauteilnummer' ||
          norm === 'artikelnummer'
        );
      })
    );
    if (hasBomHeader) {
      sheetName = name;
      break;
    }
  }
  if (!sheetName) {
    sheetName = candidateSheets[0];
  }
  if (!sheetName) {
    throw new Error('Die Excel-Datei enthält kein Arbeitsblatt mit Stücklistendaten.');
  }
  const sheet = workbook.Sheets[sheetName];
  const rawRows: unknown[][] = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: '',
    raw: true,
  });

  if (rawRows.length < 2) {
    throw new Error('Die Stückliste enthält zu wenige Zeilen.');
  }

  // Locate header row (usually row 0, or first row containing "Objekt" / "Item")
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(10, rawRows.length); i++) {
    const row = rawRows[i];
    if (
      row.some((cell) => {
        const n = normalizeHeader(cell);
        return n === 'objekt' || n === 'item' || n === 'pos' || n === 'position';
      })
    ) {
      headerRowIdx = i;
      break;
    }
  }

  const headerRow = rawRows[headerRowIdx].map((c) => String(c ?? '').trim());
  const normHeaders = headerRow.map(normalizeHeader);

  const findCol = (candidates: string[], fallback: number): number => {
    for (const cand of candidates) {
      const idx = normHeaders.findIndex((h) => h === cand || h.includes(cand));
      if (idx !== -1) return idx;
    }
    return fallback;
  };

  const colObjekt = findCol(['objekt', 'item', 'pos', 'position', 'ebene'], 0);
  const colBauteil = findCol(
    ['bauteilnummer', 'artikelnummer', 'partnumber', 'teilenummer', 'artikelnr', 'bauteilnr'],
    1
  );
  const colAnzahl = findCol(['anzahl', 'menge', 'qty', 'quantity', 'stk', 'stueckzahl'], 2);
  const colBez1 = findCol(
    ['rotbezeichnung1', 'bezeichnung1', 'bezeichnung', 'benennung', 'titel', 'title', 'name'],
    4
  );
  const colBez2 = findCol(
    ['rotbezeichnung2', 'bezeichnung2', 'abmessung', 'dimension', 'norm', 'groesse'],
    5
  );
  const colBeschr = findCol(
    ['rotbeschreibung', 'beschreibung', 'description', 'werkstoff', 'material', 'bemerkung'],
    6
  );

  const knownCols = new Set([colObjekt, colBauteil, colAnzahl, colBez1, colBez2, colBeschr]);
  const extraColIndices: { idx: number; name: string }[] = [];
  headerRow.forEach((h, idx) => {
    if (!knownCols.has(idx) && h.trim() !== '') {
      extraColIndices.push({ idx, name: h.trim() });
    }
  });

  const items: BomItem[] = [];
  const byId: Record<string, BomItem> = {};
  const idCounter: Record<string, number> = {};

  for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row) continue;
    const objektRaw = String(row[colObjekt] ?? '').trim();
    if (!objektRaw) continue;

    // Ensure unique ID even if malformed duplicate Objekt occurs
    let id = objektRaw;
    if (idCounter[id] !== undefined) {
      idCounter[id] += 1;
      id = `${objektRaw}#${idCounter[id]}`;
    } else {
      idCounter[id] = 0;
    }

    const segments = parsePathSegments(objektRaw);
    const depth = segments.length;
    const parentObj = depth > 1 ? objektRaw.split('.').slice(0, -1).join('.') : null;
    const topLevelId = objektRaw.split('.')[0];

    const bauteilnummer = String(row[colBauteil] ?? '').trim();
    const { num: anzahl, raw: anzahlRaw } = parseNumber(row[colAnzahl]);
    const bezeichnung1 = String(row[colBez1] ?? '').trim();
    const bezeichnung2 = String(row[colBez2] ?? '').trim();
    const beschreibung = String(row[colBeschr] ?? '').trim();

    const extraColumns: Record<string, string> = {};
    for (const ec of extraColIndices) {
      const val = String(row[ec.idx] ?? '').trim();
      if (val) extraColumns[ec.name] = val;
    }

    const doc = isDocNumber(bauteilnummer);
    const hasArt = bauteilnummer.length > 0 && !doc;

    const searchText = [
      objektRaw,
      bauteilnummer,
      bezeichnung1,
      bezeichnung2,
      beschreibung,
      ...Object.values(extraColumns),
    ]
      .join(' ')
      .toLowerCase();

    const item: BomItem = {
      id,
      objekt: objektRaw,
      pathSegments: segments,
      depth,
      parentId: parentObj,
      topLevelId,
      bauteilnummer,
      anzahl,
      anzahlRaw,
      totalAnzahl: anzahl,
      bezeichnung1,
      bezeichnung2,
      beschreibung,
      extraColumns,
      isDoc: doc,
      hasArtikelnummer: hasArt,
      childrenIds: [],
      ancestorPathIds: [],
      ancestorPathLabels: [],
      searchText,
      rowIndex: r,
    };

    items.push(item);
    byId[item.id] = item;
  }

  // Link parent-child relationships
  const rootIds: string[] = [];
  for (const item of items) {
    if (item.parentId && byId[item.parentId]) {
      byId[item.parentId].childrenIds.push(item.id);
    } else {
      item.parentId = null;
      rootIds.push(item.id);
    }
  }

  // Compute cumulative totalAnzahl and ancestor breadcrumbs via DFS from roots
  const computeDerived = (
    nodeId: string,
    parentTotalQty: number,
    ancestorIds: string[],
    ancestorLabels: string[]
  ) => {
    const node = byId[nodeId];
    if (!node) return;
    node.totalAnzahl = roundQty(parentTotalQty * node.anzahl);
    node.ancestorPathIds = ancestorIds;
    node.ancestorPathLabels = ancestorLabels;

    const label = formatShortItemLabel(node);
    const nextIds = [...ancestorIds, node.id];
    const nextLabels = [...ancestorLabels, label];

    for (const childId of node.childrenIds) {
      computeDerived(childId, node.totalAnzahl, nextIds, nextLabels);
    }
  };

  for (const rootId of rootIds) {
    computeDerived(rootId, 1, [], []);
  }

  // Stats
  let maxDepth = 1;
  let docRows = 0;
  let artikelRows = 0;
  let emptyPartNumberRows = 0;
  const uniqueParts = new Set<string>();

  for (const item of items) {
    if (item.depth > maxDepth) maxDepth = item.depth;
    if (item.isDoc) docRows++;
    else if (item.hasArtikelnummer) artikelRows++;
    else emptyPartNumberRows++;
    if (item.bauteilnummer) uniqueParts.add(item.bauteilnummer);
  }

  const bom: ParsedBom = {
    fileName,
    sheetName,
    items,
    byId,
    rootIds,
    maxDepth,
    extraHeaders: extraColIndices.map((e) => e.name),
    stats: {
      totalRows: items.length,
      docRows,
      artikelRows,
      emptyPartNumberRows,
      uniquePartNumbers: uniqueParts.size,
      topLevelCount: rootIds.length,
    },
  };

  return { bom, embeddedConfig };
}

export function parseBomArrayBuffer(buffer: ArrayBuffer, fileName: string): ParsedBom {
  return parseBomWithEmbeddedConfig(buffer, fileName).bom;
}

export function roundQty(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function formatQty(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return n.toLocaleString('de-DE', { maximumFractionDigits: 3 });
}

export function formatShortItemLabel(item: BomItem): string {
  const parts: string[] = [item.objekt];
  if (item.bezeichnung1) parts.push(item.bezeichnung1);
  if (item.bauteilnummer) parts.push(`(${item.bauteilnummer})`);
  return parts.join(' ');
}

/**
 * Determines if an item is directly marked as a Beistellteil (ignoring ancestor coverage).
 */
export function isItemBeistellteil(item: BomItem, config: BeistellteilConfig): boolean {
  if (config.excludedPositions.includes(item.id)) return false;
  if (config.suppliedPositions.includes(item.id)) return true;
  if (item.bauteilnummer && config.suppliedPartNumbers.includes(item.bauteilnummer)) return true;
  return false;
}

/**
 * Returns the outermost ancestor assembly that is itself marked as a Beistellteil.
 * When `respectPhantoms` is true, ancestors marked as Phantom assemblies are transparent
 * (skipped) so their contained parts & weldments are NOT sealed/covered.
 */
export function getBeistellteilAncestor(
  item: BomItem,
  bom: ParsedBom,
  config: BeistellteilConfig,
  includeDoc: boolean,
  respectPhantoms = false
): BomItem | null {
  for (const ancId of item.ancestorPathIds) {
    const anc = bom.byId[ancId];
    if (!anc) continue;
    if (anc.removalStatus === 'strikethrough' || anc.totalAnzahl <= 0) continue;
    if (!includeDoc && anc.isDoc) continue;
    if (isItemBeistellteil(anc, config)) {
      if (respectPhantoms && isItemPhantomAssembly(anc, config)) {
        continue;
      }
      return anc;
    }
  }
  return null;
}

/**
 * Returns the nearest Phantom Beistellteil ancestor (walking from parent upward),
 * used in Lieferabstimmung so children inside a Phantom Beistell-BG inherit its
 * Beistellteil status and buyer/category if not explicitly set on the child itself.
 */
export function getNearestPhantomBeistellAncestor(
  item: BomItem,
  bom: ParsedBom,
  config: BeistellteilConfig,
  includeDoc: boolean
): BomItem | null {
  for (let i = item.ancestorPathIds.length - 1; i >= 0; i--) {
    const anc = bom.byId[item.ancestorPathIds[i]];
    if (!anc) continue;
    if (anc.removalStatus === 'strikethrough' || anc.totalAnzahl <= 0) continue;
    if (!includeDoc && anc.isDoc) continue;
    if (isItemBeistellteil(anc, config) && isItemPhantomAssembly(anc, config)) {
      return anc;
    }
  }
  return null;
}

/**
 * Determines if an item is an EFFECTIVE (counted) Beistellteil:
 * marked as Beistellteil AND NOT already contained inside a supplied non-phantom parent Beistellteil assembly
 * (unless `config.allowDoubleCounting` is explicitly enabled).
 */
export function isEffectiveBeistellteil(
  item: BomItem,
  bom: ParsedBom,
  config: BeistellteilConfig,
  includeDoc: boolean
): boolean {
  if (item.removalStatus === 'strikethrough') return false;
  if (!includeDoc && item.isDoc) return false;
  if (item.totalAnzahl <= 0) return false;
  if (!isItemBeistellteil(item, config)) return false;
  if (config.allowDoubleCounting) return true;
  return getBeistellteilAncestor(item, bom, config, includeDoc, true) === null;
}

/**
 * Collects the direct contained parts & sub-assemblies of one or more Phantom assembly occurrences
 * (recursing only through nested Phantom sub-assemblies, stopping at regular sub-assemblies/weldments and leaf parts).
 */
export function getPhantomContainedParts(
  assemblyItems: BomItem[],
  bom: ParsedBom,
  config: BeistellteilConfig,
  includeDoc: boolean
): PhantomContainedPart[] {
  const totalAsmQty = roundQty(assemblyItems.reduce((s, a) => s + a.totalAnzahl, 0));
  const map = new Map<
    string,
    { part: PhantomContainedPart; firstSegments: number[] }
  >();

  const collectChildren = (parent: BomItem) => {
    for (const cid of parent.childrenIds) {
      const child = bom.byId[cid];
      if (!child) continue;
      if (child.removalStatus === 'strikethrough') continue;
      if (!includeDoc && child.isDoc) continue;
      if (child.totalAnzahl <= 0) continue;

      const childHasVisChildren = child.childrenIds.some((gcId) => {
        const gc = bom.byId[gcId];
        return gc && gc.removalStatus !== 'strikethrough' && (includeDoc || !gc.isDoc) && gc.totalAnzahl > 0;
      });
      if (childHasVisChildren && isItemPhantomAssembly(child, config)) {
        collectChildren(child);
        continue;
      }

      const key = getPartGroupKey(child);
      const existing = map.get(key);
      if (existing) {
        existing.part.totalAnzahl = roundQty(existing.part.totalAnzahl + child.totalAnzahl);
        if (childHasVisChildren) existing.part.isAssembly = true;
      } else {
        map.set(key, {
          part: {
            bauteilnummer: child.bauteilnummer,
            bezeichnung1: child.bezeichnung1,
            bezeichnung2: child.bezeichnung2,
            anzahlPerAssembly: child.anzahl,
            totalAnzahl: child.totalAnzahl,
            isAssembly: childHasVisChildren,
          },
          firstSegments: child.pathSegments,
        });
      }
    }
  };

  for (const asm of assemblyItems) {
    collectChildren(asm);
  }

  const list = Array.from(map.values()).sort((a, b) =>
    comparePathSegments(a.firstSegments, b.firstSegments)
  );
  return list.map(({ part }) => ({
    ...part,
    anzahlPerAssembly:
      totalAsmQty > 0 ? roundQty(part.totalAnzahl / totalAsmQty) : part.anzahlPerAssembly,
  }));
}

export function formatPhantomContainedPartsText(
  parts: PhantomContainedPart[],
  asciiOnly = false
): string {
  if (!parts || parts.length === 0) return '';
  const mul = asciiOnly ? 'x' : '×';
  const itemsStr = parts
    .map((p) => {
      const idLabel = p.bauteilnummer ? `${p.bauteilnummer} ` : '';
      const nameLabel = p.bezeichnung1 || p.bezeichnung2 || '-';
      return `${formatQty(p.totalAnzahl)}${mul} ${idLabel}${nameLabel}`.trim();
    })
    .join(', ');
  return `Enthaltene Bauteile (Phantom): ${itemsStr}`;
}

export function getBeistellteilNote(item: BomItem, config: BeistellteilConfig): string {
  return config.notes[item.id] || (item.bauteilnummer ? config.notes[item.bauteilnummer] : '') || '';
}

/**
 * Evaluates which items pass the DOC setting and active SavedFilters.
 * Returns:
 * - directMatchIds: items that directly pass all filters
 * - visibleIds: directMatchIds plus ancestor IDs needed to keep the tree connected when include_only filters are active
 */
export function evaluateFilterVisibility(
  bom: ParsedBom,
  includeDoc: boolean,
  savedFilters: SavedFilter[],
  quickSearch: string,
  onlyBeistellteile: boolean,
  beistellConfig: BeistellteilConfig,
  bomBuyerFilter: string | null = null
): {
  visibleIds: Set<string>;
  contextOnlyIds: Set<string>;
  directMatchCount: number;
  effectiveMaxDepth: number;
} {
  const activeFilters = savedFilters.filter((f) => f.enabled);
  const excludeFilters = activeFilters.filter((f) => f.mode === 'exclude_unchecked');
  const includeFilters = activeFilters.filter((f) => f.mode === 'include_only_checked');

  // Precompute excluded & included sets per filter
  const excludedByPart = new Set<string>();
  const excludedByPos = new Set<string>();
  for (const f of excludeFilters) {
    const checked = new Set(f.checkedKeys);
    for (const k of f.matchedKeys) {
      if (!checked.has(k)) {
        if (f.groupMode === 'by_part') excludedByPart.add(k);
        else excludedByPos.add(k);
      }
    }
  }

  const trimmedQuick = quickSearch.trim().toLowerCase();
  const quickTokens = trimmedQuick ? trimmedQuick.split(/\s+/).filter(Boolean) : [];

  const passesBaseRules = (item: BomItem): boolean => {
    if (!includeDoc && item.isDoc) return false;

    // Exclude filters
    const partKey = getPartGroupKey(item);
    if (excludedByPart.has(partKey) || excludedByPos.has(item.id)) {
      return false;
    }

    // Include-only filters: if any include_only filter is active, item must be checked in ALL active include_only filters
    for (const f of includeFilters) {
      const checked = new Set(f.checkedKeys);
      const key = f.groupMode === 'by_part' ? partKey : item.id;
      if (!checked.has(key)) return false;
    }

    if (onlyBeistellteile && !isEffectiveBeistellteil(item, bom, beistellConfig, includeDoc)) {
      return false;
    }

    if (bomBuyerFilter !== null) {
      if (!isEffectiveBeistellteil(item, bom, beistellConfig, includeDoc)) return false;
      const bId = getItemBuyerId(item, beistellConfig);
      if (!matchesBuyerFilter(bId, [bomBuyerFilter])) return false;
    }

    if (quickTokens.length > 0) {
      for (const tok of quickTokens) {
        if (!item.searchText.includes(tok)) return false;
      }
    }

    return true;
  };

  // First determine items hidden because an ancestor was explicitly excluded (or DOC hidden)
  const hardHidden = new Set<string>();
  const checkHardHidden = (itemId: string, parentHidden: boolean) => {
    const item = bom.byId[itemId];
    if (!item) return;
    const partKey = getPartGroupKey(item);
    const selfHardHidden =
      parentHidden ||
      (!includeDoc && item.isDoc) ||
      excludedByPart.has(partKey) ||
      excludedByPos.has(item.id);
    if (selfHardHidden) {
      hardHidden.add(itemId);
    }
    for (const cid of item.childrenIds) {
      checkHardHidden(cid, selfHardHidden);
    }
  };
  for (const rid of bom.rootIds) {
    checkHardHidden(rid, false);
  }

  const directMatches = new Set<string>();
  const hasNarrowingFilter =
    includeFilters.length > 0 ||
    quickTokens.length > 0 ||
    onlyBeistellteile ||
    bomBuyerFilter !== null;

  for (const item of bom.items) {
    if (hardHidden.has(item.id)) continue;
    if (passesBaseRules(item)) {
      directMatches.add(item.id);
    }
  }

  const visibleIds = new Set<string>(directMatches);
  const contextOnlyIds = new Set<string>();

  if (hasNarrowingFilter) {
    // Keep ancestors of matched items so hierarchy remains navigable
    for (const id of directMatches) {
      const item = bom.byId[id];
      if (!item) continue;
      for (const ancId of item.ancestorPathIds) {
        if (!hardHidden.has(ancId) && !visibleIds.has(ancId)) {
          visibleIds.add(ancId);
          contextOnlyIds.add(ancId);
        }
      }
    }
  }

  let effectiveMaxDepth = 1;
  for (const id of visibleIds) {
    const d = bom.byId[id]?.depth ?? 1;
    if (d > effectiveMaxDepth) effectiveMaxDepth = d;
  }

  return {
    visibleIds,
    contextOnlyIds,
    directMatchCount: directMatches.size,
    effectiveMaxDepth,
  };
}

export function sortItemIds(
  ids: string[],
  byId: Record<string, BomItem>,
  sortMode: SortMode,
  beistellConfig?: BeistellteilConfig
): string[] {
  const arr = [...ids];
  arr.sort((idA, idB) => {
    const a = byId[idA];
    const b = byId[idB];
    if (!a || !b) return 0;
    if (sortMode === 'numbering') {
      return comparePathSegments(a.pathSegments, b.pathSegments);
    }
    return compareSortableRecords(
      {
        pathSegments: a.pathSegments,
        bauteilnummer: a.bauteilnummer,
        bezeichnung1: a.bezeichnung1,
        bezeichnung2: a.bezeichnung2,
        beschreibung: a.beschreibung,
        totalAnzahl: a.totalAnzahl,
        anzahlPerAssembly: a.anzahl,
        buyerName: beistellConfig
          ? getBuyerById(beistellConfig, getItemBuyerId(a, beistellConfig))?.name ?? ''
          : '',
        categoryName: beistellConfig
          ? getCategoryById(beistellConfig, getItemCategoryId(a, beistellConfig))?.name ?? ''
          : '',
      },
      {
        pathSegments: b.pathSegments,
        bauteilnummer: b.bauteilnummer,
        bezeichnung1: b.bezeichnung1,
        bezeichnung2: b.bezeichnung2,
        beschreibung: b.beschreibung,
        totalAnzahl: b.totalAnzahl,
        anzahlPerAssembly: b.anzahl,
        buyerName: beistellConfig
          ? getBuyerById(beistellConfig, getItemBuyerId(b, beistellConfig))?.name ?? ''
          : '',
        categoryName: beistellConfig
          ? getCategoryById(beistellConfig, getItemCategoryId(b, beistellConfig))?.name ?? ''
          : '',
      },
      sortMode
    );
  });
  return arr;
}

export interface FlattenedTreeRow {
  item: BomItem;
  visibleChildrenCount: number;
  hasVisibleChildren: boolean;
  isExpanded: boolean;
  isContextOnly: boolean;
  /** True only when this item is an effective (counted) Beistellteil */
  isBeistellteil: boolean;
  /** True when this item's own part/position is marked as Beistellteil, even if subsumed by a parent assembly */
  isDirectlyMarkedBeistellteil: boolean;
  hasBeistellteilDescendant: boolean;
  /** Outermost ancestor assembly that is delivered completely as a Beistellteil */
  coveredByBeistellAncestor: BomItem | null;
}

/**
 * Produces the flat ordered list of rows to display in the hierarchical table.
 */
export function buildFlattenedTree(
  bom: ParsedBom,
  visibleIds: Set<string>,
  contextOnlyIds: Set<string>,
  expandedIds: Set<string>,
  sortMode: SortMode,
  beistellConfig: BeistellteilConfig,
  autoExpandAll = false
): FlattenedTreeRow[] {
  // Precompute whether each node has any visible Beistellteil descendant
  const hasBeistellDescendant = new Set<string>();
  const computeBeistellFlag = (id: string): boolean => {
    const item = bom.byId[id];
    if (!item || !visibleIds.has(id)) return false;
    let found = false;
    for (const cid of item.childrenIds) {
      if (!visibleIds.has(cid)) continue;
      const childItem = bom.byId[cid];
      const childSelf =
        childItem && childItem.removalStatus !== 'strikethrough' && childItem.totalAnzahl > 0
          ? isItemBeistellteil(childItem, beistellConfig)
          : false;
      const childSub = computeBeistellFlag(cid);
      if (childSelf || childSub) found = true;
    }
    if (found) hasBeistellDescendant.add(id);
    return found;
  };
  for (const rid of bom.rootIds) {
    computeBeistellFlag(rid);
  }

  const rows: FlattenedTreeRow[] = [];

  const walk = (ids: string[], coveringAncestor: BomItem | null) => {
    const filtered = ids.filter((id) => visibleIds.has(id));
    const sorted = sortItemIds(filtered, bom.byId, sortMode, beistellConfig);

    for (const id of sorted) {
      const item = bom.byId[id];
      if (!item) continue;
      const visChildren = item.childrenIds.filter((cid) => visibleIds.has(cid));
      const hasVisChildren = visChildren.length > 0;
      const isExpanded = hasVisChildren && (autoExpandAll || expandedIds.has(id));
      const directBeistell =
        item.removalStatus !== 'strikethrough' &&
        item.totalAnzahl > 0 &&
        isItemBeistellteil(item, beistellConfig);
      const effectiveBeistell = directBeistell && coveringAncestor === null;

      rows.push({
        item,
        visibleChildrenCount: visChildren.length,
        hasVisibleChildren: hasVisChildren,
        isExpanded,
        isContextOnly: contextOnlyIds.has(id),
        isBeistellteil: effectiveBeistell,
        isDirectlyMarkedBeistellteil: directBeistell,
        hasBeistellteilDescendant: coveringAncestor === null && hasBeistellDescendant.has(id),
        coveredByBeistellAncestor: coveringAncestor,
      });

      if (isExpanded) {
        const sealsChildren =
          !beistellConfig.allowDoubleCounting &&
          effectiveBeistell &&
          !(hasVisChildren && isItemPhantomAssembly(item, beistellConfig));
        walk(visChildren, coveringAncestor ?? (sealsChildren ? item : null));
      }
    }
  };

  walk(bom.rootIds, null);
  return rows;
}

interface SortableRecord {
  pathSegments: number[];
  bauteilnummer: string;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  totalAnzahl: number;
  anzahlPerAssembly?: number;
  buyerName: string;
  categoryName: string;
}

function compareSortableRecords(
  a: SortableRecord,
  b: SortableRecord,
  sortMode: SortMode
): number {
  const cmpStr = (s1: string, s2: string) =>
    s1.localeCompare(s2, 'de', { numeric: true, sensitivity: 'base' });

  const cmpEmptyLast = (s1: string, s2: string, dir: 1 | -1) => {
    const e1 = !s1;
    const e2 = !s2;
    if (e1 && !e2) return 1;
    if (!e1 && e2) return -1;
    return cmpStr(s1, s2) * dir;
  };

  let primary = 0;
  switch (sortMode) {
    case 'numbering':
      primary = comparePathSegments(a.pathSegments, b.pathSegments);
      break;
    case 'numbering_desc':
      primary = comparePathSegments(b.pathSegments, a.pathSegments);
      break;
    case 'alpha_asc':
      primary = cmpStr(a.bezeichnung1, b.bezeichnung1) || cmpStr(a.bezeichnung2, b.bezeichnung2);
      break;
    case 'alpha_desc':
      primary = cmpStr(b.bezeichnung1, a.bezeichnung1) || cmpStr(b.bezeichnung2, a.bezeichnung2);
      break;
    case 'bez2_asc':
      primary = cmpEmptyLast(a.bezeichnung2, b.bezeichnung2, 1);
      break;
    case 'bez2_desc':
      primary = cmpEmptyLast(a.bezeichnung2, b.bezeichnung2, -1);
      break;
    case 'beschr_asc':
      primary = cmpEmptyLast(a.beschreibung, b.beschreibung, 1);
      break;
    case 'beschr_desc':
      primary = cmpEmptyLast(a.beschreibung, b.beschreibung, -1);
      break;
    case 'buyer_asc':
      primary = cmpEmptyLast(a.buyerName, b.buyerName, 1);
      break;
    case 'buyer_desc':
      primary = cmpEmptyLast(a.buyerName, b.buyerName, -1);
      break;
    case 'category_asc':
      primary = cmpEmptyLast(a.categoryName, b.categoryName, 1);
      break;
    case 'category_desc':
      primary = cmpEmptyLast(a.categoryName, b.categoryName, -1);
      break;
    case 'qty_desc':
      primary = b.totalAnzahl - a.totalAnzahl;
      break;
    case 'qty_asc':
      primary = a.totalAnzahl - b.totalAnzahl;
      break;
    case 'qty_bg_desc':
      primary = (b.anzahlPerAssembly ?? b.totalAnzahl) - (a.anzahlPerAssembly ?? a.totalAnzahl);
      break;
    case 'qty_bg_asc':
      primary = (a.anzahlPerAssembly ?? a.totalAnzahl) - (b.anzahlPerAssembly ?? b.totalAnzahl);
      break;
    case 'partnumber_asc':
      primary = cmpEmptyLast(a.bauteilnummer, b.bauteilnummer, 1);
      break;
    case 'partnumber_desc':
      primary = cmpEmptyLast(a.bauteilnummer, b.bauteilnummer, -1);
      break;
  }

  if (primary !== 0) return primary;
  const tie1 = cmpStr(a.bezeichnung1, b.bezeichnung1);
  if (tie1 !== 0) return tie1;
  const tie2 = cmpStr(a.bauteilnummer, b.bauteilnummer);
  if (tie2 !== 0) return tie2;
  return comparePathSegments(a.pathSegments, b.pathSegments);
}

/**
 * Computes aggregated Beistellteile across all assemblies.
 * Items with totalAnzahl <= 0 (e.g. suppressed Inventor BOM occurrences) are skipped.
 * Items located inside a parent assembly that is itself a Beistellteil are NOT added to totalAnzahl
 * (they are tracked in `subsumedUsages` for transparency so nothing is double-counted).
 */
export function buildAggregatedBeistellteile(
  bom: ParsedBom,
  beistellConfig: BeistellteilConfig,
  includeDoc: boolean,
  sortMode: SortMode,
  selectedBuyerIds: string[] | null = null,
  selectedCategoryIds: string[] | null = null
): AggregatedBeistellteil[] {
  const map = new Map<string, AggregatedBeistellteil>();
  const subsumedByPartKey = new Map<
    string,
    { item: BomItem; coveredByAncestor: BomItem; totalAnzahl: number }[]
  >();

  // First pass: collect effective (counted) Beistellteile and record any subsumed occurrences
  for (const item of bom.items) {
    if (item.removalStatus === 'strikethrough') continue;
    if (!includeDoc && item.isDoc) continue;
    if (item.totalAnzahl <= 0) continue;

    const coveringAncestor = beistellConfig.allowDoubleCounting
      ? null
      : getBeistellteilAncestor(item, bom, beistellConfig, includeDoc, true);
    const key = getPartGroupKey(item);

    if (coveringAncestor !== null) {
      // Track subsumed occurrence (even if only its part number is marked elsewhere as Beistellteil)
      const arr = subsumedByPartKey.get(key) ?? [];
      arr.push({
        item,
        coveredByAncestor: coveringAncestor,
        totalAnzahl: item.totalAnzahl,
      });
      subsumedByPartKey.set(key, arr);
      continue;
    }

    if (!isItemBeistellteil(item, beistellConfig)) continue;

    const buyerId = getItemBuyerId(item, beistellConfig);
    if (!matchesBuyerFilter(buyerId, selectedBuyerIds)) continue;

    const categoryId = getItemCategoryId(item, beistellConfig);
    if (!matchesCategoryFilter(categoryId, selectedCategoryIds)) continue;

    const parentItem = item.parentId ? bom.byId[item.parentId] : null;
    const topItem = bom.byId[item.topLevelId] ?? item;
    const hasVisibleChildren = item.childrenIds.some((cid) => {
      const c = bom.byId[cid];
      return c && c.removalStatus !== 'strikethrough' && c.totalAnzahl > 0 && (includeDoc || !c.isDoc);
    });
    const isPhantom = hasVisibleChildren && isItemPhantomAssembly(item, beistellConfig);

    const usage = {
      item,
      parentLabel: parentItem ? formatShortItemLabel(parentItem) : 'Hauptebene (Ebene 1)',
      topLevelLabel: formatShortItemLabel(topItem),
      fullPath:
        item.ancestorPathLabels.length > 0
          ? item.ancestorPathLabels.join(' > ')
          : 'Hauptebene (Ebene 1)',
      anzahlPerParent: item.anzahl,
      totalAnzahl: item.totalAnzahl,
    };

    const existing = map.get(key);
    if (existing) {
      existing.totalAnzahl = roundQty(existing.totalAnzahl + item.totalAnzahl);
      existing.occurrencesCount += 1;
      existing.usages.push(usage);
      if (hasVisibleChildren) existing.isAssembly = true;
      if (isPhantom) existing.isPhantom = true;
      if (!existing.note) {
        existing.note = getBeistellteilNote(item, beistellConfig);
      }
      if (!existing.buyerId && buyerId) {
        existing.buyerId = buyerId;
      }
      if (!existing.categoryId && categoryId) {
        existing.categoryId = categoryId;
      }
    } else {
      map.set(key, {
        key,
        bauteilnummer: item.bauteilnummer,
        bezeichnung1: item.bezeichnung1,
        bezeichnung2: item.bezeichnung2,
        beschreibung: item.beschreibung,
        isDoc: item.isDoc,
        isAssembly: hasVisibleChildren,
        isPhantom,
        phantomChildren: [],
        totalAnzahl: item.totalAnzahl,
        occurrencesCount: 1,
        note: getBeistellteilNote(item, beistellConfig),
        buyerId,
        categoryId,
        usages: [usage],
        subsumedUsages: [],
        subsumedTotalAnzahl: 0,
      });
    }
  }

  // Attach subsumed occurrence info to matching aggregated parts (for transparency, NOT added to totalAnzahl)
  for (const [key, agg] of map.entries()) {
    const subs = subsumedByPartKey.get(key);
    if (subs && subs.length > 0) {
      agg.subsumedUsages = subs.sort((a, b) =>
        comparePathSegments(a.item.pathSegments, b.item.pathSegments)
      );
      agg.subsumedTotalAnzahl = roundQty(subs.reduce((s, x) => s + x.totalAnzahl, 0));
    }
  }

  const list = Array.from(map.values()).filter((a) => a.totalAnzahl > 0);
  // Sort usages inside each aggregated part by Objekt path first and populate contained parts for Phantom assemblies
  for (const agg of list) {
    agg.usages.sort((u1, u2) =>
      comparePathSegments(u1.item.pathSegments, u2.item.pathSegments)
    );
    if (agg.isPhantom) {
      agg.phantomChildren = getPhantomContainedParts(
        agg.usages.map((u) => u.item),
        bom,
        beistellConfig,
        includeDoc
      );
    }
  }

  list.sort((a, b) =>
    compareSortableRecords(
      {
        pathSegments: a.usages[0]?.item.pathSegments ?? [],
        bauteilnummer: a.bauteilnummer,
        bezeichnung1: a.bezeichnung1,
        bezeichnung2: a.bezeichnung2,
        beschreibung: a.beschreibung,
        totalAnzahl: a.totalAnzahl,
        buyerName: getBuyerById(beistellConfig, a.buyerId)?.name ?? '',
        categoryName: getCategoryById(beistellConfig, a.categoryId)?.name ?? '',
      },
      {
        pathSegments: b.usages[0]?.item.pathSegments ?? [],
        bauteilnummer: b.bauteilnummer,
        bezeichnung1: b.bezeichnung1,
        bezeichnung2: b.bezeichnung2,
        beschreibung: b.beschreibung,
        totalAnzahl: b.totalAnzahl,
        buyerName: getBuyerById(beistellConfig, b.buyerId)?.name ?? '',
        categoryName: getCategoryById(beistellConfig, b.categoryId)?.name ?? '',
      },
      sortMode
    )
  );

  return list;
}

/**
 * Computes Beistellteile grouped by assembly at `summaryLevel`:
 * - summaryLevel = 0: No rollup (every individual occurrence listed under its level-1 assembly).
 * - summaryLevel >= 1: Groups by assemblies up to depth `summaryLevel` (e.g. 1 = per level-1 Bandelement)
 *   and sums identical articles (same Bauteilnummer) inside each assembly!
 * Excludes items already covered by a supplied parent Beistellteil assembly.
 */
export function buildBeistellteileByAssembly(
  bom: ParsedBom,
  beistellConfig: BeistellteilConfig,
  includeDoc: boolean,
  sortMode: SortMode,
  summaryLevel = 0,
  selectedBuyerIds: string[] | null = null,
  selectedCategoryIds: string[] | null = null
): AssemblyBeistellGroup[] {
  const groupMap = new Map<
    string,
    {
      assemblyItem: BomItem;
      assemblyPathLabel: string;
      entryMap: Map<string, AssemblyBeistellEntry>;
      entries: AssemblyBeistellEntry[];
      totalPieces: number;
    }
  >();

  for (const item of bom.items) {
    if (item.removalStatus === 'strikethrough') continue;
    if (item.totalAnzahl <= 0) continue;
    if (!isEffectiveBeistellteil(item, bom, beistellConfig, includeDoc)) continue;

    const buyerId = getItemBuyerId(item, beistellConfig);
    if (!matchesBuyerFilter(buyerId, selectedBuyerIds)) continue;

    const categoryId = getItemCategoryId(item, beistellConfig);
    if (!matchesCategoryFilter(categoryId, selectedCategoryIds)) continue;

    const hasVisibleChildren = item.childrenIds.some((cid) => {
      const c = bom.byId[cid];
      return c && c.removalStatus !== 'strikethrough' && c.totalAnzahl > 0 && (includeDoc || !c.isDoc);
    });
    const isPhantom = hasVisibleChildren && isItemPhantomAssembly(item, beistellConfig);

    // Determine grouping assembly based on summaryLevel
    let groupAsm: BomItem;
    if (summaryLevel <= 0) {
      groupAsm = bom.byId[item.topLevelId] ?? item;
    } else if (item.depth > summaryLevel) {
      const ancId = item.ancestorPathIds[summaryLevel - 1];
      groupAsm = (ancId ? bom.byId[ancId] : null) ?? bom.byId[item.topLevelId] ?? item;
    } else if (item.depth === 1 || hasVisibleChildren) {
      groupAsm = item;
    } else {
      groupAsm = (item.parentId ? bom.byId[item.parentId] : null) ?? item;
    }

    const directParent = item.parentId ? bom.byId[item.parentId] : null;
    const qtyPerOneGroupAsm =
      item.id === groupAsm.id
        ? 1
        : groupAsm.totalAnzahl > 0
          ? roundQty(item.totalAnzahl / groupAsm.totalAnzahl)
          : item.anzahl;

    const relDepthStart = groupAsm.depth;
    const relativePathSingle =
      item.id === groupAsm.id
        ? hasVisibleChildren
          ? `Komplette Baugruppe (Ebene ${item.depth})`
          : `Direkt auf Ebene ${item.depth}`
        : item.ancestorPathLabels.length > relDepthStart
          ? item.ancestorPathLabels.slice(relDepthStart).join(' > ')
          : `Direkt in BG ${groupAsm.objekt}`;

    let group = groupMap.get(groupAsm.id);
    if (!group) {
      group = {
        assemblyItem: groupAsm,
        assemblyPathLabel:
          groupAsm.ancestorPathLabels.length > 0
            ? groupAsm.ancestorPathLabels.join(' > ')
            : '',
        entryMap: new Map(),
        entries: [],
        totalPieces: 0,
      };
      groupMap.set(groupAsm.id, group);
    }

    group.totalPieces = roundQty(group.totalPieces + item.totalAnzahl);

    if (summaryLevel <= 0) {
      group.entries.push({
        rowKey: item.id,
        item,
        sourceItems: [item],
        isCompleteAssembly: hasVisibleChildren,
        isPhantom,
        phantomChildren: [],
        directParentLabel: directParent ? formatShortItemLabel(directParent) : 'Hauptebene',
        relativePath: relativePathSingle,
        anzahlPerAssembly: qtyPerOneGroupAsm,
        totalAnzahl: item.totalAnzahl,
        note: getBeistellteilNote(item, beistellConfig),
        buyerId,
        categoryId,
      });
    } else {
      // Rollup identical parts inside the same grouping assembly
      const partKey = getPartGroupKey(item);
      const existing = group.entryMap.get(partKey);
      if (existing) {
        existing.sourceItems.push(item);
        existing.anzahlPerAssembly = roundQty(existing.anzahlPerAssembly + qtyPerOneGroupAsm);
        existing.totalAnzahl = roundQty(existing.totalAnzahl + item.totalAnzahl);
        if (hasVisibleChildren) existing.isCompleteAssembly = true;
        if (isPhantom) existing.isPhantom = true;
        if (!existing.note) existing.note = getBeistellteilNote(item, beistellConfig);
        if (!existing.buyerId && buyerId) existing.buyerId = buyerId;
        if (!existing.categoryId && categoryId) existing.categoryId = categoryId;
      } else {
        const entry: AssemblyBeistellEntry = {
          rowKey: `${groupAsm.id}::${partKey}`,
          item,
          sourceItems: [item],
          isCompleteAssembly: hasVisibleChildren,
          isPhantom,
          phantomChildren: [],
          directParentLabel: directParent ? formatShortItemLabel(directParent) : 'Hauptebene',
          relativePath: relativePathSingle,
          anzahlPerAssembly: qtyPerOneGroupAsm,
          totalAnzahl: item.totalAnzahl,
          note: getBeistellteilNote(item, beistellConfig),
          buyerId,
          categoryId,
        };
        group.entryMap.set(partKey, entry);
        group.entries.push(entry);
      }
    }
  }

  const groups: AssemblyBeistellGroup[] = [];
  for (const g of groupMap.values()) {
    // Finalize rolled-up relativePath strings when multiple occurrences were summed
    for (const e of g.entries) {
      if (e.sourceItems.length > 1) {
        e.sourceItems.sort((a, b) => comparePathSegments(a.pathSegments, b.pathSegments));
        e.item = e.sourceItems[0];
        const perPosStr = e.sourceItems
          .map((si) => {
            const perBg =
              g.assemblyItem.totalAnzahl > 0
                ? roundQty(si.totalAnzahl / g.assemblyItem.totalAnzahl)
                : si.anzahl;
            return `Pos ${si.objekt} (${formatQty(perBg)}×)`;
          })
          .join(', ');
        e.relativePath = `${e.sourceItems.length} Einbauorte: ${perPosStr}`;
      }
      if (e.isPhantom) {
        e.phantomChildren = getPhantomContainedParts(
          e.sourceItems,
          bom,
          beistellConfig,
          includeDoc
        );
      }
    }

    const uniq = new Set(g.entries.map((e) => getPartGroupKey(e.item)));
    g.entries.sort((a, b) =>
      compareSortableRecords(
        {
          pathSegments: a.item.pathSegments,
          bauteilnummer: a.item.bauteilnummer,
          bezeichnung1: a.item.bezeichnung1,
          bezeichnung2: a.item.bezeichnung2,
          beschreibung: a.item.beschreibung,
          totalAnzahl: a.totalAnzahl,
          anzahlPerAssembly: a.anzahlPerAssembly,
          buyerName: getBuyerById(beistellConfig, a.buyerId)?.name ?? '',
          categoryName: getCategoryById(beistellConfig, a.categoryId)?.name ?? '',
        },
        {
          pathSegments: b.item.pathSegments,
          bauteilnummer: b.item.bauteilnummer,
          bezeichnung1: b.item.bezeichnung1,
          bezeichnung2: b.item.bezeichnung2,
          beschreibung: b.item.beschreibung,
          totalAnzahl: b.totalAnzahl,
          anzahlPerAssembly: b.anzahlPerAssembly,
          buyerName: getBuyerById(beistellConfig, b.buyerId)?.name ?? '',
          categoryName: getCategoryById(beistellConfig, b.categoryId)?.name ?? '',
        },
        sortMode
      )
    );

    groups.push({
      assemblyItem: g.assemblyItem,
      assemblyPathLabel: g.assemblyPathLabel,
      entries: g.entries,
      totalPieces: g.totalPieces,
      uniquePartsCount: uniq.size,
    });
  }

  groups.sort((a, b) => {
    if (sortMode === 'numbering_desc') {
      return comparePathSegments(b.assemblyItem.pathSegments, a.assemblyItem.pathSegments);
    }
    if (sortMode === 'alpha_asc' || sortMode === 'alpha_desc') {
      const dir = sortMode === 'alpha_asc' ? 1 : -1;
      const cmp = a.assemblyItem.bezeichnung1.localeCompare(b.assemblyItem.bezeichnung1, 'de', {
        numeric: true,
        sensitivity: 'base',
      });
      if (cmp !== 0) return cmp * dir;
    }
    return comparePathSegments(a.assemblyItem.pathSegments, b.assemblyItem.pathSegments);
  });

  return groups;
}

/**
 * Builds the "Lieferabstimmung" view/export separated cleanly by Supplier / Buyer (Lieferant 1, Lieferant 2, ...):
 * - When `explodeAssemblies` is FALSE (default):
 *   - Sub-parts & screws inside a complete Beistell-Baugruppe are NOT listed or counted (the supplier of the
 *     complete assembly determines its own internal sub-components/screws!).
 *   - Each complete Beistell-Baugruppe itself is listed as a single summed item under its supplier, alongside
 *     all standalone Beistellteile outside complete assemblies (no assembly-tree grouping).
 * - When `explodeAssemblies` is TRUE (optional):
 *   - Assemblies are exploded into their leaf parts, inheriting buyer/category unless overridden on the leaf.
 */
export function buildLieferabstimmungGroups(
  bom: ParsedBom,
  beistellConfig: BeistellteilConfig,
  includeDoc: boolean,
  sortMode: SortMode,
  explodeAssemblies = false,
  selectedBuyerIds: string[] | null = null,
  selectedCategoryIds: string[] | null = null
): LieferabstimmungSupplierGroup[] {
  const supplierMap = new Map<string, Map<string, LieferabstimmungItem>>();

  for (const item of bom.items) {
    if (item.removalStatus === 'strikethrough') continue;
    if (!includeDoc && item.isDoc) continue;
    if (item.totalAnzahl <= 0) continue;

    const hasVisibleChildren = item.childrenIds.some((cid) => {
      const c = bom.byId[cid];
      return c && c.removalStatus !== 'strikethrough' && c.totalAnzahl > 0 && (includeDoc || !c.isDoc);
    });

    const isPhantom = hasVisibleChildren && isItemPhantomAssembly(item, beistellConfig);
    const directlyMarked = isItemBeistellteil(item, beistellConfig);
    // Look through Phantom ancestors; stop at any non-phantom complete Beistell-BG!
    const sealingAncestor = getBeistellteilAncestor(item, bom, beistellConfig, includeDoc, true);
    const phantomAncestor = getNearestPhantomBeistellAncestor(
      item,
      bom,
      beistellConfig,
      includeDoc
    );

    if (explodeAssemblies) {
      // Optional full-explosion mode: skip ALL assembly nodes, include leaf parts directly marked or inside any Beistell-BG
      if (hasVisibleChildren) continue;
      if (!directlyMarked && sealingAncestor === null && phantomAncestor === null) continue;
    } else {
      // Standard mode:
      // 1. Phantom assemblies themselves are NOT listed — instead their contained parts & sub-assemblies appear!
      if (isPhantom) continue;
      // 2. Anything inside a NON-phantom complete Beistell-BG (e.g. Schauklappe) is NOT listed!
      if (sealingAncestor !== null) continue;
      // 3. Inside a Phantom Beistell-BG, if an intermediate non-phantom sub-assembly already sits
      //    between the Phantom ancestor and `item`, that sub-assembly is already listed as a complete unit —
      //    so skip `item` to prevent double-counting!
      if (phantomAncestor !== null) {
        const phantomIdx = item.ancestorPathIds.indexOf(phantomAncestor.id);
        let coveredBySubAssembly = false;
        if (phantomIdx >= 0) {
          for (let ai = phantomIdx + 1; ai < item.ancestorPathIds.length; ai++) {
            const mid = bom.byId[item.ancestorPathIds[ai]];
            if (!mid) continue;
            if (mid.removalStatus === 'strikethrough' || mid.totalAnzahl <= 0) continue;
            if (!includeDoc && mid.isDoc) continue;
            if (!isItemPhantomAssembly(mid, beistellConfig)) {
              coveredBySubAssembly = true;
              break;
            }
          }
        }
        if (coveredBySubAssembly) continue;
      }
      // 4. Include if directly marked as Beistellteil OR inherited from a Phantom Beistell-BG!
      if (!directlyMarked && phantomAncestor === null) continue;
    }

    // Resolve effective buyer & category (item overrides Phantom / exploded parent BG)
    const inheritSource = explodeAssemblies ? (sealingAncestor ?? phantomAncestor) : phantomAncestor;
    const buyerId =
      getItemBuyerId(item, beistellConfig) ??
      (inheritSource ? getItemBuyerId(inheritSource, beistellConfig) : null);
    if (!matchesBuyerFilter(buyerId, selectedBuyerIds)) continue;

    const categoryId =
      getItemCategoryId(item, beistellConfig) ??
      (inheritSource ? getItemCategoryId(inheritSource, beistellConfig) : null);
    if (!matchesCategoryFilter(categoryId, selectedCategoryIds)) continue;

    const supplierKey = buyerId ?? UNASSIGNED_BUYER_ID;
    let partMap = supplierMap.get(supplierKey);
    if (!partMap) {
      partMap = new Map<string, LieferabstimmungItem>();
      supplierMap.set(supplierKey, partMap);
    }

    const parentItem = item.parentId ? bom.byId[item.parentId] : null;
    const usage = {
      item,
      parentLabel: parentItem ? formatShortItemLabel(parentItem) : 'Hauptebene (Ebene 1)',
      totalAnzahl: item.totalAnzahl,
    };

    const partKey = getPartGroupKey(item);
    const existing = partMap.get(partKey);
    const note = getBeistellteilNote(item, beistellConfig);

    if (existing) {
      existing.totalAnzahl = roundQty(existing.totalAnzahl + item.totalAnzahl);
      existing.occurrencesCount += 1;
      existing.usages.push(usage);
      if (hasVisibleChildren) existing.isAssembly = true;
      if (!existing.categoryId && categoryId) existing.categoryId = categoryId;
      if (!existing.note && note) existing.note = note;
    } else {
      partMap.set(partKey, {
        key: partKey,
        bauteilnummer: item.bauteilnummer,
        bezeichnung1: item.bezeichnung1,
        bezeichnung2: item.bezeichnung2,
        beschreibung: item.beschreibung,
        isDoc: item.isDoc,
        isAssembly: hasVisibleChildren,
        totalAnzahl: item.totalAnzahl,
        occurrencesCount: 1,
        categoryId,
        note,
        usages: [usage],
      });
    }
  }

  // Order groups according to defined buyers order, with Unassigned last
  const orderedKeys: string[] = [
    ...beistellConfig.buyers.map((b) => b.id).filter((id) => supplierMap.has(id)),
    ...(supplierMap.has(UNASSIGNED_BUYER_ID) ? [UNASSIGNED_BUYER_ID] : []),
  ];

  const categoryOrderMap = new Map<string, number>();
  beistellConfig.categories.forEach((c, idx) => categoryOrderMap.set(c.id, idx));

  return orderedKeys.map((supplierKey) => {
    const isUnassigned = supplierKey === UNASSIGNED_BUYER_ID;
    const buyer = isUnassigned ? null : getBuyerById(beistellConfig, supplierKey);
    const partMap = supplierMap.get(supplierKey)!;
    const items = Array.from(partMap.values());
    for (const it of items) {
      it.usages.sort((u1, u2) =>
        comparePathSegments(u1.item.pathSegments, u2.item.pathSegments)
      );
    }

    // Sort items within this supplier according to the exact requested sortMode
    items.sort((a, b) =>
      compareSortableRecords(
        {
          pathSegments: a.usages[0]?.item.pathSegments ?? [],
          bauteilnummer: a.bauteilnummer,
          bezeichnung1: a.bezeichnung1,
          bezeichnung2: a.bezeichnung2,
          beschreibung: a.beschreibung,
          totalAnzahl: a.totalAnzahl,
          buyerName: buyer?.name ?? '',
          categoryName: getCategoryById(beistellConfig, a.categoryId)?.name ?? '',
        },
        {
          pathSegments: b.usages[0]?.item.pathSegments ?? [],
          bauteilnummer: b.bauteilnummer,
          bezeichnung1: b.bezeichnung1,
          bezeichnung2: b.bezeichnung2,
          beschreibung: b.beschreibung,
          totalAnzahl: b.totalAnzahl,
          buyerName: buyer?.name ?? '',
          categoryName: getCategoryById(beistellConfig, b.categoryId)?.name ?? '',
        },
        sortMode
      )
    );

    // Category summary within this supplier
    const catAgg = new Map<string, { categoryName: string; count: number; pieces: number }>();
    for (const it of items) {
      const cat = getCategoryById(beistellConfig, it.categoryId);
      const catKey = cat ? cat.id : UNASSIGNED_CATEGORY_ID;
      const catName = cat ? cat.name : 'Ohne Kategorie';
      const ex = catAgg.get(catKey);
      if (ex) {
        ex.count += 1;
        ex.pieces = roundQty(ex.pieces + it.totalAnzahl);
      } else {
        catAgg.set(catKey, { categoryName: catName, count: 1, pieces: it.totalAnzahl });
      }
    }

    const totalPieces = roundQty(items.reduce((s, x) => s + x.totalAnzahl, 0));

    return {
      buyerId: buyer ? buyer.id : null,
      buyerName: buyer ? buyer.name : 'Nicht zugewiesen',
      buyerColor: buyer ? buyer.color : '#64748b',
      buyerDescription: buyer?.description,
      items,
      totalPieces,
      uniquePartsCount: items.length,
      categorySummary: Array.from(catAgg.values()),
    };
  });
}

/**
 * Compute all node IDs that should be expanded so that every item up to `targetDepth` is visible.
 * Depth 1 => no nodes expanded (only level 1 visible).
 * Depth 2 => all level 1 nodes expanded (levels 1 & 2 visible).
 * Depth k => all nodes with depth < k expanded.
 */
export function getExpandedIdsForDepth(bom: ParsedBom, targetDepth: number): Set<string> {
  const expanded = new Set<string>();
  if (targetDepth <= 1) return expanded;
  for (const item of bom.items) {
    if (item.depth < targetDepth && item.childrenIds.length > 0) {
      expanded.add(item.id);
    }
  }
  return expanded;
}

export const DEFAULT_FASTENER_SUGGESTIONS: string[] = [
  'Schraube',
  'Scheibe',
  'Mutter',
  'Bohrschraube',
  'Gewindestange',
  'U-Scheibe',
  'Federring',
  'Splint',
  'Niet',
  'Dübel',
  'Sicherungsring',
  'Bolzen',
];

export const DEFAULT_FASTENER_CONFIG: FastenerConfig = {
  keywords: ['Schraube', 'Scheibe', 'Mutter', 'Bohrschraube', 'Gewindestange'],
  excludedPartKeys: [],
  extraIncludedPartKeys: [],
  scopeMode: 'outside_beistell_bg',
};

/**
 * Checks whether an item matches any of the configured fastener keywords.
 */
export function matchesFastenerKeywords(item: BomItem, keywords: string[]): boolean {
  if (keywords.length === 0) return false;
  const hay = `${item.bauteilnummer} ${item.bezeichnung1} ${item.bezeichnung2} ${item.beschreibung}`.toLowerCase();
  for (const rawKw of keywords) {
    const kw = rawKw.trim().toLowerCase();
    if (kw && hay.includes(kw)) return true;
  }
  return false;
}

export interface FastenerCandidatePart {
  key: string;
  bauteilnummer: string;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  isDoc: boolean;
  totalAnzahlAll: number;
  occurrencesCount: number;
  matchedByKeyword: boolean;
  isSelected: boolean;
}

/**
 * Returns all unique parts that match the fastener keywords OR were manually included,
 * with their checked/unchecked status for the Befestigungsmaterial filter manager.
 */
export function getFastenerCandidateParts(
  bom: ParsedBom,
  fastenerConfig: FastenerConfig,
  includeDoc: boolean
): FastenerCandidatePart[] {
  const excludedSet = new Set(fastenerConfig.excludedPartKeys);
  const extraSet = new Set(fastenerConfig.extraIncludedPartKeys);
  const map = new Map<string, FastenerCandidatePart>();

  for (const item of bom.items) {
    if (item.removalStatus === 'strikethrough') continue;
    if (!includeDoc && item.isDoc) continue;
    if (item.totalAnzahl <= 0) continue;
    const key = getPartGroupKey(item);
    const byKw = matchesFastenerKeywords(item, fastenerConfig.keywords);
    const byExtra = extraSet.has(key);
    if (!byKw && !byExtra) continue;

    const existing = map.get(key);
    if (existing) {
      existing.occurrencesCount += 1;
      existing.totalAnzahlAll = roundQty(existing.totalAnzahlAll + item.totalAnzahl);
      if (byKw) existing.matchedByKeyword = true;
    } else {
      map.set(key, {
        key,
        bauteilnummer: item.bauteilnummer,
        bezeichnung1: item.bezeichnung1,
        bezeichnung2: item.bezeichnung2,
        beschreibung: item.beschreibung,
        isDoc: item.isDoc,
        totalAnzahlAll: item.totalAnzahl,
        occurrencesCount: 1,
        matchedByKeyword: byKw,
        isSelected: !excludedSet.has(key),
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const cmp = a.bezeichnung1.localeCompare(b.bezeichnung1, 'de', {
      numeric: true,
      sensitivity: 'base',
    });
    if (cmp !== 0) return cmp;
    return a.bezeichnung2.localeCompare(b.bezeichnung2, 'de', {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

/**
 * Aggregates all selected fasteners according to fastenerConfig.scopeMode:
 * - 'all': counts EVERY occurrence across the entire BOM (including inside Beistell-Baugruppen!)
 * - 'inside_beistell_bg': counts only fasteners inside Beistell-Baugruppen (for upstream supplier)
 * - 'outside_beistell_bg': counts only fasteners outside Beistell-Baugruppen (for belt manufacturer)
 */
export function buildAggregatedFasteners(
  bom: ParsedBom,
  fastenerConfig: FastenerConfig,
  beistellConfig: BeistellteilConfig,
  includeDoc: boolean,
  sortMode: SortMode
): AggregatedFastener[] {
  const excludedSet = new Set(fastenerConfig.excludedPartKeys);
  const extraSet = new Set(fastenerConfig.extraIncludedPartKeys);
  const map = new Map<string, AggregatedFastener>();

  for (const item of bom.items) {
    if (item.removalStatus === 'strikethrough') continue;
    if (!includeDoc && item.isDoc) continue;
    if (item.totalAnzahl <= 0) continue;
    const key = getPartGroupKey(item);
    if (excludedSet.has(key)) continue;

    const isMatch =
      extraSet.has(key) || matchesFastenerKeywords(item, fastenerConfig.keywords);
    if (!isMatch) continue;

    // Respect Phantom assemblies: screws inside a Phantom assembly count as outside sealed Beistell-BG!
    const coveringBg = getBeistellteilAncestor(item, bom, beistellConfig, includeDoc, true);
    if (fastenerConfig.scopeMode === 'inside_beistell_bg' && coveringBg === null) {
      continue;
    }
    if (fastenerConfig.scopeMode === 'outside_beistell_bg' && coveringBg !== null) {
      continue;
    }

    const parentItem = item.parentId ? bom.byId[item.parentId] : null;
    const usage = {
      item,
      parentLabel: parentItem ? formatShortItemLabel(parentItem) : 'Hauptebene (Ebene 1)',
      fullPath:
        item.ancestorPathLabels.length > 0
          ? item.ancestorPathLabels.join(' > ')
          : 'Hauptebene (Ebene 1)',
      anzahlPerParent: item.anzahl,
      totalAnzahl: item.totalAnzahl,
      coveredByBeistellBg: coveringBg,
    };

    const inBgQty = coveringBg ? item.totalAnzahl : 0;
    const outBgQty = coveringBg ? 0 : item.totalAnzahl;

    const existing = map.get(key);
    const note = getBeistellteilNote(item, beistellConfig);
    if (existing) {
      existing.totalAnzahl = roundQty(existing.totalAnzahl + item.totalAnzahl);
      existing.occurrencesCount += 1;
      existing.inBeistellBgCount += coveringBg ? 1 : 0;
      existing.inBeistellBgAnzahl = roundQty(existing.inBeistellBgAnzahl + inBgQty);
      existing.outsideBeistellBgAnzahl = roundQty(existing.outsideBeistellBgAnzahl + outBgQty);
      if (!existing.note && note) existing.note = note;
      existing.usages.push(usage);
    } else {
      map.set(key, {
        key,
        bauteilnummer: item.bauteilnummer,
        bezeichnung1: item.bezeichnung1,
        bezeichnung2: item.bezeichnung2,
        beschreibung: item.beschreibung,
        isDoc: item.isDoc,
        totalAnzahl: item.totalAnzahl,
        occurrencesCount: 1,
        inBeistellBgCount: coveringBg ? 1 : 0,
        inBeistellBgAnzahl: inBgQty,
        outsideBeistellBgAnzahl: outBgQty,
        note,
        usages: [usage],
      });
    }
  }

  const list = Array.from(map.values()).filter((f) => f.totalAnzahl > 0);
  for (const f of list) {
    f.usages.sort((u1, u2) =>
      comparePathSegments(u1.item.pathSegments, u2.item.pathSegments)
    );
  }

  list.sort((a, b) =>
    compareSortableRecords(
      {
        pathSegments: a.usages[0]?.item.pathSegments ?? [],
        bauteilnummer: a.bauteilnummer,
        bezeichnung1: a.bezeichnung1,
        bezeichnung2: a.bezeichnung2,
        beschreibung: a.beschreibung,
        totalAnzahl: a.totalAnzahl,
        buyerName:
          getBuyerById(
            beistellConfig,
            a.usages[0] ? getItemBuyerId(a.usages[0].item, beistellConfig) : null
          )?.name ?? '',
        categoryName:
          getCategoryById(
            beistellConfig,
            a.usages[0] ? getItemCategoryId(a.usages[0].item, beistellConfig) : null
          )?.name ?? '',
      },
      {
        pathSegments: b.usages[0]?.item.pathSegments ?? [],
        bauteilnummer: b.bauteilnummer,
        bezeichnung1: b.bezeichnung1,
        bezeichnung2: b.bezeichnung2,
        beschreibung: b.beschreibung,
        totalAnzahl: b.totalAnzahl,
        buyerName:
          getBuyerById(
            beistellConfig,
            b.usages[0] ? getItemBuyerId(b.usages[0].item, beistellConfig) : null
          )?.name ?? '',
        categoryName:
          getCategoryById(
            beistellConfig,
            b.usages[0] ? getItemCategoryId(b.usages[0].item, beistellConfig) : null
          )?.name ?? '',
      },
      sortMode
    )
  );

  return list;
}
