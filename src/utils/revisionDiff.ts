import type {
  BeistellteilConfig,
  BomItem,
  CompactBomRow,
  DiffSegment,
  FastenerConfig,
  ParsedBom,
  PdfExportOptions,
  RevisionEntry,
  RevisionScheme,
  RevisionSnapshot,
  RevisionState,
  RowDiffInfo,
} from '../types/bom';
import {
  formatShortItemLabel,
  getBuyerById,
  getCategoryById,
  getItemBuyerId,
  getItemCategoryId,
  getBeistellteilNote,
  isDocNumber,
  isEffectiveBeistellteil,
  isItemPhantomAssembly,
  normalizeBeistellConfig,
  parsePathSegments,
  roundQty,
} from './bomParser';

export function createInitialRevisionState(): RevisionState {
  return {
    released: false,
    scheme: 'numeric',
    currentRevision: '',
    compareBaselineId: null,
    history: [],
  };
}

export function normalizeRevisionState(raw?: Partial<RevisionState> | null): RevisionState {
  if (!raw) return createInitialRevisionState();
  return {
    released: Boolean(raw.released),
    scheme: raw.scheme === 'alphabetic' ? 'alphabetic' : 'numeric',
    currentRevision: typeof raw.currentRevision === 'string' ? raw.currentRevision : '',
    compareBaselineId: typeof raw.compareBaselineId === 'string' ? raw.compareBaselineId : null,
    history: Array.isArray(raw.history) ? raw.history : [],
  };
}

export function getDefaultInitialRevision(scheme: RevisionScheme): string {
  return scheme === 'alphabetic' ? 'A' : '00';
}

/**
 * Increments a revision code according to the selected scheme.
 * - numeric: "00" -> "01", "01" -> "02", "09" -> "10", "99" -> "100"
 * - alphabetic: "A" -> "B", "Z" -> "AA", "AZ" -> "BA"
 */
export function getNextRevisionCode(current: string, scheme: RevisionScheme): string {
  const trimmed = current.trim().replace(/^rev[-_\s]*/i, '');

  if (scheme === 'numeric') {
    const match = trimmed.match(/(\d+)$/);
    if (!match) return '01';
    const digits = match[1];
    const prefix = trimmed.slice(0, trimmed.length - digits.length);
    const nextNum = parseInt(digits, 10) + 1;
    const width = Math.max(2, digits.length);
    return `${prefix}${String(nextNum).padStart(width, '0')}`;
  }

  // Alphabetic
  const upper = trimmed.toUpperCase();
  if (!upper || !/^[A-Z]+$/.test(upper)) {
    return 'A';
  }
  const chars = upper.split('');
  let i = chars.length - 1;
  while (i >= 0) {
    if (chars[i] !== 'Z') {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join('');
    }
    chars[i] = 'A';
    i--;
  }
  return 'A' + chars.join('');
}

/**
 * Formats a revision code as "Rev01" / "RevA" (avoiding double "RevRev").
 */
export function formatRevisionDisplay(revision: string): string {
  const trimmed = revision.trim();
  if (!trimmed) return '';
  if (/^rev/i.test(trimmed)) return trimmed;
  return `Rev${trimmed}`;
}

/**
 * Strips trailing revision letter(s) from leading article numbers in file names:
 * e.g. "78366A-Förderband mont (FB5)" -> "78366-Förderband_mont_FB5"
 */
export function cleanBaseExportName(rawTitle: string): string {
  const withoutExt = rawTitle.replace(/\.(xlsx?|csv)$/i, '').trim();
  const withoutLeadingRevLetter = withoutExt.replace(/^(\d+)[A-Za-z]+(?=[-_.\s]|$)/, '$1');
  return withoutLeadingRevLetter
    .replace(/[^a-zA-Z0-9äöüÄÖÜß-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/-_+/g, '-')
    .replace(/_+-/g, '-')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 80);
}

