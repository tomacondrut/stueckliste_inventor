import type {
  AddedBomItemSpec,
  BeistellteilConfig,
  BomEdits,
  BomItem,
  ParsedBom,
  SavedFilter,
} from '../types/bom';
import {
  comparePathSegments,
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
    ? Array.from(
        new Set(raw.removedItemIds.filter((s): s is string => typeof s === 'string' && s.length > 0))
      )
    : [];
  const addedItems: AddedBomItemSpec[] = Array.isArray(raw.addedItems)
    ? raw.addedItems
        .filter((a): a is AddedBomItemSpec =>
          Boolean(a && typeof a.id === 'string' && typeof a.objekt === 'string')
        )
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
 * Computes the next free Objekt number appended after the existing non-DOC siblings under `parentId`
 * (or at Ebene 1 when `parentId === null`).
 *
 * Key rules:
 * - High-numbered reference DOC items (e.g. 103..133 on Ebene 1 while real articles are 1..32)
 *   do NOT inflate the counter for newly added articles — so adding after 32 yields 33 (not 134/135).
 * - Still checks ALL rawBom items (including hidden DOC items) and all addedItems against collisions,
 *   guaranteeing unique IDs even if DOC-Nummern are toggled ON later.
 */
export function getNextAppendObjekt(
  rawBom: ParsedBom,
  bomEdits: BomEdits,
  parentId: string | null,
  includeDoc = false,
  excludeAddedIds?: Set<string>
): string {
  const parentObjekt = parentId
    ? rawBom.byId[parentId]?.objekt ??
      bomEdits.addedItems.find((a) => a.id === parentId)?.objekt ??
      parentId
    : null;

  const occupiedObjekts = new Set<string>();
  for (const item of rawBom.items) {
    occupiedObjekts.add(item.objekt);
  }
  for (const added of bomEdits.addedItems) {
    if (excludeAddedIds && excludeAddedIds.has(added.id)) continue;
    occupiedObjekts.add(added.objekt);
  }

  let maxNonDocLastSeg = 0;
  let maxAllLastSeg = 0;
  let hasNonDocSibling = false;

  const inspectCandidate = (
    objekt: string,
    candParentId: string | null,
    isDoc: boolean
  ) => {
    let lastSeg: number | null = null;

    if (parentId === null) {
      if (candParentId !== null) return;
      const segs = parsePathSegments(objekt);
      if (segs.length === 1) {
        lastSeg = segs[0];
      }
    } else if (parentObjekt) {
      if (candParentId === parentId) {
        const segs = parsePathSegments(objekt);
        lastSeg = segs[segs.length - 1] ?? 0;
      } else if (objekt.startsWith(`${parentObjekt}.`)) {
        const rest = objekt.slice(parentObjekt.length + 1);
        if (!rest.includes('.')) {
          const num = parseInt(rest, 10);
          if (Number.isFinite(num)) lastSeg = num;
        }
      }
    }

    if (lastSeg === null) return;
    if (lastSeg > maxAllLastSeg) maxAllLastSeg = lastSeg;
    if (!isDoc) {
      hasNonDocSibling = true;
      if (lastSeg > maxNonDocLastSeg) maxNonDocLastSeg = lastSeg;
    }
  };

  for (const item of rawBom.items) {
    inspectCandidate(item.objekt, item.parentId, item.isDoc);
  }
  for (const added of bomEdits.addedItems) {
    if (excludeAddedIds && excludeAddedIds.has(added.id)) continue;
    inspectCandidate(added.objekt, added.parentId, isDocNumber(added.bauteilnummer));
  }

  let nextNum = hasNonDocSibling
    ? maxNonDocLastSeg + 1
    : includeDoc
      ? maxAllLastSeg + 1
      : 1;

  let candidate = parentObjekt ? `${parentObjekt}.${nextNum}` : String(nextNum);
  while (occupiedObjekts.has(candidate)) {
    nextNum += 1;
    candidate = parentObjekt ? `${parentObjekt}.${nextNum}` : String(nextNum);
  }

  return candidate;
}

/**
 * Collects the IDs of `rootId` and all its descendant entries inside `bomEdits.addedItems`.
 */
export function collectAddedSubtreeIds(bomEdits: BomEdits, rootId: string): Set<string> {
  const result = new Set<string>([rootId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const a of bomEdits.addedItems) {
      if (!result.has(a.id) && a.parentId && result.has(a.parentId)) {
        result.add(a.id);
        changed = true;
      }
    }
  }
  return result;
}

function remapRecordKeys<T>(
  record: Record<string, T>,
  idMap: Record<string, string>
): Record<string, T> {
  let changed = false;
  const next: Record<string, T> = {};
  // Write untouched entries first, then remapped entries so active moved/swapped keys never get overwritten
  for (const [k, v] of Object.entries(record)) {
    const mapped = idMap[k];
    if (!mapped || mapped === k) {
      next[k] = v;
    }
  }
  for (const [k, v] of Object.entries(record)) {
    const mapped = idMap[k];
    if (mapped && mapped !== k) {
      next[mapped] = v;
      changed = true;
    }
  }
  return changed ? next : record;
}

function remapStringArray(arr: string[], idMap: Record<string, string>): string[] {
  let changed = false;
  const out = arr.map((id) => {
    const mapped = idMap[id];
    if (mapped && mapped !== id) {
      changed = true;
      return mapped;
    }
    return id;
  });
  return changed ? Array.from(new Set(out)) : arr;
}

/**
 * Remaps all position-keyed references in BeistellteilConfig, SavedFilters, and expandedIds
 * after newly added items change their Objekt/ID (e.g. reorder, move, or renumber).
 */
export function remapBeistellConfigIds(
  config: BeistellteilConfig,
  idMap: Record<string, string>
): BeistellteilConfig {
  if (Object.keys(idMap).length === 0) return config;
  return {
    ...config,
    suppliedPositions: remapStringArray(config.suppliedPositions, idMap),
    excludedPositions: remapStringArray(config.excludedPositions, idMap),
    notes: remapRecordKeys(config.notes, idMap),
    buyerAssignments: remapRecordKeys(config.buyerAssignments, idMap),
    categoryAssignments: remapRecordKeys(config.categoryAssignments, idMap),
  };
}

export function remapSavedFilterIds(
  filters: SavedFilter[],
  idMap: Record<string, string>
): SavedFilter[] {
  if (Object.keys(idMap).length === 0) return filters;
  let anyChanged = false;
  const next = filters.map((f) => {
    if (f.groupMode !== 'by_position') return f;
    const matchedKeys = remapStringArray(f.matchedKeys, idMap);
    const checkedKeys = remapStringArray(f.checkedKeys, idMap);
    if (matchedKeys === f.matchedKeys && checkedKeys === f.checkedKeys) return f;
    anyChanged = true;
    return { ...f, matchedKeys, checkedKeys };
  });
  return anyChanged ? next : filters;
}

export function remapExpandedIds(
  expandedIds: Set<string>,
  idMap: Record<string, string>
): Set<string> {
  if (Object.keys(idMap).length === 0) return expandedIds;
  let changed = false;
  const next = new Set<string>();
  for (const id of expandedIds) {
    const mapped = idMap[id];
    if (mapped && mapped !== id) {
      next.add(mapped);
      changed = true;
    } else {
      next.add(id);
    }
  }
  return changed ? next : expandedIds;
}

/**
 * Purges position-keyed entries for deleted uncommitted item IDs so a subsequently added item
 * reusing the same compacted Objekt number never inherits stale Beistellteil/buyer/category/note data.
 */
export function purgeBeistellConfigIds(
  config: BeistellteilConfig,
  deletedIds: Set<string>
): BeistellteilConfig {
  if (deletedIds.size === 0) return config;
  const filterRecord = <T,>(rec: Record<string, T>): Record<string, T> => {
    let changed = false;
    const out: Record<string, T> = {};
    for (const [k, v] of Object.entries(rec)) {
      if (deletedIds.has(k)) {
        changed = true;
      } else {
        out[k] = v;
      }
    }
    return changed ? out : rec;
  };
  const suppliedPositions = config.suppliedPositions.filter((id) => !deletedIds.has(id));
  const excludedPositions = config.excludedPositions.filter((id) => !deletedIds.has(id));
  const notes = filterRecord(config.notes);
  const buyerAssignments = filterRecord(config.buyerAssignments);
  const categoryAssignments = filterRecord(config.categoryAssignments);
  if (
    suppliedPositions.length === config.suppliedPositions.length &&
    excludedPositions.length === config.excludedPositions.length &&
    notes === config.notes &&
    buyerAssignments === config.buyerAssignments &&
    categoryAssignments === config.categoryAssignments
  ) {
    return config;
  }
  return {
    ...config,
    suppliedPositions,
    excludedPositions,
    notes,
    buyerAssignments,
    categoryAssignments,
  };
}

export function purgeSavedFilterIds(
  filters: SavedFilter[],
  deletedIds: Set<string>
): SavedFilter[] {
  if (deletedIds.size === 0) return filters;
  let anyChanged = false;
  const next = filters.map((f) => {
    if (f.groupMode !== 'by_position') return f;
    const matchedKeys = f.matchedKeys.filter((k) => !deletedIds.has(k));
    const checkedKeys = f.checkedKeys.filter((k) => !deletedIds.has(k));
    if (matchedKeys.length === f.matchedKeys.length && checkedKeys.length === f.checkedKeys.length) {
      return f;
    }
    anyChanged = true;
    return { ...f, matchedKeys, checkedKeys };
  });
  return anyChanged ? next : filters;
}

export function purgeExpandedIds(
  expandedIds: Set<string>,
  deletedIds: Set<string>
): Set<string> {
  if (deletedIds.size === 0) return expandedIds;
  let changed = false;
  const next = new Set<string>();
  for (const id of expandedIds) {
    if (deletedIds.has(id)) {
      changed = true;
    } else {
      next.add(id);
    }
  }
  return changed ? next : expandedIds;
}

function applyIdMapToBomEdits(bomEdits: BomEdits, idMap: Record<string, string>): BomEdits {
  if (Object.keys(idMap).length === 0) return bomEdits;
  return {
    quantityOverrides: remapRecordKeys(bomEdits.quantityOverrides, idMap),
    removedItemIds: remapStringArray(bomEdits.removedItemIds, idMap),
    addedItems: bomEdits.addedItems.map((a) => {
      const nextId = idMap[a.id] ?? a.id;
      const nextParentId = a.parentId ? idMap[a.parentId] ?? a.parentId : null;
      return {
        ...a,
        id: nextId,
        objekt: nextId,
        parentId: nextParentId,
      };
    }),
  };
}

/**
 * Updates fields (rename / part number / qty / description) of an uncommitted newly added BOM item.
 */
export function updateAddedBomItem(
  bomEdits: BomEdits,
  itemId: string,
  patch: {
    bauteilnummer: string;
    anzahl: number;
    bezeichnung1: string;
    bezeichnung2: string;
    beschreibung: string;
  }
): BomEdits {
  const roundedQty = roundQty(patch.anzahl);
  const nextOverrides = { ...bomEdits.quantityOverrides };
  delete nextOverrides[itemId];

  return {
    ...bomEdits,
    quantityOverrides: nextOverrides,
    addedItems: bomEdits.addedItems.map((a) =>
      a.id === itemId
        ? {
            ...a,
            bauteilnummer: patch.bauteilnummer.trim(),
            anzahl: roundedQty,
            originalAnzahl: roundedQty,
            bezeichnung1: patch.bezeichnung1.trim(),
            bezeichnung2: patch.bezeichnung2.trim(),
            beschreibung: patch.beschreibung.trim(),
          }
        : a
    ),
  };
}

/**
 * Swaps the position/Objekt number of an uncommitted newly added item with its previous/next
 * uncommitted newly added sibling under the same parent.
 * Original imported items and previously released items are never touched.
 */
export function reorderAddedBomItem(
  bomEdits: BomEdits,
  itemId: string,
  direction: 'up' | 'down',
  releasedItemIds: Set<string>,
  includeDoc = true
): { bomEdits: BomEdits; idMap: Record<string, string> } | null {
  if (releasedItemIds.has(itemId)) return null;
  const target = bomEdits.addedItems.find((a) => a.id === itemId);
  if (!target) return null;

  const removedSet = new Set(bomEdits.removedItemIds);
  const editableSiblings = bomEdits.addedItems
    .filter(
      (a) =>
        a.parentId === target.parentId &&
        !releasedItemIds.has(a.id) &&
        !removedSet.has(a.id) &&
        (includeDoc || !isDocNumber(a.bauteilnummer))
    )
    .sort((a, b) => comparePathSegments(parsePathSegments(a.objekt), parsePathSegments(b.objekt)));

  const idx = editableSiblings.findIndex((a) => a.id === itemId);
  if (idx === -1) return null;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= editableSiblings.length) return null;

  const itemA = editableSiblings[idx];
  const itemB = editableSiblings[swapIdx];

  const idMap: Record<string, string> = {
    [itemA.id]: itemB.id,
    [itemB.id]: itemA.id,
  };

  // Remap all descendants inside both subtrees
  const prefixA = `${itemA.objekt}.`;
  const prefixB = `${itemB.objekt}.`;
  for (const a of bomEdits.addedItems) {
    if (a.objekt.startsWith(prefixA)) {
      idMap[a.id] = `${itemB.objekt}.${a.objekt.slice(prefixA.length)}`;
    } else if (a.objekt.startsWith(prefixB)) {
      idMap[a.id] = `${itemA.objekt}.${a.objekt.slice(prefixB.length)}`;
    }
  }

  return {
    bomEdits: applyIdMapToBomEdits(bomEdits, idMap),
    idMap,
  };
}

