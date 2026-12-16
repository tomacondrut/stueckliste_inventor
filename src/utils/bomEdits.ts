import type { AddedBomItemSpec, BomEdits, BomItem, ParsedBom } from '../types/bom';
import {
  formatQty,
  formatShortItemLabel,
  isDocNumber,
  parsePathSegments,
  roundQty,
} from './bomParser';

export function createEmptyBomEdits(): BomEdits {
  return {
    quantityOverrides: {},
    removedItemIds: [],
    addedItems: [],
  };
}

export function normalizeBomEdits(raw?: Partial<BomEdits> | null): BomEdits {
  if (!raw) return createEmptyBomEdits();
  const quantityOverrides: Record<string, number> = {};
  if (raw.quantityOverrides && typeof raw.quantityOverrides === 'object') {
    for (const [k, v] of Object.entries(raw.quantityOverrides)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) {
        quantityOverrides[k] = roundQty(n);
      }
    }
  }
  const removedItemIds = Array.isArray(raw.removedItemIds)
    ? Array.from(new Set(raw.removedItemIds.filter((s): s is string => typeof s === 'string' && s.length > 0)))
    : [];
  const addedItems: AddedBomItemSpec[] = Array.isArray(raw.addedItems)
    ? raw.addedItems
        .filter((a): a is AddedBomItemSpec => Boolean(a && typeof a.id === 'string' && typeof a.objekt === 'string'))
        .map((a) => ({
          id: a.id,
          objekt: a.objekt,
          parentId: a.parentId ?? null,
          bauteilnummer: String(a.bauteilnummer ?? '').trim(),
          anzahl: Number.isFinite(Number(a.anzahl)) ? roundQty(Number(a.anzahl)) : 1,
          originalAnzahl: Number.isFinite(Number(a.originalAnzahl))
            ? roundQty(Number(a.originalAnzahl))
            : Number.isFinite(Number(a.anzahl))
              ? roundQty(Number(a.anzahl))
              : 1,
          bezeichnung1: String(a.bezeichnung1 ?? '').trim(),
          bezeichnung2: String(a.bezeichnung2 ?? '').trim(),
          beschreibung: String(a.beschreibung ?? '').trim(),
          extraColumns: a.extraColumns ? { ...a.extraColumns } : undefined,
        }))
    : [];

  return {
    quantityOverrides,
    removedItemIds,
    addedItems,
  };
}

/**
 * Computes the next free Objekt number appended strictly at the end under `parentId`
 * (or at Ebene 1 when `parentId === null`).
 * Always scans BOTH original rawBom items AND all addedItems (including removed ones)
 * so deleted numbers are NEVER reused and numbering continuity is strictly preserved.
 */
export function getNextAppendObjekt(
  rawBom: ParsedBom,
  bomEdits: BomEdits,
  parentId: string | null
): string {
  const parentObjekt = parentId ? rawBom.byId[parentId]?.objekt ?? bomEdits.addedItems.find((a) => a.id === parentId)?.objekt ?? parentId : null;
  let maxLastSegment = 0;

  const inspectCandidate = (objekt: string, candParentId: string | null) => {
    if (parentId === null) {
      if (candParentId !== null) return;
      const segs = parsePathSegments(objekt);
      if (segs.length === 1 && segs[0] > maxLastSegment) {
        maxLastSegment = segs[0];
      }
    } else if (parentObjekt) {
      if (candParentId === parentId) {
        const segs = parsePathSegments(objekt);
        const last = segs[segs.length - 1] ?? 0;
        if (last > maxLastSegment) maxLastSegment = last;
      } else if (objekt.startsWith(`${parentObjekt}.`)) {
        const rest = objekt.slice(parentObjekt.length + 1);
        if (!rest.includes('.')) {
          const num = parseInt(rest, 10);
          if (Number.isFinite(num) && num > maxLastSegment) {
            maxLastSegment = num;
          }
        }
      }
    }
  };

  for (const item of rawBom.items) {
    inspectCandidate(item.objekt, item.parentId);
  }
  for (const added of bomEdits.addedItems) {
    inspectCandidate(added.objekt, added.parentId);
  }

  const nextNum = maxLastSegment + 1;
  return parentObjekt ? `${parentObjekt}.${nextNum}` : String(nextNum);
}