/**
 * Builds the standardized export filename:
 * - Removes revision letter from leading article number (78366A -> 78366)
 * - Shortens Lieferabstimmung_nach_Lieferanten -> Lieferabstimmung
 * - Appends "_Rev01" (or "_RevA", etc.) when a revision is released
 */
export function buildExportFileName(
  projectTitle: string,
  fallbackFileName: string,
  options: PdfExportOptions,
  revisionState: RevisionState,
  extension: 'pdf' | 'xlsx'
): string {
  const base = cleanBaseExportName(projectTitle || fallbackFileName) || 'Stueckliste';

  const isFastenerOnly =
    options.includeFastenersList &&
    !options.includeLieferabstimmung &&
    !options.includeAggregatedBeistell &&
    !options.includeByAssemblyBeistell &&
    !options.includeFullBomHighlighted;

  const isLieferabstimmungOnly =
    options.includeLieferabstimmung &&
    !options.includeAggregatedBeistell &&
    !options.includeByAssemblyBeistell &&
    !options.includeFastenersList &&
    !options.includeFullBomHighlighted;

  const reportSuffix = isLieferabstimmungOnly
    ? '_Lieferabstimmung'
    : isFastenerOnly
      ? '_Befestigungsmaterial_Schraubenliste'
      : !options.includeBuyerColumn
        ? '_Bandhersteller_Beistellteile'
        : '_Beistellteile_Lieferantenuebersicht';

  const revDisplay =
    revisionState.released && revisionState.currentRevision.trim()
      ? `_${formatRevisionDisplay(revisionState.currentRevision).replace(/[^a-zA-Z0-9_-]+/g, '')}`
      : '';

  return `${base}${reportSuffix}${revDisplay}.${extension}`;
}

/**
 * Creates a compact, JSON-serializable snapshot of the complete current BOM + configs.
 */
export function createRevisionSnapshot(
  bom: ParsedBom,
  includeDoc: boolean,
  beistellConfig: BeistellteilConfig,
  fastenerConfig: FastenerConfig
): RevisionSnapshot {
  const rows: CompactBomRow[] = bom.items.map((it) => {
    const row: CompactBomRow = {
      o: it.objekt,
      bn: it.bauteilnummer,
      q: it.anzahl,
      qr: it.anzahlRaw,
      b1: it.bezeichnung1,
      b2: it.bezeichnung2,
      d: it.beschreibung,
    };
    if (Object.keys(it.extraColumns).length > 0) {
      row.ex = { ...it.extraColumns };
    }
    return row;
  });

  return {
    fileName: bom.fileName,
    sheetName: bom.sheetName,
    extraHeaders: [...bom.extraHeaders],
    rows,
    includeDoc,
    beistellConfig: JSON.parse(JSON.stringify(beistellConfig)) as BeistellteilConfig,
    fastenerConfig: JSON.parse(JSON.stringify(fastenerConfig)) as FastenerConfig,
  };
}

/**
 * Reconstructs a full ParsedBom from a compact RevisionSnapshot so any export
 * template/level/filter can be diffed accurately against the baseline revision!
 */