/**
 * Compacts / normalizes Objekt numbers of all uncommitted newly added siblings under `parentId`
 * in their current relative order, starting strictly after the highest fixed (original non-DOC
 * or previously released) sibling under `parentId`.
 */
export function compactUncommittedAddedSiblings(
  rawBom: ParsedBom,
  bomEdits: BomEdits,
  parentId: string | null,
  releasedItemIds: Set<string>,
  includeDoc = false
): { bomEdits: BomEdits; idMap: Record<string, string> } {
  const removedSet = new Set(bomEdits.removedItemIds);
  const editableSiblings = bomEdits.addedItems
    .filter(
      (a) =>
        a.parentId === parentId &&
        !releasedItemIds.has(a.id) &&
        !removedSet.has(a.id)
    )
    .sort((a, b) => comparePathSegments(parsePathSegments(a.objekt), parsePathSegments(b.objekt)));

  if (editableSiblings.length === 0) {
    return { bomEdits, idMap: {} };
  }

  const editableIdSet = new Set(editableSiblings.map((s) => s.id));
  const idMap: Record<string, string> = {};

  // Start without the editable siblings being re-slotted, then append each newly assigned slot sequentially
  const virtualAdded = bomEdits.addedItems.filter((a) => !editableIdSet.has(a.id));

  for (const sib of editableSiblings) {
    const nextObj = getNextAppendObjekt(
      rawBom,
      { ...bomEdits, addedItems: virtualAdded },
      parentId,
      includeDoc
    );
    virtualAdded.push({ ...sib, id: nextObj, objekt: nextObj });

    if (nextObj !== sib.objekt) {
      idMap[sib.id] = nextObj;
      const oldPrefix = `${sib.objekt}.`;
      for (const desc of bomEdits.addedItems) {
        if (desc.objekt.startsWith(oldPrefix)) {
          idMap[desc.id] = `${nextObj}.${desc.objekt.slice(oldPrefix.length)}`;
        }
      }
    }
  }

  if (Object.keys(idMap).length === 0) {
    return { bomEdits, idMap: {} };
  }

  return {
    bomEdits: applyIdMapToBomEdits(bomEdits, idMap),
    idMap,
  };
}