/**
 * Applies non-destructive `BomEdits` (added items, quantity overrides, removed items) onto `rawBom`.
 *
 * Two-stage removal rule (matching Lieferabstimmung):
 * - If an item is in `bomEdits.removedItemIds` (or is a descendant of one):
 *   - If `baselineActiveIds` is provided AND contains this item's ID (meaning it was active in the
 *     comparison baseline revision and removed in the current revision):
 *     the item stays at its original position with `removalStatus: 'strikethrough'`.
 *     It is displayed yellow + red strikethrough in Gesamtstückliste (UI, PDF, Excel) and excluded from totals.
 *   - Otherwise (removed in draft OR already removed in the baseline revision):
 *     the item is completely omitted while all sibling/subsequent Objekt numbers remain untouched!
 */
export function applyBomEdits(
  rawBom: ParsedBom,
  bomEdits: BomEdits,
  baselineActiveIds: Set<string> | null
): ParsedBom {
  const hasAnyEdits =
    Object.keys(bomEdits.quantityOverrides).length > 0 ||
    bomEdits.removedItemIds.length > 0 ||
    bomEdits.addedItems.length > 0;

  if (!hasAnyEdits) {
    // Still ensure originalAnzahl is populated cleanly without unnecessary cloning overhead
    return rawBom;
  }

  const explicitRemoved = new Set(bomEdits.removedItemIds);

  // Build combined candidate list: all raw items + all manually added items (strictly appended)
  const combinedRaw: {
    item: BomItem;
    originalAnzahl: number;
    isManuallyAdded: boolean;
  }[] = [];

  for (const raw of rawBom.items) {
    combinedRaw.push({
      item: raw,
      originalAnzahl: raw.originalAnzahl ?? raw.anzahl,
      isManuallyAdded: Boolean(raw.isManuallyAdded),
    });
  }

  let nextRowIndex = rawBom.items.length + 2;
  for (const spec of bomEdits.addedItems) {
    const segs = parsePathSegments(spec.objekt);
    const depth = Math.max(1, segs.length);
    const topLevelId = spec.objekt.split('.')[0];
    const doc = isDocNumber(spec.bauteilnummer);
    const hasArt = spec.bauteilnummer.trim().length > 0 && !doc;
    const extraColumns = spec.extraColumns ? { ...spec.extraColumns } : {};
    const searchText = [
      spec.objekt,
      spec.bauteilnummer,
      spec.bezeichnung1,
      spec.bezeichnung2,
      spec.beschreibung,
      ...Object.values(extraColumns),
    ]
      .join(' ')
      .toLowerCase();

    const synthetic: BomItem = {
      id: spec.id,
      objekt: spec.objekt,
      pathSegments: segs,
      depth,
      parentId: spec.parentId,
      topLevelId,
      bauteilnummer: spec.bauteilnummer,
      anzahl: spec.anzahl,
      anzahlRaw: formatQty(spec.anzahl),
      originalAnzahl: spec.originalAnzahl,
      isQuantityModified: false,
      isManuallyAdded: true,
      removalStatus: 'active',
      totalAnzahl: spec.anzahl,
      bezeichnung1: spec.bezeichnung1,
      bezeichnung2: spec.bezeichnung2,
      beschreibung: spec.beschreibung,
      extraColumns,
      isDoc: doc,
      hasArtikelnummer: hasArt,
      childrenIds: [],
      ancestorPathIds: [],
      ancestorPathLabels: [],
      searchText,
      rowIndex: nextRowIndex++,
    };
    combinedRaw.push({
      item: synthetic,
      originalAnzahl: spec.originalAnzahl,
      isManuallyAdded: true,
    });
  }

  // Build temporary lookup to resolve parent chains for inherited removal
  const parentLookup = new Map<string, string | null>();
  for (const entry of combinedRaw) {
    parentLookup.set(entry.item.id, entry.item.parentId);
  }

  const isEffectivelyRemoved = (id: string): boolean => {
    let curr: string | null | undefined = id;
    let guard = 0;
    while (curr && guard < 30) {
      if (explicitRemoved.has(curr)) return true;
      curr = parentLookup.get(curr);
      guard++;
    }
    return false;
  };

  // Clone surviving items (active + current-revision strikethrough)
  const items: BomItem[] = [];
  const byId: Record<string, BomItem> = {};
  const rootIds: string[] = [];

  for (const { item: src, originalAnzahl, isManuallyAdded } of combinedRaw) {
    const removed = isEffectivelyRemoved(src.id);
    let removalStatus: 'active' | 'strikethrough' = 'active';
    if (removed) {
      if (baselineActiveIds !== null && baselineActiveIds.has(src.id)) {
        removalStatus = 'strikethrough';
      } else {
        // Completely omitted (either draft deletion or already deleted in previous revision)
        continue;
      }
    }

    const overrideQty = bomEdits.quantityOverrides[src.id];
    const effectiveAnzahl = overrideQty !== undefined ? overrideQty : src.anzahl;
    const isQtyMod = roundQty(effectiveAnzahl) !== roundQty(originalAnzahl);

    const cloned: BomItem = {
      ...src,
      anzahl: effectiveAnzahl,
      anzahlRaw: isQtyMod ? formatQty(effectiveAnzahl) : src.anzahlRaw,
      originalAnzahl,
      isQuantityModified: isQtyMod,
      isManuallyAdded,
      removalStatus,
      totalAnzahl: effectiveAnzahl,
      childrenIds: [],
      ancestorPathIds: [],
      ancestorPathLabels: [],
    };
    items.push(cloned);
    byId[cloned.id] = cloned;
  }

  // Link parent-child relationships (preserving insertion order; added items stay appended at end!)
  for (const item of items) {
    if (item.parentId && byId[item.parentId]) {
      byId[item.parentId].childrenIds.push(item.id);
    } else {
      item.parentId = null;
      rootIds.push(item.id);
    }
  }

  // Compute totalAnzahl & ancestor paths top-down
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

  // Compute stats over active (non-strikethrough) items
  let maxDepth = 1;
  let docRows = 0;
  let artikelRows = 0;
  let emptyPartNumberRows = 0;
  let activeTotal = 0;
  let activeTopLevel = 0;
  const uniqueParts = new Set<string>();

  for (const item of items) {
    if (item.depth > maxDepth) maxDepth = item.depth;
    if (item.removalStatus === 'strikethrough') continue;
    activeTotal++;
    if (item.parentId === null) activeTopLevel++;
    if (item.isDoc) docRows++;
    else if (item.hasArtikelnummer) artikelRows++;
    else emptyPartNumberRows++;
    if (item.bauteilnummer) uniqueParts.add(item.bauteilnummer);
  }

  return {
    fileName: rawBom.fileName,
    sheetName: rawBom.sheetName,
    items,
    byId,
    rootIds,
    maxDepth,
    extraHeaders: rawBom.extraHeaders,
    stats: {
      totalRows: activeTotal,
      docRows,
      artikelRows,
      emptyPartNumberRows,
      uniquePartNumbers: uniqueParts.size,
      topLevelCount: activeTopLevel,
    },
  };
}