export function reconstructBomFromSnapshot(snapshot: RevisionSnapshot): ParsedBom {
  const items: BomItem[] = [];
  const byId: Record<string, BomItem> = {};
  const idCounter: Record<string, number> = {};

  snapshot.rows.forEach((r, idx) => {
    let id = r.o;
    if (idCounter[id] !== undefined) {
      idCounter[id] += 1;
      id = `${r.o}#${idCounter[id]}`;
    } else {
      idCounter[id] = 0;
    }

    const segments = parsePathSegments(r.o);
    const depth = segments.length;
    const parentObj = depth > 1 ? r.o.split('.').slice(0, -1).join('.') : null;
    const topLevelId = r.o.split('.')[0];
    const doc = isDocNumber(r.bn);
    const hasArt = r.bn.trim().length > 0 && !doc;
    const extraColumns = r.ex ? { ...r.ex } : {};

    const item: BomItem = {
      id,
      objekt: r.o,
      pathSegments: segments,
      depth,
      parentId: parentObj,
      topLevelId,
      bauteilnummer: r.bn,
      anzahl: r.q,
      anzahlRaw: r.qr,
      totalAnzahl: r.q,
      bezeichnung1: r.b1,
      bezeichnung2: r.b2,
      beschreibung: r.d,
      extraColumns,
      isDoc: doc,
      hasArtikelnummer: hasArt,
      childrenIds: [],
      ancestorPathIds: [],
      ancestorPathLabels: [],
      searchText: [r.o, r.bn, r.b1, r.b2, r.d, ...Object.values(extraColumns)]
        .join(' ')
        .toLowerCase(),
      rowIndex: idx + 1,
    };

    items.push(item);
    byId[item.id] = item;
  });

  const rootIds: string[] = [];
  for (const item of items) {
    if (item.parentId && byId[item.parentId]) {
      byId[item.parentId].childrenIds.push(item.id);
    } else {
      item.parentId = null;
      rootIds.push(item.id);
    }
  }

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

  return {
    fileName: snapshot.fileName,
    sheetName: snapshot.sheetName,
    items,
    byId,
    rootIds,
    maxDepth,
    extraHeaders: snapshot.extraHeaders || [],
    stats: {
      totalRows: items.length,
      docRows,
      artikelRows,
      emptyPartNumberRows,
      uniquePartNumbers: uniqueParts.size,
      topLevelCount: rootIds.length,
    },
  };
}

export function getActiveBaselineEntry(revisionState: RevisionState): RevisionEntry | null {
  if (!revisionState.released || revisionState.history.length === 0) return null;
  if (revisionState.compareBaselineId) {
    const found = revisionState.history.find((h) => h.id === revisionState.compareBaselineId);
    if (found) return found;
  }
  return revisionState.history[revisionState.history.length - 1] ?? null;
}

// --- Token-level LCS diff for precise red substring highlighting ---

function tokenizeForDiff(text: string): string[] {
  // Split into words, numbers, punctuation, and whitespace/newlines while preserving every char
  const tokens: string[] = [];
  const regex = /(\r?\n|[ \t]+|[A-Za-z0-9äöüÄÖÜß]+|[^A-Za-z0-9äöüÄÖÜß\s]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    tokens.push(match[0]);
  }
  return tokens;
}

