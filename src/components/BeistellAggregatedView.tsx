import React, { useEffect, useMemo, useState } from 'react';
import {
  PackageCheck,
  Trash2,
  PlusCircle,
  MapPin,
  Info,
  Layers,
  RotateCcw,
  Users,
  Tags,
  GitFork,
  Pencil,
  AlertTriangle,
  Eye,
  EyeOff,
} from 'lucide-react';
import type { AggregatedBeistellteil, Buyer, Category, SortMode } from '../types/bom';
import {
  UNASSIGNED_BUYER_ID,
  UNASSIGNED_CATEGORY_ID,
  formatPhantomContainedPartsText,
  formatQty,
} from '../utils/bomParser';
import { useColumnWidths, type ColumnDef } from '../hooks/useColumnWidths';
import { ResizableTh } from './ResizableTh';

interface PosNumberInputProps {
  value: number;
  isDuplicate: boolean;
  duplicateCount?: number;
  onCommit: (nextVal: number) => void;
}

const PosNumberInput: React.FC<PosNumberInputProps> = ({
  value,
  isDuplicate,
  duplicateCount,
  onCommit,
}) => {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = parseInt(draft.trim(), 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setDraft(String(value));
      return;
    }
    if (parsed !== value) {
      onCommit(parsed);
    } else {
      setDraft(String(value));
    }
  };

  return (
    <input
      type="number"
      min={1}
      step={1}
      className={`pos-num-edit-input mono ${isDuplicate ? 'is-duplicate' : ''}`}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(String(value));
          e.currentTarget.blur();
        }
      }}
      title={
        isDuplicate
          ? `Doppelte Positionsnummer ${value} (${duplicateCount}× vergeben) – bitte korrigieren`
          : 'Positionsnummer bearbeiten (Enter oder Klick außerhalb übernimmt)'
      }
      aria-label={`Positionsnummer ${value}`}
    />
  );
};

interface BeistellAggregatedViewProps {
  items: AggregatedBeistellteil[];
  allItemsForCounts: AggregatedBeistellteil[];
  buyers: Buyer[];
  categories: Category[];
  activeBuyerFilter: string | null;
  activeCategoryFilter: string | null;
  sortMode: SortMode;
  onChangeSortMode: (mode: SortMode) => void;
  onChangeBuyerFilter: (buyerId: string | null) => void;
  onChangeCategoryFilter: (categoryId: string | null) => void;
  onAssignBuyer: (keyOrPartNumber: string, buyerId: string | null) => void;
  onAssignCategory: (keyOrPartNumber: string, categoryId: string | null) => void;
  onTogglePhantomPart: (bauteilnummer: string) => void;
  allowDoubleCounting: boolean;
  onToggleAllowDoubleCounting: (allow: boolean) => void;
  showInstallationLocation: boolean;
  onToggleShowInstallationLocation: (show: boolean) => void;
  editMode: boolean;
  onExitEditMode: () => void;
  lieferPosMap: Map<string, number> | null;
  duplicatePosCounts: Map<number, number>;
  onChangeLieferPosNumber: (partKey: string, newPos: number) => void;
  affectedAssembliesCount: number;
  onUpdateNote: (keyOrPartNumber: string, note: string) => void;
  onRemoveAggregated: (agg: AggregatedBeistellteil) => void;
  onOpenBeistellModal: () => void;
  onOpenBuyerManager: () => void;
  onOpenCategoryManager: () => void;
}

