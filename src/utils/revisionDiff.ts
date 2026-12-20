import type {
  BeistellteilConfig,
  BomEdits,
  BomItem,
  CompactBomRow,
  DiffSegment,
  FastenerConfig,
  LieferabstimmungItem,
  LieferabstimmungSupplierGroup,
  ParsedBom,
  PdfExportOptions,
  RevisionEntry,
  RevisionScheme,
  RevisionSnapshot,
  RevisionState,
  RowDiffInfo,
  SortMode,
  SupplierLieferNumbering,
} from '../types/bom';
import {
  UNASSIGNED_BUYER_ID,
  buildLieferabstimmungGroups,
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
    lieferNumbering: {},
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
    lieferNumbering:
      raw.lieferNumbering && typeof raw.lieferNumbering === 'object' ? raw.lieferNumbering : {},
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
 * Creates a compact, JSON-serializable snapshot of the complete current ACTIVE BOM + configs.
 * Items marked `removalStatus === 'strikethrough'` are intentionally omitted so the NEXT
 * revision recognizes them as already removed and omits them while preserving numbering gaps.
 */
export function createRevisionSnapshot(
  bom: ParsedBom,
  includeDoc: boolean,
  beistellConfig: BeistellteilConfig,
  fastenerConfig: FastenerConfig,
  bomEdits?: BomEdits
): RevisionSnapshot {
  const rows: CompactBomRow[] = bom.items
    .filter((it) => it.removalStatus !== 'strikethrough')
    .map((it) => {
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
    bomEdits: bomEdits ? (JSON.parse(JSON.stringify(bomEdits)) as BomEdits) : undefined,
  };
}

/**
 * Extracts the set of active item IDs stored in a RevisionSnapshot (using the same duplicate-ID logic
 * as `reconstructBomFromSnapshot`). Used to determine which removed items should appear struck-through
 * in the current revision vs. completely omitted in subsequent revisions.
 */
export function getSnapshotActiveItemIds(snapshot: RevisionSnapshot | null): Set<string> | null {
  if (!snapshot) return null;
  const ids = new Set<string>();
  const idCounter: Record<string, number> = {};
  for (const r of snapshot.rows) {
    let id = r.o;
    if (idCounter[id] !== undefined) {
      idCounter[id] += 1;
      id = `${r.o}#${idCounter[id]}`;
    } else {
      idCounter[id] = 0;
    }
    ids.add(id);
  }
  return ids;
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

/**
 * Compares two revision codes (numeric: 00 < 01 < 02 < 10; alphabetic: A < B < ... < Z < AA).
 */
export function compareRevisionCodes(aRaw: string, bRaw: string): number {
  const a = aRaw.trim().replace(/^rev[-_\s]*/i, '');
  const b = bRaw.trim().replace(/^rev[-_\s]*/i, '');
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
    return parseInt(a, 10) - parseInt(b, 10);
  }
  const aUp = a.toUpperCase();
  const bUp = b.toUpperCase();
  if (/^[A-Z]+$/.test(aUp) && /^[A-Z]+$/.test(bUp)) {
    if (aUp.length !== bUp.length) return aUp.length - bUp.length;
    return aUp < bUp ? -1 : aUp > bUp ? 1 : 0;
  }
  return a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' });
}

/**
 * Finds the next-lower revision entry ("letztniedrigere Revision") in `history` relative to `currentRevision`.
 * Falls back to the latest history entry if no strictly lower revision exists (e.g. on Erstausgabe Rev00).
 */
export function findNextLowerRevisionEntry(
  history: RevisionEntry[],
  currentRevision: string
): RevisionEntry | null {
  if (history.length === 0) return null;
  const trimmedCurrent = currentRevision.trim();
  if (!trimmedCurrent) {
    return history[history.length - 1] ?? null;
  }

  let bestLower: RevisionEntry | null = null;
  for (const entry of history) {
    if (compareRevisionCodes(entry.revision, trimmedCurrent) < 0) {
      if (
        !bestLower ||
        compareRevisionCodes(entry.revision, bestLower.revision) >= 0
      ) {
        bestLower = entry;
      }
    }
  }
  if (bestLower) return bestLower;

  // Fallback when no strictly lower entry exists (e.g. Rev00): prefer the latest history entry
  return history[history.length - 1] ?? null;
}

export function getActiveBaselineEntry(revisionState: RevisionState): RevisionEntry | null {
  if (!revisionState.released || revisionState.history.length === 0) return null;
  if (revisionState.compareBaselineId) {
    const found = revisionState.history.find((h) => h.id === revisionState.compareBaselineId);
    if (found) return found;
  }
  return findNextLowerRevisionEntry(revisionState.history, revisionState.currentRevision);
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
  currentRows: { key: string; cells: string[]; forceRemoved?: boolean; forceAdded?: boolean }[],
  ignoreColIndices: Set<number> = new Set(),
  atomicColIndices: Set<number> = new Set(),
  highlightAllColsOnAdded = false
): RowDiffInfo[] {
  if (!baselineMap) {
    return currentRows.map((row) => {
      if (row.forceRemoved) {
        return {
          status: 'removed',
          rowChanged: true,
          strikethrough: true,
          cells: row.cells.map((txt) => ({
            changed: txt.length > 0,
            allChanged: txt.length > 0,
            segments: txt ? [{ text: txt, changed: true }] : [],
          })),
        };
      }
      return {
        status: 'unchanged',
        rowChanged: false,
        cells: row.cells.map((txt) => ({
          changed: false,
          allChanged: false,
          segments: txt ? [{ text: txt, changed: false }] : [],
        })),
      };
    });
  }

  return currentRows.map((row) => {
    if (row.forceRemoved) {
      return {
        status: 'removed',
        rowChanged: true,
        strikethrough: true,
        cells: row.cells.map((txt) => ({
          changed: txt.length > 0,
          allChanged: txt.length > 0,
          segments: txt ? [{ text: txt, changed: true }] : [],
        })),
      };
    }

    const baseCells = row.forceAdded ? undefined : baselineMap.get(row.key);
    if (!baseCells) {
      return {
        status: 'added',
        rowChanged: true,
        cells: row.cells.map((txt, colIdx) => {
          const isIgnored = !highlightAllColsOnAdded && ignoreColIndices.has(colIdx);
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

// --- Stable Lieferabstimmung Numbering & Two-Stage Removal ---

/**
 * Updates (monotonically extends) the per-supplier stable position numbering registry
 * whenever Erstausgabe is released or a revision is bumped/frozen.
 *
 * Rules:
 * - Existing active parts at a supplier keep their exact `posNumber`.
 * - Parts that disappeared from a supplier are marked `active: false`; their `posNumber`
 *   stays permanently reserved so subsequent revisions skip that number cleanly.
 * - Any newly added / transferred part is strictly appended at the end (`nextPos++`).
 */
export function updateLieferNumberingRegistry(
  existingRegistry: Record<string, SupplierLieferNumbering> | undefined,
  bom: ParsedBom,
  beistellConfig: BeistellteilConfig,
  includeDoc: boolean,
  sortMode: SortMode = 'category_asc',
  explodeAssemblies = false
): Record<string, SupplierLieferNumbering> {
  const nextRegistry: Record<string, SupplierLieferNumbering> = {};
  if (existingRegistry) {
    for (const [k, v] of Object.entries(existingRegistry)) {
      nextRegistry[k] = {
        nextPos: v.nextPos,
        entries: v.entries.map((e) => ({ ...e })),
      };
    }
  }

  const groups = buildLieferabstimmungGroups(
    bom,
    beistellConfig,
    includeDoc,
    sortMode,
    explodeAssemblies,
    null,
    null
  );

  const activeKeysBySupplier = new Map<string, Set<string>>();
  for (const g of groups) {
    const supplierKey = g.buyerId ?? UNASSIGNED_BUYER_ID;
    const activeSet = new Set(g.items.map((it) => it.key));
    activeKeysBySupplier.set(supplierKey, activeSet);

    let reg = nextRegistry[supplierKey];
    if (!reg) {
      reg = { nextPos: 1, entries: [] };
      nextRegistry[supplierKey] = reg;
    }

    // Mark slots no longer present at this supplier as inactive (number stays reserved!)
    for (const entry of reg.entries) {
      if (entry.active !== false && !activeSet.has(entry.partKey)) {
        entry.active = false;
      }
    }

    // Append any new/transferred items strictly at the bottom with the next free number
    for (const item of g.items) {
      const hasActiveSlot = reg.entries.some(
        (e) => e.partKey === item.key && e.active !== false
      );
      if (!hasActiveSlot) {
        reg.entries.push({
          posNumber: reg.nextPos,
          partKey: item.key,
          active: true,
        });
        reg.nextPos += 1;
      }
    }
  }

  // Suppliers that lost all items: mark all their slots inactive
  for (const [supplierKey, reg] of Object.entries(nextRegistry)) {
    if (!activeKeysBySupplier.has(supplierKey)) {
      for (const entry of reg.entries) {
        entry.active = false;
      }
    }
  }

  return nextRegistry;
}

export interface RevisionAwareLieferRow {
  posNumber: number;
  status: 'unchanged' | 'added' | 'modified' | 'removed';
  /** Active current item (for active rows) or baseline item (for struck-through removed rows) */
  item: LieferabstimmungItem;
  /** Matching baseline item at this same supplier (null if newly added/transferred here) */
  baselineItem: LieferabstimmungItem | null;
}

export interface RevisionAwareLieferSupplierGroup {
  buyerId: string | null;
  supplierKey: string;
  buyerName: string;
  buyerColor: string;
  buyerDescription?: string;
  rows: RevisionAwareLieferRow[];
  /** Sum of ACTIVE (non-removed) pieces only */
  totalPieces: number;
  /** Count of ACTIVE (non-removed) unique articles only */
  uniquePartsCount: number;
  categorySummary: { categoryName: string; count: number; pieces: number }[];
}

/**
 * Builds the revision-aware Lieferabstimmung per supplier:
 * - Before release (draft): normal sorted numbering 1..N.
 * - After release:
 *   1. Every supplier preserves its original permanent `posNumber`s from `revisionState.lieferNumbering`
 *      (seeded automatically from the baseline/first revision if not yet initialized).
 *   2. A part moved away from / removed from a supplier that WAS present in the comparison baseline
 *      remains at its ORIGINAL position with `status: 'removed'` (yellow row, red strikethrough text),
 *      excluded from active piece totals.
 *   3. In the NEXT revision (when it is no longer in the comparison baseline), the row is completely
 *      omitted while its `posNumber` is permanently skipped so all remaining positions keep their exact numbers!
 *   4. A part newly added or transferred TO a supplier is strictly appended at the bottom (`nextPos`)
 *      with `status: 'added'` (yellow row, entire text bold red).
 */
export function buildRevisionAwareLieferabstimmung(
  currentGroups: LieferabstimmungSupplierGroup[],
  baselineGroups: LieferabstimmungSupplierGroup[] | null,
  revisionState: RevisionState
): RevisionAwareLieferSupplierGroup[] {
  const registry = revisionState.lieferNumbering ?? {};

  // Draft mode (not released): use any manually customized supplier numbering if present, otherwise standard sequential 1..N
  if (!revisionState.released) {
    return currentGroups.map((g) => {
      const supplierKey = g.buyerId ?? UNASSIGNED_BUYER_ID;
      const savedReg = registry[supplierKey];

      if (!savedReg || savedReg.entries.length === 0) {
        return {
          buyerId: g.buyerId,
          supplierKey,
          buyerName: g.buyerName,
          buyerColor: g.buyerColor,
          buyerDescription: g.buyerDescription,
          rows: g.items.map((item, idx) => ({
            posNumber: idx + 1,
            status: 'unchanged',
            item,
            baselineItem: null,
          })),
          totalPieces: g.totalPieces,
          uniquePartsCount: g.uniquePartsCount,
          categorySummary: g.categorySummary,
        };
      }

      const activeSlotByKey = new Map<string, number>();
      let nextPos = Math.max(savedReg.nextPos, 1);
      for (const entry of savedReg.entries) {
        if (entry.posNumber >= nextPos) nextPos = entry.posNumber + 1;
        if (entry.active !== false) {
          activeSlotByKey.set(entry.partKey, entry.posNumber);
        }
      }

      const rows: RevisionAwareLieferRow[] = g.items.map((item) => {
        const assigned = activeSlotByKey.get(item.key);
        const posNumber = assigned !== undefined ? assigned : nextPos++;
        return {
          posNumber,
          status: 'unchanged',
          item,
          baselineItem: null,
        };
      });
      rows.sort((a, b) => a.posNumber - b.posNumber);

      return {
        buyerId: g.buyerId,
        supplierKey,
        buyerName: g.buyerName,
        buyerColor: g.buyerColor,
        buyerDescription: g.buyerDescription,
        rows,
        totalPieces: g.totalPieces,
        uniquePartsCount: g.uniquePartsCount,
        categorySummary: g.categorySummary,
      };
    });
  }

  const currBySupplier = new Map<string, LieferabstimmungSupplierGroup>();
  for (const g of currentGroups) {
    currBySupplier.set(g.buyerId ?? UNASSIGNED_BUYER_ID, g);
  }

  const baseBySupplier = new Map<string, LieferabstimmungSupplierGroup>();
  if (baselineGroups) {
    for (const g of baselineGroups) {
      baseBySupplier.set(g.buyerId ?? UNASSIGNED_BUYER_ID, g);
    }
  }

  // Preserve supplier ordering: all current suppliers first, then any baseline-only supplier that lost all items in this revision
  const orderedSupplierKeys: string[] = [];
  for (const g of currentGroups) {
    const sk = g.buyerId ?? UNASSIGNED_BUYER_ID;
    if (!orderedSupplierKeys.includes(sk)) orderedSupplierKeys.push(sk);
  }
  if (baselineGroups) {
    for (const g of baselineGroups) {
      const sk = g.buyerId ?? UNASSIGNED_BUYER_ID;
      if (!orderedSupplierKeys.includes(sk)) orderedSupplierKeys.push(sk);
    }
  }

  const result: RevisionAwareLieferSupplierGroup[] = [];

  for (const supplierKey of orderedSupplierKeys) {
    const currGroup = currBySupplier.get(supplierKey) ?? null;
    const baseGroup = baseBySupplier.get(supplierKey) ?? null;
    const metaGroup = currGroup ?? baseGroup!;

    const currItemsMap = new Map<string, LieferabstimmungItem>();
    if (currGroup) {
      for (const it of currGroup.items) currItemsMap.set(it.key, it);
    }

    const baseItemsMap = new Map<string, LieferabstimmungItem>();
    if (baseGroup) {
      for (const it of baseGroup.items) baseItemsMap.set(it.key, it);
    }

    // Build working slot lookup from persisted registry:
    // - activeSlotByKey: slots currently active (or seeded) -> used for active items
    // - latestSlotByKey: latest slot including inactive -> used to render baseline-removed items at their original position
    const savedReg = registry[supplierKey];
    const activeSlotByKey = new Map<string, number>();
    const latestSlotByKey = new Map<string, number>();
    let nextPos = 1;

    if (savedReg && savedReg.entries.length > 0) {
      nextPos = Math.max(savedReg.nextPos, 1);
      for (const entry of savedReg.entries) {
        if (entry.posNumber >= nextPos) nextPos = entry.posNumber + 1;
        latestSlotByKey.set(entry.partKey, entry.posNumber);
        if (entry.active !== false) {
          activeSlotByKey.set(entry.partKey, entry.posNumber);
        }
      }
      if (baseGroup) {
        for (const bIt of baseGroup.items) {
          if (!latestSlotByKey.has(bIt.key)) {
            const p = nextPos++;
            latestSlotByKey.set(bIt.key, p);
            activeSlotByKey.set(bIt.key, p);
          }
        }
      }
    } else if (baseGroup) {
      for (const bIt of baseGroup.items) {
        const p = nextPos++;
        latestSlotByKey.set(bIt.key, p);
        activeSlotByKey.set(bIt.key, p);
      }
    }

    const rows: RevisionAwareLieferRow[] = [];
    const placedKeys = new Set<string>();

    // 1. Place all items that have an existing registered slot:
    //    - Active in both curr & base -> keeps its exact slot
    //    - Removed since base (!curr && base) -> stays at its original slot (latestSlotByKey), marked 'removed' (strikethrough)
    //    - Newly added & already registered as active (Workflow A bump) -> keeps its appended active slot, marked 'added'
    const candidateKeys = new Set<string>([
      ...activeSlotByKey.keys(),
      ...baseItemsMap.keys(),
    ]);
    const existingCandidates: { key: string; posNumber: number; kind: 'both' | 'removed' | 'added' }[] = [];

    for (const key of candidateKeys) {
      const inCurr = currItemsMap.has(key);
      const inBase = baseItemsMap.has(key);
      if (inCurr && inBase) {
        const pos = activeSlotByKey.get(key) ?? latestSlotByKey.get(key);
        if (pos !== undefined) existingCandidates.push({ key, posNumber: pos, kind: 'both' });
      } else if (!inCurr && inBase) {
        const pos = latestSlotByKey.get(key);
        if (pos !== undefined) existingCandidates.push({ key, posNumber: pos, kind: 'removed' });
      } else if (inCurr && !inBase) {
        const pos = activeSlotByKey.get(key);
        if (pos !== undefined) existingCandidates.push({ key, posNumber: pos, kind: 'added' });
      }
    }
    existingCandidates.sort((a, b) => a.posNumber - b.posNumber);

    for (const { key, posNumber, kind } of existingCandidates) {
      if (kind === 'both') {
        rows.push({
          posNumber,
          status: 'unchanged',
          item: currItemsMap.get(key)!,
          baselineItem: baseItemsMap.get(key)!,
        });
      } else if (kind === 'removed') {
        const baseIt = baseItemsMap.get(key)!;
        rows.push({
          posNumber,
          status: 'removed',
          item: baseIt,
          baselineItem: baseIt,
        });
      } else {
        rows.push({
          posNumber,
          status: 'added',
          item: currItemsMap.get(key)!,
          baselineItem: null,
        });
      }
      placedKeys.add(key);
    }

    // 2. Append any brand-new / newly-transferred items strictly at the bottom (nextPos++)
    if (currGroup) {
      for (const currIt of currGroup.items) {
        if (placedKeys.has(currIt.key)) continue;
        rows.push({
          posNumber: nextPos++,
          status: 'added',
          item: currIt,
          baselineItem: null,
        });
        placedKeys.add(currIt.key);
      }
    }

    // Ensure final rows are strictly ordered by posNumber (so appended items are guaranteed at the bottom!)
    rows.sort((a, b) => a.posNumber - b.posNumber);

    if (rows.length === 0) continue;

    result.push({
      buyerId: metaGroup.buyerId,
      supplierKey,
      buyerName: metaGroup.buyerName,
      buyerColor: metaGroup.buyerColor,
      buyerDescription: metaGroup.buyerDescription,
      rows,
      totalPieces: currGroup ? currGroup.totalPieces : 0,
      uniquePartsCount: currGroup ? currGroup.uniquePartsCount : 0,
      categorySummary: currGroup ? currGroup.categorySummary : [],
    });
  }

  return result;
}

/**
 * Updates the internal Lieferabstimmung position number for a single `(supplierKey, partKey)`
 * in `revisionState.lieferNumbering` (e.g. to harmonize a master file with manually edited Excel lists).
 *
 * - Seeds all currently visible rows for `supplierKey` at their displayed `posNumber`s first so no
 *   other row shifts unexpectedly.
 * - Preserves historical inactive slots (gaps from previous revisions).
 * - Does NOT touch revision snapshots or BOM fields, so internal Pos. corrections NEVER appear red/yellow
 *   in revision diffs (UI, PDF, or Excel).
 */
export function setManualLieferPosNumber(
  revisionState: RevisionState,
  currentLieferGroups: LieferabstimmungSupplierGroup[],
  baselineLieferGroups: LieferabstimmungSupplierGroup[] | null,
  supplierKey: string,
  partKey: string,
  newPosNumber: number
): RevisionState {
  const cleanPos = Math.floor(newPosNumber);
  if (!Number.isFinite(cleanPos) || cleanPos < 1) {
    return revisionState;
  }

  const resolvedGroups = buildRevisionAwareLieferabstimmung(
    currentLieferGroups,
    baselineLieferGroups,
    revisionState
  );
  const resolvedGroup = resolvedGroups.find((g) => g.supplierKey === supplierKey);

  const prevReg = revisionState.lieferNumbering?.[supplierKey];
  const entries = prevReg ? prevReg.entries.map((e) => ({ ...e })) : [];

  // Ensure every currently resolved row at this supplier is anchored at its displayed posNumber
  if (resolvedGroup) {
    for (const row of resolvedGroup.rows) {
      const hasEntry = entries.some((e) =>
        row.status === 'removed'
          ? e.partKey === row.item.key
          : e.partKey === row.item.key && e.active !== false
      );
      if (!hasEntry) {
        entries.push({
          posNumber: row.posNumber,
          partKey: row.item.key,
          active: row.status !== 'removed',
        });
      }
    }
  }

  // Update the active entry for `partKey` (or fallback to its latest entry / append if missing)
  let updated = false;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].partKey === partKey && entries[i].active !== false) {
      entries[i].posNumber = cleanPos;
      updated = true;
      break;
    }
  }
  if (!updated) {
    for (let i = entries.length - 1; i >= 0; i--) {
      if (entries[i].partKey === partKey) {
        entries[i].posNumber = cleanPos;
        entries[i].active = true;
        updated = true;
        break;
      }
    }
  }
  if (!updated) {
    entries.push({ posNumber: cleanPos, partKey, active: true });
  }

  let maxPos = 0;
  for (const e of entries) {
    if (e.posNumber > maxPos) maxPos = e.posNumber;
  }

  const nextRegistry: Record<string, SupplierLieferNumbering> = {
    ...(revisionState.lieferNumbering ?? {}),
    [supplierKey]: {
      nextPos: Math.max(1, maxPos + 1),
      entries,
    },
  };

  return {
    ...revisionState,
    lieferNumbering: nextRegistry,
  };
}

/**
 * Counts how often each `posNumber` appears in a supplier's resolved Lieferabstimmung rows
 * (checking ALL active + struck-through rows of that supplier to catch any collision).
 * Returns a Map containing only duplicate numbers (count > 1) -> count.
 */
export function getDuplicateLieferPosCounts(
  rows: RevisionAwareLieferRow[]
): Map<number, number> {
  const counts = new Map<number, number>();
  for (const r of rows) {
    counts.set(r.posNumber, (counts.get(r.posNumber) ?? 0) + 1);
  }
  const duplicates = new Map<number, number>();
  for (const [pos, cnt] of counts.entries()) {
    if (cnt > 1) duplicates.set(pos, cnt);
  }
  return duplicates;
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

export interface BaselineSummaryRow {
  objekt: string;
  bauteilnummer: string;
  bezeichnung1: string;
  fields: Record<string, string>;
}

/**
 * Fast O(N) extraction of comparable item fields using Set/Map lookups and a single top-down walk
 * (avoids repeated O(depth) ancestor walks and O(M) array scans per item).
 */
function buildBomSummaryMapFast(
  bom: ParsedBom,
  cfg: BeistellteilConfig,
  includeDoc: boolean
): Map<string, BaselineSummaryRow> {
  const suppliedPartSet = new Set(cfg.suppliedPartNumbers);
  const suppliedPosSet = new Set(cfg.suppliedPositions);
  const excludedPosSet = new Set(cfg.excludedPositions);
  const phantomPartSet = new Set(cfg.phantomPartNumbers);
  const buyerNameById = new Map<string, string>();
  for (const b of cfg.buyers) buyerNameById.set(b.id, b.name);
  const catNameById = new Map<string, string>();
  for (const c of cfg.categories) catNameById.set(c.id, c.name);
  const allowDouble = Boolean(cfg.allowDoubleCounting);

  const map = new Map<string, BaselineSummaryRow>();

  const walk = (id: string, coveredBySealedBeistell: boolean) => {
    const it = bom.byId[id];
    if (!it) return;

    const isActive = it.removalStatus !== 'strikethrough';
    const visibleByDoc = includeDoc || !it.isDoc;

    let sealsChildren = coveredBySealedBeistell;

    if (isActive && visibleByDoc) {
      const directlyMarked =
        it.totalAnzahl > 0 &&
        !excludedPosSet.has(it.id) &&
        (suppliedPosSet.has(it.id) ||
          (it.bauteilnummer.length > 0 && suppliedPartSet.has(it.bauteilnummer)));

      const isB = directlyMarked && (allowDouble || !coveredBySealedBeistell);
      const hasVisChildren = it.childrenIds.some((cid) => {
        const c = bom.byId[cid];
        return c && c.removalStatus !== 'strikethrough' && c.totalAnzahl > 0 && (includeDoc || !c.isDoc);
      });
      const isPhantom =
        isB && hasVisChildren && it.bauteilnummer.length > 0 && phantomPartSet.has(it.bauteilnummer);

      let buyer = '';
      let cat = '';
      let note = '';
      if (isB) {
        const bId =
          cfg.buyerAssignments[it.id] ||
          (it.bauteilnummer ? cfg.buyerAssignments[it.bauteilnummer] : '') ||
          '';
        buyer = bId ? buyerNameById.get(bId) ?? '' : '';
        const cId =
          cfg.categoryAssignments[it.id] ||
          (it.bauteilnummer ? cfg.categoryAssignments[it.bauteilnummer] : '') ||
          '';
        cat = cId ? catNameById.get(cId) ?? '' : '';
        note =
          cfg.notes[it.id] || (it.bauteilnummer ? cfg.notes[it.bauteilnummer] : '') || '';
      }

      map.set(it.id, {
        objekt: it.objekt,
        bauteilnummer: it.bauteilnummer,
        bezeichnung1: it.bezeichnung1,
        fields: {
          Bauteilnummer: it.bauteilnummer,
          Anzahl: String(it.anzahl),
          Gesamtmenge: String(it.totalAnzahl),
          'Bezeichnung 1': it.bezeichnung1,
          'Bezeichnung 2': it.bezeichnung2,
          Beschreibung: it.beschreibung,
          Beistellteil: isPhantom ? 'Phantom-BG' : isB ? 'Ja' : 'Nein',
          Einkäufer: buyer,
          Kategorie: cat,
          Hinweis: note,
        },
      });

      if (!allowDouble && isB && !isPhantom) {
        sealsChildren = true;
      }
    }

    for (const cid of it.childrenIds) {
      walk(cid, sealsChildren);
    }
  };

  for (const rid of bom.rootIds) {
    walk(rid, false);
  }

  return map;
}

/**
 * Reconstructs & caches the baseline summary map ONCE per baseline snapshot
 * (so live UI edits never pay the cost of `reconstructBomFromSnapshot` on every click!).
 */
export function buildBaselineSummaryMap(
  baselineSnapshot: RevisionSnapshot | null
): Map<string, BaselineSummaryRow> | null {
  if (!baselineSnapshot) return null;
  const baseBom = reconstructBomFromSnapshot(baselineSnapshot);
  const baseCfg = normalizeBeistellConfig(baselineSnapshot.beistellConfig);
  return buildBomSummaryMapFast(baseBom, baseCfg, baselineSnapshot.includeDoc);
}

/**
 * Computes a live revision summary using a pre-memoized baseline map (runs in ~1 ms).
 */
export function computeLiveRevisionSummaryFromMap(
  currentBom: ParsedBom,
  currentIncludeDoc: boolean,
  currentBeistellConfig: BeistellteilConfig,
  baseMap: Map<string, BaselineSummaryRow> | null
): RevisionChangeSummary {
  if (!baseMap) {
    return { totalChanged: 0, addedCount: 0, modifiedCount: 0, removedCount: 0, items: [] };
  }

  const currMap = buildBomSummaryMapFast(currentBom, currentBeistellConfig, currentIncludeDoc);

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
        objekt: curr.objekt,
        bauteilnummer: curr.bauteilnummer,
        bezeichnung1: curr.bezeichnung1,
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
          objekt: curr.objekt,
          bauteilnummer: curr.bauteilnummer,
          bezeichnung1: curr.bezeichnung1,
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
        objekt: base.objekt,
        bauteilnummer: base.bauteilnummer,
        bezeichnung1: base.bezeichnung1,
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
  const baseMap = buildBaselineSummaryMap(baselineSnapshot);
  return computeLiveRevisionSummaryFromMap(
    currentBom,
    currentIncludeDoc,
    currentBeistellConfig,
    baseMap
  );
}