function mergeSegments(raw: DiffSegment[]): DiffSegment[] {
  const merged: DiffSegment[] = [];
  for (const seg of raw) {
    if (!seg.text) continue;
    const last = merged[merged.length - 1];
    if (last && last.changed === seg.changed) {
      last.text += seg.text;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Computes exact unchanged vs changed segments of `newText` relative to `oldText`.
 * Only the genuinely modified text parts get `changed: true` (rendered in red).
 */
export function computeTextDiffSegments(
  oldText: string | undefined,
  newText: string,
  treatWholeValueAsAtomic = false
): DiffSegment[] {
  if (!newText) return [];
  if (oldText === undefined) {
    return [{ text: newText, changed: true }];
  }
  if (oldText === newText) {
    return [{ text: newText, changed: false }];
  }
  if (treatWholeValueAsAtomic || /^-?\d+([.,]\d+)?$/.test(newText.trim())) {
    return [{ text: newText, changed: true }];
  }

  const oldTokens = tokenizeForDiff(oldText);
  const newTokens = tokenizeForDiff(newText);

  // Guard against extreme token sizes (fall back to whole-cell change)
  if (oldTokens.length * newTokens.length > 60000) {
    return [{ text: newText, changed: true }];
  }

  const m = oldTokens.length;
  const n = newTokens.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    const row = dp[i];
    const nextRow = dp[i + 1];
    const ot = oldTokens[i];
    for (let j = n - 1; j >= 0; j--) {
      if (ot === newTokens[j]) {
        row[j] = nextRow[j + 1] + 1;
      } else {
        row[j] = nextRow[j] >= row[j + 1] ? nextRow[j] : row[j + 1];
      }
    }
  }

  const rawSegments: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (oldTokens[i] === newTokens[j]) {
      rawSegments.push({ text: newTokens[j], changed: false });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      i++;
    } else {
      rawSegments.push({ text: newTokens[j], changed: true });
      j++;
    }
  }
  while (j < n) {
    rawSegments.push({ text: newTokens[j], changed: true });
    j++;
  }

  return mergeSegments(rawSegments);
}

/**
 * Compares an array of table rows (keyed by stable business key) against baseline rows.
 * `ignoreColIndices` (e.g. sequential "#" column) are skipped when checking for changes.
 * `atomicColIndices` (e.g. Bauteilnr., numbers) highlight the entire cell value when changed.
 */
export function computeTableRowsDiff(
  baselineMap: Map<string, string[]> | null,
  currentRows: { key: string; cells: string[] }[],
  ignoreColIndices: Set<number> = new Set(),
  atomicColIndices: Set<number> = new Set()
): RowDiffInfo[] {
  if (!baselineMap) {
    return currentRows.map((row) => ({
      status: 'unchanged',
      rowChanged: false,
      cells: row.cells.map((txt) => ({
        changed: false,
        allChanged: false,
        segments: txt ? [{ text: txt, changed: false }] : [],
      })),
    }));
  }

  return currentRows.map((row) => {
    const baseCells = baselineMap.get(row.key);
    if (!baseCells) {
      return {
        status: 'added',
        rowChanged: true,
        cells: row.cells.map((txt, colIdx) => {
          const isIgnored = ignoreColIndices.has(colIdx);
          return {
            changed: !isIgnored && txt.length > 0,
            allChanged: !isIgnored && txt.length > 0,
            segments: txt ? [{ text: txt, changed: !isIgnored }] : [],
          };
        }),
      };
    }

    let anyColChanged = false;
    const cellDiffs = row.cells.map((txt, colIdx) => {
      if (ignoreColIndices.has(colIdx)) {
        return {
          changed: false,
          allChanged: false,
          segments: txt ? [{ text: txt, changed: false }] : [],
        };
      }
      const oldTxt = baseCells[colIdx] ?? '';
      if (oldTxt === txt) {
        return {
          changed: false,
          allChanged: false,
          segments: txt ? [{ text: txt, changed: false }] : [],
        };
      }
      anyColChanged = true;
      const segments = computeTextDiffSegments(oldTxt, txt, atomicColIndices.has(colIdx));
      const allChanged = segments.length > 0 && segments.every((s) => s.changed);
      return {
        changed: true,
        allChanged,
        segments,
      };
    });

    return {
      status: anyColChanged ? 'modified' : 'unchanged',
      rowChanged: anyColChanged,
      cells: cellDiffs,
    };
  });
}

export interface RevisionChangeSummaryItem {
  id: string;
  objekt: string;
  bauteilnummer: string;
  bezeichnung1: string;
  type: 'added' | 'modified' | 'removed';
  changedFields: { field: string; oldVal: string; newVal: string }[];
}

export interface RevisionChangeSummary {
  totalChanged: number;
  addedCount: number;
  modifiedCount: number;
  removedCount: number;
  items: RevisionChangeSummaryItem[];
}

/**
 * Computes a live summary of all changes between the active comparison baseline and current working state.
 */
export function computeLiveRevisionSummary(
  currentBom: ParsedBom,
  currentIncludeDoc: boolean,
  currentBeistellConfig: BeistellteilConfig,
  baselineSnapshot: RevisionSnapshot | null
): RevisionChangeSummary {
  if (!baselineSnapshot) {
    return { totalChanged: 0, addedCount: 0, modifiedCount: 0, removedCount: 0, items: [] };
  }

  const baseBom = reconstructBomFromSnapshot(baselineSnapshot);
  const baseCfg = normalizeBeistellConfig(baselineSnapshot.beistellConfig);
  const baseIncludeDoc = baselineSnapshot.includeDoc;

  const describeItem = (
    item: BomItem,
    bom: ParsedBom,
    cfg: BeistellteilConfig,
    incDoc: boolean
  ) => {
    const isB = isEffectiveBeistellteil(item, bom, cfg, incDoc);
    const isPhantom = isB && isItemPhantomAssembly(item, cfg);
    const buyer = isB ? getBuyerById(cfg, getItemBuyerId(item, cfg))?.name ?? '' : '';
    const cat = isB ? getCategoryById(cfg, getItemCategoryId(item, cfg))?.name ?? '' : '';
    const note = isB ? getBeistellteilNote(item, cfg) : '';
    return {
      Bauteilnummer: item.bauteilnummer,
      Anzahl: String(item.anzahl),
      Gesamtmenge: String(item.totalAnzahl),
      'Bezeichnung 1': item.bezeichnung1,
      'Bezeichnung 2': item.bezeichnung2,
      Beschreibung: item.beschreibung,
      Beistellteil: isPhantom ? 'Phantom-BG' : isB ? 'Ja' : 'Nein',
      Einkäufer: buyer,
      Kategorie: cat,
      Hinweis: note,
    };
  };

  const baseMap = new Map<string, { item: BomItem; fields: Record<string, string> }>();
  for (const it of baseBom.items) {
    if (!baseIncludeDoc && it.isDoc) continue;
    baseMap.set(it.id, { item: it, fields: describeItem(it, baseBom, baseCfg, baseIncludeDoc) });
  }

  const currMap = new Map<string, { item: BomItem; fields: Record<string, string> }>();
  for (const it of currentBom.items) {
    if (!currentIncludeDoc && it.isDoc) continue;
    currMap.set(it.id, {
      item: it,
      fields: describeItem(it, currentBom, currentBeistellConfig, currentIncludeDoc),
    });
  }

  const summaryItems: RevisionChangeSummaryItem[] = [];
  let addedCount = 0;
  let modifiedCount = 0;
  let removedCount = 0;

  for (const [id, curr] of currMap.entries()) {
    const base = baseMap.get(id);
    if (!base) {
      addedCount++;
      summaryItems.push({
        id,
        objekt: curr.item.objekt,
        bauteilnummer: curr.item.bauteilnummer,
        bezeichnung1: curr.item.bezeichnung1,
        type: 'added',
        changedFields: [],
      });
    } else {
      const changedFields: { field: string; oldVal: string; newVal: string }[] = [];
      for (const field of Object.keys(curr.fields)) {
        const ov = base.fields[field] ?? '';
        const nv = curr.fields[field] ?? '';
        if (ov !== nv) {
          changedFields.push({ field, oldVal: ov, newVal: nv });
        }
      }
      if (changedFields.length > 0) {
        modifiedCount++;
        summaryItems.push({
          id,
          objekt: curr.item.objekt,
          bauteilnummer: curr.item.bauteilnummer,
          bezeichnung1: curr.item.bezeichnung1,
          type: 'modified',
          changedFields,
        });
      }
    }
  }

  for (const [id, base] of baseMap.entries()) {
    if (!currMap.has(id)) {
      removedCount++;
      summaryItems.push({
        id,
        objekt: base.item.objekt,
        bauteilnummer: base.item.bauteilnummer,
        bezeichnung1: base.item.bezeichnung1,
        type: 'removed',
        changedFields: [],
      });
    }
  }

  return {
    totalChanged: addedCount + modifiedCount + removedCount,
    addedCount,
    modifiedCount,
    removedCount,
    items: summaryItems,
  };
}