export const BeistellAggregatedView: React.FC<BeistellAggregatedViewProps> = ({
  items,
  allItemsForCounts,
  buyers,
  categories,
  activeBuyerFilter,
  activeCategoryFilter,
  sortMode,
  onChangeSortMode,
  onChangeBuyerFilter,
  onChangeCategoryFilter,
  onAssignBuyer,
  onAssignCategory,
  onTogglePhantomPart,
  allowDoubleCounting,
  onToggleAllowDoubleCounting,
  showInstallationLocation,
  onToggleShowInstallationLocation,
  editMode,
  onExitEditMode,
  lieferPosMap,
  duplicatePosCounts,
  onChangeLieferPosNumber,
  affectedAssembliesCount,
  onUpdateNote,
  onRemoveAggregated,
  onOpenBeistellModal,
  onOpenBuyerManager,
  onOpenCategoryManager,
}) => {
  const toggleSort = (asc: SortMode, desc: SortMode, defaultDir: 'asc' | 'desc' = 'asc') => {
    if (sortMode === asc) onChangeSortMode(desc);
    else if (sortMode === desc) onChangeSortMode(asc);
    else onChangeSortMode(defaultDir === 'asc' ? asc : desc);
  };

  const isSupplierFiltered = activeBuyerFilter !== null && lieferPosMap !== null;

  const activeBuyerName = useMemo(() => {
    if (!activeBuyerFilter) return '';
    if (activeBuyerFilter === UNASSIGNED_BUYER_ID) return 'Nicht zugewiesen';
    return buyers.find((b) => b.id === activeBuyerFilter)?.name ?? activeBuyerFilter;
  }, [activeBuyerFilter, buyers]);

  // When filtered to a specific supplier and sorting by numbering, order rows by the exact Lieferabstimmung Excel Pos. number!
  const displayedItems = useMemo(() => {
    if (!isSupplierFiltered || !lieferPosMap) return items;
    if (sortMode !== 'numbering' && sortMode !== 'numbering_desc') return items;
    const dir = sortMode === 'numbering_desc' ? -1 : 1;
    return [...items].sort((a, b) => {
      const pa = lieferPosMap.get(a.key);
      const pb = lieferPosMap.get(b.key);
      if (pa !== undefined && pb !== undefined && pa !== pb) {
        return (pa - pb) * dir;
      }
      if (pa !== undefined && pb === undefined) return -1;
      if (pa === undefined && pb !== undefined) return 1;
      return a.bauteilnummer.localeCompare(b.bauteilnummer, 'de', { numeric: true });
    });
  }, [items, isSupplierFiltered, lieferPosMap, sortMode]);

  const columns: ColumnDef[] = useMemo(() => {
    const base: ColumnDef[] = [
      { id: 'pos', defaultWidth: editMode && isSupplierFiltered ? 68 : 52, minWidth: 42 },
      { id: 'bn', defaultWidth: 94, minWidth: 72 },
      { id: 'bez1', defaultWidth: 175, minWidth: 90 },
      { id: 'bez2', defaultWidth: 150, minWidth: 85 },
      { id: 'beschr', defaultWidth: 150, minWidth: 85 },
      { id: 'buyer', defaultWidth: 148, minWidth: 100 },
      { id: 'category', defaultWidth: 145, minWidth: 100 },
      { id: 'gesamt', defaultWidth: 76, minWidth: 60 },
    ];
    if (showInstallationLocation) {
      base.push({ id: 'usages', defaultWidth: 280, minWidth: 140 });
    }
    base.push(
      { id: 'note', defaultWidth: 165, minWidth: 95 },
      { id: 'actions', defaultWidth: 44, minWidth: 38 }
    );
    return base;
  }, [showInstallationLocation, editMode, isSupplierFiltered]);

  const { getWidth, startResize, resetColumn, resetAllColumns, totalWidth } = useColumnWidths(
    'beistell_agg',
    columns
  );

  const totalPieces = displayedItems.reduce((sum, item) => sum + item.totalAnzahl, 0);
  const totalOccurrences = displayedItems.reduce((sum, item) => sum + item.occurrencesCount, 0);
  const totalSubsumedPieces = displayedItems.reduce((sum, item) => sum + item.subsumedTotalAnzahl, 0);
  const totalSubsumedOccurrences = displayedItems.reduce(
    (sum, item) => sum + item.subsumedUsages.length,
    0
  );

  const buyerCounts = useMemo(() => {
    const counts: Record<string, number> = { [UNASSIGNED_BUYER_ID]: 0 };
    for (const b of buyers) counts[b.id] = 0;
    for (const it of allItemsForCounts) {
      if (it.buyerId && counts[it.buyerId] !== undefined) counts[it.buyerId] += 1;
      else counts[UNASSIGNED_BUYER_ID] += 1;
    }
    return counts;
  }, [allItemsForCounts, buyers]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { [UNASSIGNED_CATEGORY_ID]: 0 };
    for (const c of categories) counts[c.id] = 0;
    for (const it of allItemsForCounts) {
      if (it.categoryId && counts[it.categoryId] !== undefined) counts[it.categoryId] += 1;
      else counts[UNASSIGNED_CATEGORY_ID] += 1;
    }
    return counts;
  }, [allItemsForCounts, categories]);

  const duplicateSummaryList = useMemo(() => {
    if (!isSupplierFiltered || duplicatePosCounts.size === 0) return [];
    return Array.from(duplicatePosCounts.entries()).sort((a, b) => a[0] - b[0]);
  }, [isSupplierFiltered, duplicatePosCounts]);

  if (allItemsForCounts.length === 0) {
    return (
      <div className="table-card">
        <div className="empty-state">
          <PackageCheck size={40} color="#16a34a" />
          <h3>Noch keine Beistellteile definiert</h3>
          <p>
            Markieren Sie Teile direkt in der Gesamtstückliste über den Button{' '}
            <strong>„Beistellen“</strong> oder wählen Sie mehrere Artikel bequem über das
            Beistellteile-Popup aus.
          </p>
          <button type="button" className="btn btn-amber" onClick={onOpenBeistellModal}>
            <PlusCircle size={15} />
            Beistellteile definieren
          </button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Buyer filter bar */}
      <div className="toolbar-card" style={{ padding: '10px 14px' }}>
        <div className="toolbar-row" style={{ justifyContent: 'space-between' }}>
          <div className="buyer-filter-bar">
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-secondary)', marginRight: 4 }}>
              Einkäufer-Filter:
            </span>
            <button
              type="button"
              className={`buyer-filter-pill ${activeBuyerFilter === null ? 'active' : ''}`}
              onClick={() => onChangeBuyerFilter(null)}
            >
              Alle ({allItemsForCounts.length})
            </button>
            {buyers.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`buyer-filter-pill ${activeBuyerFilter === b.id ? 'active' : ''}`}
                style={
                  activeBuyerFilter === b.id
                    ? { background: b.color, borderColor: b.color, color: '#fff' }
                    : undefined
                }
                onClick={() =>
                  onChangeBuyerFilter(activeBuyerFilter === b.id ? null : b.id)
                }
              >
                <span
                  className="buyer-color-dot"
                  style={{
                    background: activeBuyerFilter === b.id ? '#fff' : b.color,
                  }}
                />
                {b.name} ({buyerCounts[b.id] ?? 0})
              </button>
            ))}
            <button
              type="button"
              className={`buyer-filter-pill ${activeBuyerFilter === UNASSIGNED_BUYER_ID ? 'active' : ''}`}
              onClick={() =>
                onChangeBuyerFilter(
                  activeBuyerFilter === UNASSIGNED_BUYER_ID ? null : UNASSIGNED_BUYER_ID
                )
              }
            >
              Nicht zugewiesen ({buyerCounts[UNASSIGNED_BUYER_ID] ?? 0})
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <label
              className={`checkbox-pill ${showInstallationLocation ? 'checked' : ''}`}
              style={{ fontSize: 12, padding: '4px 9px' }}
              title="Spalte „Verbaut in“ (Einbauort) im Webtool ein- oder ausblenden"
            >
              <input
                type="checkbox"
                checked={showInstallationLocation}
                onChange={(e) => onToggleShowInstallationLocation(e.target.checked)}
              />
              {showInstallationLocation ? <Eye size={13} /> : <EyeOff size={13} />}
              Einbauort anzeigen
            </label>
            <label
              className={`checkbox-pill ${allowDoubleCounting ? 'checked' : ''}`}
              style={{ fontSize: 12, padding: '4px 9px' }}
              title="Standardmäßig deaktiviert: Unterteile regulärer Komplett-Beistell-Baugruppen werden nicht doppelt gezählt. Phantombaugruppen werden immer aufgelöst, sodass ihre Bauteile zusammengezählt werden."
            >
              <input
                type="checkbox"
                checked={allowDoubleCounting}
                onChange={(e) => onToggleAllowDoubleCounting(e.target.checked)}
              />
              Doppelzählung zulassen
            </label>
            <button type="button" className="btn btn-sm" onClick={onOpenBuyerManager}>
              <Users size={13} color="#2563eb" />
              Einkäufer definieren
            </button>
            <button type="button" className="btn btn-sm" onClick={onOpenCategoryManager}>
              <Tags size={13} color="#7c3aed" />
              Kategorien definieren
            </button>
          </div>
        </div>

        {/* Category filter bar */}
        <div
          className="buyer-filter-bar"
          style={{ paddingTop: 6, borderTop: '1px dashed var(--border)' }}
        >
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: 'var(--ink-secondary)',
              marginRight: 4,
            }}
          >
            Kategorie-Filter:
          </span>
          <button
            type="button"
            className={`buyer-filter-pill ${activeCategoryFilter === null ? 'active' : ''}`}
            onClick={() => onChangeCategoryFilter(null)}
          >
            Alle ({allItemsForCounts.length})
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`buyer-filter-pill ${activeCategoryFilter === cat.id ? 'active' : ''}`}
              style={
                activeCategoryFilter === cat.id
                  ? { background: cat.color, borderColor: cat.color, color: '#fff' }
                  : undefined
              }
              onClick={() =>
                onChangeCategoryFilter(activeCategoryFilter === cat.id ? null : cat.id)
              }
            >
              <span
                className="buyer-color-dot"
                style={{ background: activeCategoryFilter === cat.id ? '#fff' : cat.color }}
              />
              {cat.name} ({categoryCounts[cat.id] ?? 0})
            </button>
          ))}
          <button
            type="button"
            className={`buyer-filter-pill ${activeCategoryFilter === UNASSIGNED_CATEGORY_ID ? 'active' : ''}`}
            onClick={() =>
              onChangeCategoryFilter(
                activeCategoryFilter === UNASSIGNED_CATEGORY_ID ? null : UNASSIGNED_CATEGORY_ID
              )
            }
          >
            Ohne Kategorie ({categoryCounts[UNASSIGNED_CATEGORY_ID] ?? 0})
          </button>
        </div>
      </div>

      {/* Edit Mode Banner for Lieferabstimmung Position Numbers */}
      {editMode && (
        <div className="edit-mode-banner">
          <div className="edit-mode-banner-left">
            <Pencil size={15} />
            <strong>Bearbeitungsmodus (Positionsnummern):</strong>
            {isSupplierFiltered ? (
              <span>
                Sie können die Export-Positionsnummern für <strong>{activeBuyerName}</strong> direkt
                in der Spalte <strong>Pos.</strong> anpassen (Enter oder Klick außerhalb übernimmt).
                Interne Korrekturen werden in der Revision <strong>nicht rot markiert</strong>.
              </span>
            ) : (
              <span>
                Wählen Sie oben einen einzelnen Einkäufer (z. B. STAG oder BBS), um die exportierten
                Lieferabstimmungs-Positionsnummern anzuzeigen und anzupassen.
              </span>
            )}
          </div>
          <div className="edit-mode-banner-actions">
            <button type="button" className="btn btn-sm" onClick={onExitEditMode}>
              Beenden
            </button>
          </div>
        </div>
      )}

      {/* Duplicate Position Number Warning Banner */}
      {duplicateSummaryList.length > 0 && (
        <div className="pos-duplicate-banner" role="alert">
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            <strong>Doppelte Positionsnummern bei {activeBuyerName}:</strong>{' '}
            {duplicateSummaryList.map(([pos, cnt]) => `Pos. ${pos} (${cnt}×)`).join(', ')} — bitte{' '}
            {editMode ? 'in der Spalte Pos. korrigieren' : 'im Bearbeitungsmodus korrigieren'}, um
            Fehler im Export zu vermeiden.
          </span>
        </div>
      )}

      <div className="summary-kpi-grid">
        <div className="kpi-card amber">
          <div className="kpi-value">{displayedItems.length}</div>
          <div className="kpi-label">Eindeutige Beistell-Artikel</div>
        </div>
        <div className="kpi-card amber">
          <div className="kpi-value">{formatQty(totalPieces)}</div>
          <div className="kpi-label">Gesamtstückzahl (summiert über alle BG)</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value">{totalOccurrences}</div>
          <div className="kpi-label">Einbaupositionen gesamt</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value">{affectedAssembliesCount}</div>
          <div className="kpi-label">Betroffene Hauptbaugruppen</div>
        </div>
      </div>

      {totalSubsumedOccurrences > 0 && (
        <div className="info-banner-amber">
          <Info size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            <strong>Doppelzählung automatisch verhindert:</strong> {totalSubsumedOccurrences}{' '}
            Unterposition{totalSubsumedOccurrences === 1 ? '' : 'en'} ({formatQty(totalSubsumedPieces)}{' '}
            Stk) sind bereits Bestandteil einer komplett gelieferten Beistell-Baugruppe und wurden
            daher <strong>nicht</strong> zur separaten Gesamtsumme hinzugezählt.
          </span>
        </div>
      )}

      <div className="table-card">
        <div className="table-scroll">
          <table className="bom-table" style={{ width: Math.max(totalWidth, 860) }}>
            <colgroup>
              {columns.map((c) => (
                <col key={c.id} style={{ width: getWidth(c.id) }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <ResizableTh
                  colId="pos"
                  width={getWidth('pos')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  sortActive={sortMode === 'numbering' || sortMode === 'numbering_desc'}
                  sortDirection={sortMode === 'numbering_desc' ? 'desc' : 'asc'}
                  onSort={() => toggleSort('numbering', 'numbering_desc')}
                  title={
                    isSupplierFiltered
                      ? `Exakte Export-Positionsnummer für ${activeBuyerName} (Klicken zum Sortieren)`
                      : 'Nach Stücklisten-Nummerierung sortieren'
                  }
                >
                  {isSupplierFiltered ? 'Pos.' : '#'}
                </ResizableTh>
                <ResizableTh
                  colId="bn"
                  width={getWidth('bn')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  sortActive={sortMode === 'partnumber_asc' || sortMode === 'partnumber_desc'}
                  sortDirection={sortMode === 'partnumber_desc' ? 'desc' : 'asc'}
                  onSort={() => toggleSort('partnumber_asc', 'partnumber_desc')}
                  title="Artikelnummer"
                >
                  Art.nr.
                </ResizableTh>
                <ResizableTh
                  colId="bez1"
                  width={getWidth('bez1')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  sortActive={sortMode === 'alpha_asc' || sortMode === 'alpha_desc'}
                  sortDirection={sortMode === 'alpha_desc' ? 'desc' : 'asc'}
                  onSort={() => toggleSort('alpha_asc', 'alpha_desc')}
                  title="Bezeichnung 1"
                >
                  Bez. 1
                </ResizableTh>
                <ResizableTh
                  colId="bez2"
                  width={getWidth('bez2')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  sortActive={sortMode === 'bez2_asc' || sortMode === 'bez2_desc'}
                  sortDirection={sortMode === 'bez2_desc' ? 'desc' : 'asc'}
                  onSort={() => toggleSort('bez2_asc', 'bez2_desc')}
                  title="Bezeichnung 2 / Maße"
                >
                  Bez. 2 / Maße
                </ResizableTh>
                <ResizableTh
                  colId="beschr"
                  width={getWidth('beschr')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  sortActive={sortMode === 'beschr_asc' || sortMode === 'beschr_desc'}
                  sortDirection={sortMode === 'beschr_desc' ? 'desc' : 'asc'}
                  onSort={() => toggleSort('beschr_asc', 'beschr_desc')}
                >
                  Beschreibung
                </ResizableTh>
                <ResizableTh
                  colId="buyer"
                  width={getWidth('buyer')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  sortActive={sortMode === 'buyer_asc' || sortMode === 'buyer_desc'}
                  sortDirection={sortMode === 'buyer_desc' ? 'desc' : 'asc'}
                  onSort={() => toggleSort('buyer_asc', 'buyer_desc')}
                  title="Einkäufer / Beschaffung"
                >
                  Einkäufer
                </ResizableTh>
                <ResizableTh
                  colId="category"
                  width={getWidth('category')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  sortActive={sortMode === 'category_asc' || sortMode === 'category_desc'}
                  sortDirection={sortMode === 'category_desc' ? 'desc' : 'asc'}
                  onSort={() => toggleSort('category_asc', 'category_desc')}
                >
                  Kategorie
                </ResizableTh>
                <ResizableTh
                  colId="gesamt"
                  width={getWidth('gesamt')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  className="num-col"
                  sortActive={sortMode === 'qty_desc' || sortMode === 'qty_asc'}
                  sortDirection={sortMode === 'qty_asc' ? 'asc' : 'desc'}
                  onSort={() => toggleSort('qty_asc', 'qty_desc', 'desc')}
                  title="Gesamtmenge"
                >
                  Gesamt
                </ResizableTh>
                {showInstallationLocation && (
                  <ResizableTh
                    colId="usages"
                    width={getWidth('usages')}
                    onStartResize={startResize}
                    onResetColumn={resetColumn}
                    title="Verbaut in (Baugruppen & Positionen)"
                  >
                    Verbaut in
                  </ResizableTh>
                )}
                <ResizableTh colId="note" width={getWidth('note')} onStartResize={startResize} onResetColumn={resetColumn}>
                  Hinweis
                </ResizableTh>
                <th style={{ width: getWidth('actions') }}></th>
              </tr>
            </thead>
            <tbody>
              {displayedItems.map((agg, index) => {
                const assignKey = agg.bauteilnummer || agg.usages[0]?.item.id || agg.key;
                const assignedBuyer = buyers.find((b) => b.id === agg.buyerId) ?? null;
                const assignedCategory = categories.find((c) => c.id === agg.categoryId) ?? null;

                const supplierPos = isSupplierFiltered && lieferPosMap ? lieferPosMap.get(agg.key) : undefined;
                const dupCount =
                  supplierPos !== undefined ? duplicatePosCounts.get(supplierPos) : undefined;
                const isDup = Boolean(dupCount && dupCount > 1);

                return (
                  <tr key={agg.key}>
                    <td
                      className={`mono ${isDup ? 'pos-cell-duplicate' : ''}`}
                      style={{ color: isSupplierFiltered ? 'var(--ink)' : 'var(--ink-muted)', fontWeight: isSupplierFiltered ? 700 : 400 }}
                    >
                      {isSupplierFiltered ? (
                        supplierPos === undefined ? (
                          <span
                            style={{ color: 'var(--ink-muted)', fontWeight: 400 }}
                            title="Phantombaugruppe – wird in der Lieferabstimmung in ihre Einzelteile aufgelöst"
                          >
                            —
                          </span>
                        ) : editMode ? (
                          <PosNumberInput
                            value={supplierPos}
                            isDuplicate={isDup}
                            duplicateCount={dupCount}
                            onCommit={(nextVal) => onChangeLieferPosNumber(agg.key, nextVal)}
                          />
                        ) : isDup ? (
                          <span
                            className="pos-dup-badge"
                            title={`Doppelte Positionsnummer ${supplierPos} (${dupCount}× vergeben) – bitte im Bearbeitungsmodus korrigieren`}
                          >
                            <AlertTriangle size={11} />
                            {supplierPos}
                          </span>
                        ) : (
                          <span>{supplierPos}</span>
                        )
                      ) : (
                        index + 1
                      )}
                    </td>
                    <td>
                      {agg.isDoc ? (
                        <span className="doc-badge">{agg.bauteilnummer}</span>
                      ) : agg.bauteilnummer ? (
                        <span className="part-num">{agg.bauteilnummer}</span>
                      ) : (
                        <span className="no-art-badge">ohne Artikelnr.</span>
                      )}
                    </td>
                    <td style={{ fontWeight: 600 }}>
                      <div>{agg.bezeichnung1 || '—'}</div>
                      {agg.isAssembly && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center', marginTop: 3 }}>
                          {agg.isPhantom ? (
                            <span
                              className="komplett-bg-tag"
                              style={{
                                marginTop: 0,
                                background: '#f3e8ff',
                                color: '#6b21a8',
                                borderColor: '#d8b4fe',
                              }}
                              title="Phantombaugruppe: Enthaltenen Bauteile werden einzeln aufgelistet & zusammengezählt."
                            >
                              <GitFork size={10} /> Phantombaugruppe
                            </span>
                          ) : (
                            <span className="komplett-bg-tag" style={{ marginTop: 0 }}>
                              <Layers size={10} /> Komplette Baugruppe
                            </span>
                          )}
                          {agg.bauteilnummer && (
                            <button
                              type="button"
                              className={`phantom-toggle-btn ${agg.isPhantom ? 'active' : ''}`}
                              style={{ marginTop: 0 }}
                              onClick={() => onTogglePhantomPart(agg.bauteilnummer)}
                              title="Phantombaugruppe umschalten: Als Phantom markierte Baugruppen werden auf der Liste als Phantom gekennzeichnet, ihre Bauteile werden einzeln mitgezählt und auf dem Ausdruck vermerkt."
                            >
                              <GitFork size={10} />
                              {agg.isPhantom ? 'Phantom ✓' : 'Als Phantom'}
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td style={{ color: 'var(--ink-secondary)' }}>{agg.bezeichnung2}</td>
                    <td style={{ color: 'var(--ink-muted)', fontSize: 12.5 }}>
                      {agg.beschreibung}
                    </td>
                    <td>
                      <select
                        className="buyer-select"
                        style={{
                          width: '100%',
                          borderColor: assignedBuyer ? assignedBuyer.color : undefined,
                          color: assignedBuyer ? assignedBuyer.color : 'var(--ink-muted)',
                        }}
                        value={agg.buyerId || ''}
                        onChange={(e) => onAssignBuyer(assignKey, e.target.value || null)}
                      >
                        <option value="">— offen —</option>
                        {buyers.map((b) => (
                          <option key={b.id} value={b.id} style={{ color: '#0f172a' }}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <select
                        className="buyer-select"
                        style={{
                          width: '100%',
                          borderColor: assignedCategory ? assignedCategory.color : undefined,
                          color: assignedCategory ? assignedCategory.color : 'var(--ink-muted)',
                        }}
                        value={agg.categoryId || ''}
                        onChange={(e) => onAssignCategory(assignKey, e.target.value || null)}
                      >
                        <option value="">— keine —</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id} style={{ color: '#0f172a' }}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td
                      className="qty-cell"
                      style={{
                        fontWeight: 700,
                        fontSize: 14,
                        color: 'var(--beistell-dark)',
                        background: 'var(--beistell-soft)',
                      }}
                    >
                      {formatQty(agg.totalAnzahl)}
                    </td>
                    {showInstallationLocation && (
                      <td>
                        <div className="usage-list">
                          {agg.usages.map((u) => (
                            <div key={u.item.id} className="usage-pill">
                              <MapPin size={11} color="#16a34a" style={{ flexShrink: 0 }} />
                              <span className="mono" style={{ fontWeight: 600 }}>
                                Pos {u.item.objekt}
                              </span>
                              <span className="usage-qty">({formatQty(u.totalAnzahl)} Stk)</span>
                              <span className="usage-path">{u.fullPath}</span>
                            </div>
                          ))}
                          {agg.isPhantom && agg.phantomChildren.length > 0 && (
                            <div
                              className="subsumed-hint-pill"
                              style={{
                                background: '#faf5ff',
                                borderColor: '#d8b4fe',
                                color: '#581c87',
                              }}
                            >
                              <GitFork size={11} style={{ flexShrink: 0, color: '#7c3aed' }} />
                              <span>{formatPhantomContainedPartsText(agg.phantomChildren)}</span>
                            </div>
                          )}
                          {agg.subsumedUsages.length > 0 && (
                            <div className="subsumed-hint-pill">
                              <Info size={11} style={{ flexShrink: 0 }} />
                              <span>
                                Nicht doppelt gezählt ({formatQty(agg.subsumedTotalAnzahl)} Stk bereits
                                in Beistell-BG):{' '}
                                {agg.subsumedUsages
                                  .map(
                                    (s) =>
                                      `Pos ${s.item.objekt} in BG ${s.coveredByAncestor.objekt} (${formatQty(s.totalAnzahl)} Stk)`
                                  )
                                  .join(', ')}
                              </span>
                            </div>
                          )}
                        </div>
                      </td>
                    )}
                    <td>
                      <input
                        type="text"
                        className="note-inline-input"
                        placeholder="z.B. Beistellung ab Lager..."
                        value={agg.note}
                        onChange={(e) => onUpdateNote(assignKey, e.target.value)}
                      />
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger-ghost"
                        title="Beistellteil-Markierung entfernen"
                        onClick={() => onRemoveAggregated(agg)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="table-footer-bar">
          <span>
            {isSupplierFiltered
              ? `Zeigt die exakten Export-Positionsnummern für ${activeBuyerName}. Spaltenbreiten per Ziehen anpassbar.`
              : 'Spaltenbreiten per Ziehen an der Kopfzeile anpassbar.'}
          </span>
          <button type="button" className="btn btn-sm" onClick={resetAllColumns}>
            <RotateCcw size={12} />
            Spaltenbreiten zurücksetzen
          </button>
        </div>
      </div>
    </div>
  );
};