export interface RemovedItemSummary {
  id: string;
  objekt: string;
  bauteilnummer: string;
  bezeichnung1: string;
  anzahl: number;
  inBaseline: boolean;
}

/**
 * Lists explicitly removed items (for one-click restore in Edit Mode).
 */
export function getRemovedItemsOverview(
  rawBom: ParsedBom,
  bomEdits: BomEdits,
  baselineActiveIds: Set<string> | null
): RemovedItemSummary[] {
  const out: RemovedItemSummary[] = [];
  for (const id of bomEdits.removedItemIds) {
    const raw = rawBom.byId[id];
    if (raw) {
      out.push({
        id: raw.id,
        objekt: raw.objekt,
        bauteilnummer: raw.bauteilnummer,
        bezeichnung1: raw.bezeichnung1,
        anzahl: bomEdits.quantityOverrides[id] ?? raw.anzahl,
        inBaseline: Boolean(baselineActiveIds && baselineActiveIds.has(id)),
      });
      continue;
    }
    const added = bomEdits.addedItems.find((a) => a.id === id);
    if (added) {
      out.push({
        id: added.id,
        objekt: added.objekt,
        bauteilnummer: added.bauteilnummer,
        bezeichnung1: added.bezeichnung1,
        anzahl: bomEdits.quantityOverrides[id] ?? added.anzahl,
        inBaseline: Boolean(baselineActiveIds && baselineActiveIds.has(id)),
      });
    }
  }
  return out;
}