/**
 * Moves an uncommitted newly added item (and any newly added children inside it)
 * to a different parent assembly (or Ebene 1 when `targetParentId === null`).
 * Also compacts remaining uncommitted siblings under the old parent to avoid numbering gaps.
 */
export function moveAddedBomItem(
  rawBom: ParsedBom,
  bomEdits: BomEdits,
  itemId: string,
  targetParentId: string | null,
  releasedItemIds: Set<string>,
  includeDoc = false
): { bomEdits: BomEdits; idMap: Record<string, string>; newItemId: string } | null {
  if (releasedItemIds.has(itemId)) return null;
  const item = bomEdits.addedItems.find((a) => a.id === itemId);
  if (!item) return null;

  const subtreeIds = collectAddedSubtreeIds(bomEdits, itemId);
  // Prevent moving an item into itself or one of its own descendants
  if (targetParentId !== null && subtreeIds.has(targetParentId)) {
    return null;
  }

  // If moving within the same parent, compacting fixes any outdated gap numbers cleanly
  if (targetParentId === item.parentId) {
    const compacted = compactUncommittedAddedSiblings(
      rawBom,
      bomEdits,
      targetParentId,
      releasedItemIds,
      includeDoc
    );
    return {
      bomEdits: compacted.bomEdits,
      idMap: compacted.idMap,
      newItemId: compacted.idMap[itemId] ?? itemId,
    };
  }

  const oldParentId = item.parentId;
  const newRootObjekt = getNextAppendObjekt(
    rawBom,
    bomEdits,
    targetParentId,
    includeDoc,
    subtreeIds
  );

  const moveMap: Record<string, string> = {
    [item.id]: newRootObjekt,
  };
  const oldPrefix = `${item.objekt}.`;
  for (const a of bomEdits.addedItems) {
    if (a.id !== item.id && a.objekt.startsWith(oldPrefix)) {
      moveMap[a.id] = `${newRootObjekt}.${a.objekt.slice(oldPrefix.length)}`;
    }
  }

  // Apply parent change + ID remap for moved subtree
  const movedEdits: BomEdits = {
    quantityOverrides: remapRecordKeys(bomEdits.quantityOverrides, moveMap),
    removedItemIds: remapStringArray(bomEdits.removedItemIds, moveMap),
    addedItems: bomEdits.addedItems.map((a) => {
      if (a.id === item.id) {
        return {
          ...a,
          id: newRootObjekt,
          objekt: newRootObjekt,
          parentId: targetParentId,
        };
      }
      const mappedId = moveMap[a.id];
      if (mappedId) {
        const mappedParent = a.parentId ? moveMap[a.parentId] ?? a.parentId : null;
        return {
          ...a,
          id: mappedId,
          objekt: mappedId,
          parentId: mappedParent,
        };
      }
      return a;
    }),
  };

  // Compact remaining uncommitted siblings under the source parent
  const compacted = compactUncommittedAddedSiblings(
    rawBom,
    movedEdits,
    oldParentId,
    releasedItemIds,
    includeDoc
  );

  // Compose combined idMap (original -> moved -> compacted), skipping intermediate move targets
  const intermediateTargets = new Set(Object.values(moveMap));
  const combinedMap: Record<string, string> = {};
  for (const [k, v] of Object.entries(compacted.idMap)) {
    if (!intermediateTargets.has(k) && k !== v) {
      combinedMap[k] = v;
    }
  }
  for (const [oldId, midId] of Object.entries(moveMap)) {
    const finalId = compacted.idMap[midId] ?? midId;
    if (oldId !== finalId) {
      combinedMap[oldId] = finalId;
    }
  }

  return {
    bomEdits: compacted.bomEdits,
    idMap: combinedMap,
    newItemId: combinedMap[itemId] ?? newRootObjekt,
  };
}

