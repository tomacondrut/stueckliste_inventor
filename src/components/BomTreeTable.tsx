import React, { useMemo } from 'react';
import {
  ChevronDown,
  ChevronRight,
  PackageCheck,
  PackagePlus,
  CornerDownRight,
  Layers,
  RotateCcw,
  GitFork,
  Plus,
  Trash2,
  Undo2,
  Pencil,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import type { BeistellteilConfig, BomItem, Buyer, Category } from '../types/bom';
import type { FlattenedTreeRow } from '../utils/bomParser';
import {
  formatQty,
  getBeistellteilNote,
  getItemBuyerId,
  getItemCategoryId,
  isItemPhantomAssembly,
} from '../utils/bomParser';
import { useColumnWidths, type ColumnDef } from '../hooks/useColumnWidths';
import { ResizableTh } from './ResizableTh';

interface BomTreeTableProps {
  rows: FlattenedTreeRow[];
  beistellConfig: BeistellteilConfig;
  partOccurrenceCounts: Record<string, number>;
  beistellAssignScope: 'part' | 'position';
  onToggleExpand: (id: string) => void;
  onToggleBeistellteil: (item: BomItem) => void;
  onTogglePhantomPart: (bauteilnummer: string) => void;
  onAssignBuyer: (item: BomItem, buyerId: string | null) => void;
  onAssignCategory: (item: BomItem, categoryId: string | null) => void;
  onUpdateItemNote: (item: BomItem, note: string) => void;
  extraHeaders: string[];
  editMode: boolean;
  editableNewItemIds: Set<string>;
  canMoveUpIds: Set<string>;
  canMoveDownIds: Set<string>;
  onChangeItemQuantity: (item: BomItem, newQty: number) => void;
  onResetItemQuantity: (item: BomItem) => void;
  onRequestAppendChild: (parentItem: BomItem) => void;
  onEditNewItem: (item: BomItem) => void;
  onReorderNewItem: (item: BomItem, direction: 'up' | 'down') => void;
  onRemoveItem: (item: BomItem) => void;
  onRestoreItem: (itemId: string) => void;
}

interface BomRowProps {
  item: BomItem;
  visibleChildrenCount: number;
  hasVisibleChildren: boolean;
  isExpanded: boolean;
  isContextOnly: boolean;
  isBeistellteil: boolean;
  isDirectlyMarkedBeistellteil: boolean;
  hasBeistellteilDescendant: boolean;
  coveredByObjekt: string | null;
  coveredByName: string;
  assignedBuyerId: string | null;
  assignedBuyerColor: string | null;
  assignedCategoryId: string | null;
  assignedCategoryColor: string | null;
  isPhantom: boolean;
  noteValue: string;
  buyers: Buyer[];
  categories: Category[];
  occurrenceCount: number;
  beistellAssignScope: 'part' | 'position';
  onToggleExpand: (id: string) => void;
  onToggleBeistellteil: (item: BomItem) => void;
  onTogglePhantomPart: (bauteilnummer: string) => void;
  onAssignBuyer: (item: BomItem, buyerId: string | null) => void;
  onAssignCategory: (item: BomItem, categoryId: string | null) => void;
  onUpdateItemNote: (item: BomItem, note: string) => void;
  extraHeaders: string[];
  editMode: boolean;
  isEditableNewItem: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onChangeItemQuantity: (item: BomItem, newQty: number) => void;
  onResetItemQuantity: (item: BomItem) => void;
  onRequestAppendChild: (parentItem: BomItem) => void;
  onEditNewItem: (item: BomItem) => void;
  onReorderNewItem: (item: BomItem, direction: 'up' | 'down') => void;
  onRemoveItem: (item: BomItem) => void;
  onRestoreItem: (itemId: string) => void;
}

const BomRow = React.memo<BomRowProps>(
  ({
    item,
    visibleChildrenCount,
    hasVisibleChildren,
    isExpanded,
    isContextOnly,
    isBeistellteil,
    isDirectlyMarkedBeistellteil,
    hasBeistellteilDescendant,
    coveredByObjekt,
    coveredByName,
    assignedBuyerId,
    assignedBuyerColor,
    assignedCategoryId,
    assignedCategoryColor,
    isPhantom,
    noteValue,
    buyers,
    categories,
    occurrenceCount,
    beistellAssignScope,
    onToggleExpand,
    onToggleBeistellteil,
    onTogglePhantomPart,
    onAssignBuyer,
    onAssignCategory,
    onUpdateItemNote,
    extraHeaders,
    editMode,
    isEditableNewItem,
    canMoveUp,
    canMoveDown,
    onChangeItemQuantity,
    onResetItemQuantity,
    onRequestAppendChild,
    onEditNewItem,
    onReorderNewItem,
    onRemoveItem,
    onRestoreItem,
  }) => {
    const isRemovedRow = item.removalStatus === 'strikethrough';
    const indentSteps = Math.max(0, item.depth - 1);

    const rowClasses = [
      item.depth === 1 ? 'row-depth-1' : '',
      isContextOnly ? 'row-context-only' : '',
      isRemovedRow ? 'row-removed-strikethrough' : '',
      !isRemovedRow && isBeistellteil ? 'row-beistellteil' : '',
      !isRemovedRow && coveredByObjekt ? 'row-inside-beistell' : '',
      !isRemovedRow && item.isManuallyAdded ? 'row-manually-added' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <tr className={rowClasses}>
        <td>
          <div className="objekt-cell">
            {indentSteps > 0 && (
              <span className="tree-indent-guides" aria-hidden="true">
                {Array.from({ length: indentSteps }).map((_, idx) => (
                  <span key={idx} className="tree-guide-step" />
                ))}
              </span>
            )}
            {hasVisibleChildren ? (
              <button
                type="button"
                className="expand-btn"
                onClick={() => onToggleExpand(item.id)}
                title={isExpanded ? 'Baugruppe zuklappen' : 'Baugruppe aufklappen'}
                aria-label={isExpanded ? 'Zuklappen' : 'Aufklappen'}
              >
                {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
            ) : (
              <span className="leaf-spacer" aria-hidden="true">
                {item.depth > 1 ? <CornerDownRight size={12} /> : null}
              </span>
            )}
            <span
              className="objekt-badge"
              style={{ cursor: hasVisibleChildren ? 'pointer' : 'default' }}
              onClick={() => {
                if (hasVisibleChildren) onToggleExpand(item.id);
              }}
            >
              {item.objekt}
            </span>
            {hasVisibleChildren && (
              <span className="child-count-tag" title="Unterpositionen in aktueller Ansicht">
                {visibleChildrenCount}
              </span>
            )}
            {!isBeistellteil && hasBeistellteilDescendant && (
              <span
                className="contains-beistell-dot"
                title="Diese Baugruppe enthält mindestens ein Beistellteil"
              >
                BT
              </span>
            )}
            {item.isManuallyAdded && !isRemovedRow && (
              <span className="manual-added-pill" title="Manuell im Bearbeitungsmodus hinzugefügt">
                NEU
              </span>
            )}
            {isRemovedRow && (
              <span
                className="removed-rev-pill"
                title="In dieser Revision entfernt (entfällt ab Folgerevision unter Beibehaltung der Nummerierung)"
              >
                ENTFERNT
              </span>
            )}
          </div>
        </td>
        <td>
          {item.isDoc ? (
            <span className="doc-badge" title="DOC-Nummer">
              {item.bauteilnummer}
            </span>
          ) : item.bauteilnummer ? (
            <span className="part-num">{item.bauteilnummer}</span>
          ) : (
            <span className="no-art-badge">ohne Artikelnr.</span>
          )}
        </td>
        <td
          className="qty-cell qty-sub"
          title={
            item.isQuantityModified
              ? `Geändert (ursprünglich importiert: ${formatQty(item.originalAnzahl ?? item.anzahl)})`
              : 'Menge innerhalb der übergeordneten Baugruppe'
          }
        >
          {editMode && !isRemovedRow ? (
            <div className="qty-edit-wrap">
              <input
                type="number"
                className={`qty-inline-input ${item.isQuantityModified ? 'modified' : ''}`}
                min={0}
                step="any"
                value={item.anzahl}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val >= 0) {
                    onChangeItemQuantity(item, val);
                  }
                }}
              />
              {item.isQuantityModified && (
                <button
                  type="button"
                  className="qty-reset-btn"
                  onClick={() => onResetItemQuantity(item)}
                  title={`Auf ursprünglich importierten Wert (${formatQty(item.originalAnzahl ?? item.anzahl)}) zurücksetzen`}
                  aria-label="Ursprüngliche Anzahl wiederherstellen"
                >
                  <RotateCcw size={11} />
                </button>
              )}
            </div>
          ) : (
            <span className={item.isQuantityModified ? 'qty-modified-text' : undefined}>
              {formatQty(item.anzahl)}
              {item.isQuantityModified && (
                <span
                  className="qty-orig-hint"
                  title={`Ursprünglich importiert: ${formatQty(item.originalAnzahl ?? item.anzahl)}`}
                >
                  ({formatQty(item.originalAnzahl ?? item.anzahl)})
                </span>
              )}
            </span>
          )}
        </td>
        <td
          className="qty-cell qty-total"
          title="Gesamtmenge (multipliziert über alle übergeordneten Baugruppen)"
        >
          {formatQty(item.totalAnzahl)}
        </td>
        <td>{item.bezeichnung1 || <span style={{ color: '#94a3b8' }}>—</span>}</td>
        <td style={{ color: 'var(--ink-secondary)' }}>{item.bezeichnung2}</td>
        <td style={{ color: 'var(--ink-muted)', fontSize: '12.5px' }}>{item.beschreibung}</td>
        {extraHeaders.map((h) => (
          <td key={h} style={{ color: 'var(--ink-muted)', fontSize: '12.5px' }}>
            {item.extraColumns[h] || ''}
          </td>
        ))}
        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
          {isRemovedRow ? (
            <span className="removed-rev-pill">ENTFERNT</span>
          ) : coveredByObjekt ? (
            <span
              className={`covered-beistell-badge ${isDirectlyMarkedBeistellteil ? 'also-separate' : ''}`}
              title={
                isDirectlyMarkedBeistellteil
                  ? `Bereits in komplett gelieferter Beistell-Baugruppe ${coveredByObjekt} (${coveredByName}) enthalten – wird NICHT doppelt zur Gesamtsumme gezählt.`
                  : `Unterteil der komplett gelieferten Beistell-Baugruppe ${coveredByObjekt} (${coveredByName}).`
              }
            >
              <Layers size={11} />
              In BG {coveredByObjekt} enthalten
            </span>
          ) : (
            <>
              <button
                type="button"
                className={`beistell-toggle-btn ${isBeistellteil ? 'active' : ''}`}
                onClick={() => onToggleBeistellteil(item)}
                title={
                  beistellAssignScope === 'part' && item.bauteilnummer
                    ? `Beistellteil umschalten für alle ${occurrenceCount} Vorkommen von ${item.bauteilnummer}`
                    : `Beistellteil nur für Position ${item.objekt} umschalten`
                }
              >
                {isBeistellteil ? (
                  <>
                    <PackageCheck size={13} />
                    {hasVisibleChildren ? 'Beistell-BG' : 'Beistellteil'}
                  </>
                ) : (
                  <>
                    <PackagePlus size={13} />
                    Beistellen
                  </>
                )}
              </button>
              {occurrenceCount > 1 && item.bauteilnummer && (
                <span
                  className="occurrence-hint"
                  title={`Artikel ${item.bauteilnummer} kommt ${occurrenceCount}× in der Stückliste vor`}
                >
                  {occurrenceCount}×
                </span>
              )}
              {isBeistellteil && hasVisibleChildren && item.bauteilnummer && (
                <div>
                  <button
                    type="button"
                    className={`phantom-toggle-btn ${isPhantom ? 'active' : ''}`}
                    onClick={() => onTogglePhantomPart(item.bauteilnummer)}
                    title="Phantombaugruppe für Lieferabstimmung: Statt dieser Baugruppe kommen ihre Bauteile/Schweißbaugruppen auf die Lieferantenliste."
                  >
                    <GitFork size={10} />
                    {isPhantom ? 'Phantom ✓' : 'Phantom'}
                  </button>
                </div>
              )}
            </>
          )}
        </td>
        <td>
          {isBeistellteil ? (
            <select
              className="buyer-select"
              style={{
                width: '100%',
                borderColor: assignedBuyerColor ?? undefined,
                color: assignedBuyerColor ?? 'var(--ink-muted)',
              }}
              value={assignedBuyerId || ''}
              onChange={(e) => onAssignBuyer(item, e.target.value || null)}
              title="Einkäufer / Beschaffer für dieses Beistellteil zuweisen"
            >
              <option value="">— offen —</option>
              {buyers.map((b) => (
                <option key={b.id} value={b.id} style={{ color: '#0f172a' }}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}
        </td>
        <td>
          {isBeistellteil ? (
            <select
              className="buyer-select"
              style={{
                width: '100%',
                borderColor: assignedCategoryColor ?? undefined,
                color: assignedCategoryColor ?? 'var(--ink-muted)',
              }}
              value={assignedCategoryId || ''}
              onChange={(e) => onAssignCategory(item, e.target.value || null)}
              title="Kategorie für dieses Beistellteil zuweisen"
            >
              <option value="">— keine —</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id} style={{ color: '#0f172a' }}>
                  {c.name}
                </option>
              ))}
            </select>
          ) : null}
        </td>
        <td>
          {!isRemovedRow && (
            <input
              type="text"
              className="note-inline-input"
              style={{ minWidth: 90 }}
              placeholder="Hinweis…"
              value={noteValue}
              onChange={(e) => onUpdateItemNote(item, e.target.value)}
            />
          )}
        </td>
        {editMode && (
          <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
            <div className="edit-row-actions">
              {isRemovedRow ? (
                <button
                  type="button"
                  className="row-action-btn restore"
                  onClick={() => onRestoreItem(item.id)}
                  title={`Position ${item.objekt} wiederherstellen`}
                >
                  <Undo2 size={13} />
                </button>
              ) : (
                <>
                  {isEditableNewItem && (
                    <>
                      <button
                        type="button"
                        className="row-action-btn move"
                        disabled={!canMoveUp}
                        onClick={() => onReorderNewItem(item, 'up')}
                        title="Neu erstellte Position nach oben verschieben"
                        aria-label="Nach oben verschieben"
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        className="row-action-btn move"
                        disabled={!canMoveDown}
                        onClick={() => onReorderNewItem(item, 'down')}
                        title="Neu erstellte Position nach unten verschieben"
                        aria-label="Nach unten verschieben"
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        type="button"
                        className="row-action-btn edit"
                        onClick={() => onEditNewItem(item)}
                        title={`Position ${item.objekt} umbenennen, bearbeiten oder in andere Baugruppe verschieben`}
                        aria-label="Position bearbeiten"
                      >
                        <Pencil size={12} />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="row-action-btn add"
                    onClick={() => onRequestAppendChild(item)}
                    title={`Unterposition hinten an ${item.objekt} anhängen`}
                  >
                    <Plus size={13} />
                  </button>
                  <button
                    type="button"
                    className="row-action-btn remove"
                    onClick={() => onRemoveItem(item)}
                    title={`Position ${item.objekt} entfernen (Nummerierung bleibt erhalten)`}
                  >
                    <Trash2 size={13} />
                  </button>
                </>
              )}
            </div>
          </td>
        )}
      </tr>
    );
  }
);

BomRow.displayName = 'BomRow';

export const BomTreeTable: React.FC<BomTreeTableProps> = ({
  rows,
  beistellConfig,
  partOccurrenceCounts,
  beistellAssignScope,
  onToggleExpand,
  onToggleBeistellteil,
  onTogglePhantomPart,
  onAssignBuyer,
  onAssignCategory,
  onUpdateItemNote,
  extraHeaders,
  editMode,
  editableNewItemIds,
  canMoveUpIds,
  canMoveDownIds,
  onChangeItemQuantity,
  onResetItemQuantity,
  onRequestAppendChild,
  onEditNewItem,
  onReorderNewItem,
  onRemoveItem,
  onRestoreItem,
}) => {
  const hasEditableNewItems = editableNewItemIds.size > 0;
  const columns: ColumnDef[] = useMemo(
    () => [
      { id: 'objekt', defaultWidth: 185, minWidth: 100 },
      { id: 'bauteilnummer', defaultWidth: 92, minWidth: 72 },
      { id: 'anzahl', defaultWidth: editMode ? 96 : 58, minWidth: editMode ? 80 : 48 },
      { id: 'gesamt', defaultWidth: 64, minWidth: 52 },
      { id: 'bez1', defaultWidth: 175, minWidth: 90 },
      { id: 'bez2', defaultWidth: 155, minWidth: 85 },
      { id: 'beschr', defaultWidth: 165, minWidth: 85 },
      ...extraHeaders.map((h) => ({ id: `extra_${h}`, defaultWidth: 130, minWidth: 75 })),
      { id: 'beistell', defaultWidth: 140, minWidth: 105 },
      { id: 'buyer', defaultWidth: 140, minWidth: 95 },
      { id: 'category', defaultWidth: 135, minWidth: 95 },
      { id: 'note', defaultWidth: 145, minWidth: 90 },
      ...(editMode
        ? [
            {
              id: 'edit_actions',
              defaultWidth: hasEditableNewItems ? 148 : 74,
              minWidth: hasEditableNewItems ? 132 : 66,
            },
          ]
        : []),
    ],
    [extraHeaders, editMode, hasEditableNewItems]
  );

  const { getWidth, startResize, resetColumn, resetAllColumns, totalWidth } = useColumnWidths(
    'bom_tree',
    columns
  );

  const buyerColorById = useMemo(() => {
    const m = new Map<string, string>();
    for (const b of beistellConfig.buyers) m.set(b.id, b.color);
    return m;
  }, [beistellConfig.buyers]);

  const categoryColorById = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of beistellConfig.categories) m.set(c.id, c.color);
    return m;
  }, [beistellConfig.categories]);

  if (rows.length === 0) {
    return (
      <div className="table-card">
        <div className="empty-state">
          <h3>Keine Positionen sichtbar</h3>
          <p>
            Aktuelle Suchbegriffe, aktive Filter oder die DOC-Einstellung blenden alle Positionen
            aus. Passen Sie die Filter an oder deaktivieren Sie aktive Filterregeln.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="table-card">
      <div className="table-scroll">
        <table className="bom-table" style={{ width: Math.max(totalWidth, 980) }}>
          <colgroup>
            {columns.map((c) => (
              <col key={c.id} style={{ width: getWidth(c.id) }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <ResizableTh
                colId="objekt"
                width={getWidth('objekt')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
                title="Objekt (Hierarchie)"
              >
                Objekt
              </ResizableTh>
              <ResizableTh
                colId="bauteilnummer"
                width={getWidth('bauteilnummer')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
                title="Artikelnummer"
              >
                Art.nr.
              </ResizableTh>
              <ResizableTh
                colId="anzahl"
                width={getWidth('anzahl')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
                className="num-col"
                title="Menge je übergeordneter Baugruppe"
              >
                Anz.
              </ResizableTh>
              <ResizableTh
                colId="gesamt"
                width={getWidth('gesamt')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
                className="num-col"
                title="Gesamtmenge über alle Baugruppen-Ebenen"
              >
                Ges.
              </ResizableTh>
              <ResizableTh
                colId="bez1"
                width={getWidth('bez1')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
                title="Bezeichnung 1"
              >
                Bez. 1
              </ResizableTh>
              <ResizableTh
                colId="bez2"
                width={getWidth('bez2')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
                title="Bezeichnung 2 / Maße"
              >
                Bez. 2 / Maße
              </ResizableTh>
              <ResizableTh
                colId="beschr"
                width={getWidth('beschr')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
              >
                Beschreibung
              </ResizableTh>
              {extraHeaders.map((h) => (
                <ResizableTh
                  key={h}
                  colId={`extra_${h}`}
                  width={getWidth(`extra_${h}`)}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                >
                  {h}
                </ResizableTh>
              ))}
              <ResizableTh
                colId="beistell"
                width={getWidth('beistell')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
                style={{ textAlign: 'right' }}
              >
                Beistellteil
              </ResizableTh>
              <ResizableTh
                colId="buyer"
                width={getWidth('buyer')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
                title="Einkäufer / Beschaffung"
              >
                Einkäufer
              </ResizableTh>
              <ResizableTh
                colId="category"
                width={getWidth('category')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
              >
                Kategorie
              </ResizableTh>
              <ResizableTh
                colId="note"
                width={getWidth('note')}
                onStartResize={startResize}
                onResetColumn={resetColumn}
              >
                Hinweis
              </ResizableTh>
              {editMode && (
                <ResizableTh
                  colId="edit_actions"
                  width={getWidth('edit_actions')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  style={{ textAlign: 'center' }}
                  title="Position anhängen oder entfernen"
                >
                  Edit
                </ResizableTh>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { item } = row;
              const assignedBuyerId = row.isBeistellteil
                ? getItemBuyerId(item, beistellConfig)
                : null;
              const assignedCategoryId = row.isBeistellteil
                ? getItemCategoryId(item, beistellConfig)
                : null;
              const isPhantom =
                row.isBeistellteil &&
                row.hasVisibleChildren &&
                isItemPhantomAssembly(item, beistellConfig);
              const noteValue = getBeistellteilNote(item, beistellConfig);

              return (
                <BomRow
                  key={item.id}
                  item={item}
                  visibleChildrenCount={row.visibleChildrenCount}
                  hasVisibleChildren={row.hasVisibleChildren}
                  isExpanded={row.isExpanded}
                  isContextOnly={row.isContextOnly}
                  isBeistellteil={row.isBeistellteil}
                  isDirectlyMarkedBeistellteil={row.isDirectlyMarkedBeistellteil}
                  hasBeistellteilDescendant={row.hasBeistellteilDescendant}
                  coveredByObjekt={row.coveredByBeistellAncestor?.objekt ?? null}
                  coveredByName={row.coveredByBeistellAncestor?.bezeichnung1 ?? ''}
                  assignedBuyerId={assignedBuyerId}
                  assignedBuyerColor={
                    assignedBuyerId ? buyerColorById.get(assignedBuyerId) ?? null : null
                  }
                  assignedCategoryId={assignedCategoryId}
                  assignedCategoryColor={
                    assignedCategoryId ? categoryColorById.get(assignedCategoryId) ?? null : null
                  }
                  isPhantom={isPhantom}
                  noteValue={noteValue}
                  buyers={beistellConfig.buyers}
                  categories={beistellConfig.categories}
                  occurrenceCount={
                    item.bauteilnummer ? partOccurrenceCounts[item.bauteilnummer] ?? 1 : 1
                  }
                  beistellAssignScope={beistellAssignScope}
                  onToggleExpand={onToggleExpand}
                  onToggleBeistellteil={onToggleBeistellteil}
                  onTogglePhantomPart={onTogglePhantomPart}
                  onAssignBuyer={onAssignBuyer}
                  onAssignCategory={onAssignCategory}
                  onUpdateItemNote={onUpdateItemNote}
                  extraHeaders={extraHeaders}
                  editMode={editMode}
                  isEditableNewItem={editableNewItemIds.has(item.id)}
                  canMoveUp={canMoveUpIds.has(item.id)}
                  canMoveDown={canMoveDownIds.has(item.id)}
                  onChangeItemQuantity={onChangeItemQuantity}
                  onResetItemQuantity={onResetItemQuantity}
                  onRequestAppendChild={onRequestAppendChild}
                  onEditNewItem={onEditNewItem}
                  onReorderNewItem={onReorderNewItem}
                  onRemoveItem={onRemoveItem}
                  onRestoreItem={onRestoreItem}
                />
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="table-footer-bar">
        <span>
          Tipp: Spaltenränder in der Kopfzeile ziehen, um die Breite anzupassen (Doppelklick setzt
          einzelne Spalte zurück).
        </span>
        <button type="button" className="btn btn-sm" onClick={resetAllColumns}>
          <RotateCcw size={12} />
          Spaltenbreiten zurücksetzen
        </button>
      </div>
    </div>
  );
};