/**
 * Compacts ALL uncommitted newly added items across every parent group that has gaps
 * (e.g. fixes previously created items numbered 134/135 back to 33/34).
 */
export function compactAllUncommittedAddedItems(
  rawBom: ParsedBom,
  bomEdits: BomEdits,
  releasedItemIds: Set<string>,
  includeDoc = false
): { bomEdits: BomEdits; idMap: Record<string, string> } {
  const removedSet = new Set(bomEdits.removedItemIds);
  // Process shallower parents first so children inherit updated parent prefixes cleanly
  const parentGroups = new Map<string, { parentId: string | null; depth: number }>();
  for (const a of bomEdits.addedItems) {
    if (releasedItemIds.has(a.id) || removedSet.has(a.id)) continue;
    const key = a.parentId ?? '__ROOT__';
    if (!parentGroups.has(key)) {
      const depth = a.parentId ? parsePathSegments(a.parentId).length : 0;
      parentGroups.set(key, { parentId: a.parentId, depth });
    }
  }

  const orderedGroups = Array.from(parentGroups.values()).sort((a, b) => a.depth - b.depth);
  let currentEdits = bomEdits;
  const totalIdMap: Record<string, string> = {};

  for (const grp of orderedGroups) {
    const resolvedParent = grp.parentId ? totalIdMap[grp.parentId] ?? grp.parentId : null;
    const step = compactUncommittedAddedSiblings(
      rawBom,
      currentEdits,
      resolvedParent,
      releasedItemIds,
      includeDoc
    );
    currentEdits = step.bomEdits;
    if (Object.keys(step.idMap).length > 0) {
      // Compose with existing map without leaking intermediate keys
      const consumedIntermediateKeys = new Set<string>();
      for (const [orig, mid] of Object.entries(totalIdMap)) {
        if (step.idMap[mid]) {
          totalIdMap[orig] = step.idMap[mid];
          consumedIntermediateKeys.add(mid);
        }
      }
      for (const [k, v] of Object.entries(step.idMap)) {
        if (!consumedIntermediateKeys.has(k) && k !== v) {
          totalIdMap[k] = v;
        }
      }
      for (const [orig, dest] of Object.entries(totalIdMap)) {
        if (orig === dest) delete totalIdMap[orig];
      }
    }
  }

  return { bomEdits: currentEdits, idMap: totalIdMap };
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
