import React, { useMemo } from 'react';
import {
  Layers,
  PackageCheck,
  PlusCircle,
  Trash2,
  RotateCcw,
  Users,
  Tags,
  GitFork,
  Eye,
  EyeOff,
} from 'lucide-react';
import type { AssemblyBeistellEntry, AssemblyBeistellGroup, Buyer, Category, SortMode } from '../types/bom';
import {
  UNASSIGNED_BUYER_ID,
  UNASSIGNED_CATEGORY_ID,
  formatPhantomContainedPartsText,
  formatQty,
} from '../utils/bomParser';
import { useColumnWidths, type ColumnDef } from '../hooks/useColumnWidths';
import { ResizableTh } from './ResizableTh';

interface BeistellByAssemblyViewProps {
  groups: AssemblyBeistellGroup[];
  hasAnyBeistellteile: boolean;
  buyers: Buyer[];
  categories: Category[];
  activeBuyerFilter: string | null;
  activeCategoryFilter: string | null;
  sortMode: SortMode;
  onChangeSortMode: (mode: SortMode) => void;
  onChangeBuyerFilter: (buyerId: string | null) => void;
  onChangeCategoryFilter: (categoryId: string | null) => void;
  summaryLevel: number;
  maxSummaryLevel: number;
  onChangeSummaryLevel: (level: number) => void;
  onAssignBuyer: (keyOrPartNumber: string, buyerId: string | null) => void;
  onAssignCategory: (keyOrPartNumber: string, categoryId: string | null) => void;
  onUpdateNote: (keyOrPartNumber: string, note: string) => void;
  onTogglePhantomPart: (bauteilnummer: string) => void;
  allowDoubleCounting: boolean;
  onToggleAllowDoubleCounting: (allow: boolean) => void;
  showInstallationLocation: boolean;
  onToggleShowInstallationLocation: (show: boolean) => void;
  onRemoveEntry: (entry: AssemblyBeistellEntry) => void;
  onOpenBeistellModal: () => void;
  onOpenBuyerManager: () => void;
  onOpenCategoryManager: () => void;
}

export const BeistellByAssemblyView: React.FC<BeistellByAssemblyViewProps> = ({
  groups,
  hasAnyBeistellteile,
  buyers,
  categories,
  activeBuyerFilter,
  activeCategoryFilter,
  sortMode,
  onChangeSortMode,
  onChangeBuyerFilter,
  onChangeCategoryFilter,
  summaryLevel,
  maxSummaryLevel,
  onChangeSummaryLevel,
  onAssignBuyer,
  onAssignCategory,
  onUpdateNote,
  onTogglePhantomPart,
  allowDoubleCounting,
  onToggleAllowDoubleCounting,
  showInstallationLocation,
  onToggleShowInstallationLocation,
  onRemoveEntry,
  onOpenBeistellModal,
  onOpenBuyerManager,
  onOpenCategoryManager,
}) => {
  const toggleSort = (asc: SortMode, desc: SortMode, defaultDir: 'asc' | 'desc' = 'asc') => {
    if (sortMode === asc) onChangeSortMode(desc);
    else if (sortMode === desc) onChangeSortMode(asc);
    else onChangeSortMode(defaultDir === 'asc' ? asc : desc);
  };
  const columns: ColumnDef[] = useMemo(() => {
    const cols: ColumnDef[] = [
      { id: 'objekt', defaultWidth: 96, minWidth: 68 },
      { id: 'bn', defaultWidth: 94, minWidth: 72 },
      { id: 'bez1', defaultWidth: 175, minWidth: 90 },
      { id: 'bez2', defaultWidth: 150, minWidth: 85 },
      { id: 'buyer', defaultWidth: 148, minWidth: 100 },
      { id: 'category', defaultWidth: 145, minWidth: 100 },
    ];
    if (showInstallationLocation) {
      cols.push({ id: 'path', defaultWidth: 225, minWidth: 110 });
    }
    cols.push(
      { id: 'qtyBg', defaultWidth: 74, minWidth: 60 },
      { id: 'qtyTotal', defaultWidth: 74, minWidth: 60 },
      { id: 'note', defaultWidth: 155, minWidth: 95 },
      { id: 'actions', defaultWidth: 44, minWidth: 38 }
    );
    return cols;
  }, [showInstallationLocation]);

  const { getWidth, startResize, resetColumn, resetAllColumns, totalWidth } = useColumnWidths(
    'beistell_by_asm',
    columns
  );

  if (!hasAnyBeistellteile) {
    return (
      <div className="table-card">
        <div className="empty-state">
          <PackageCheck size={40} color="#16a34a" />
          <h3>Noch keine Beistellteile nach Baugruppen vorhanden</h3>
          <p>
            Sobald Sie Beistellteile definieren, werden diese hier sauber nach Baugruppen getrennt
            und auf Wunsch bis zu einer gewählten Ebene aufsummiert dargestellt.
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
      {/* Rollup Level + Buyer Filter Bar */}
      <div className="toolbar-card" style={{ padding: '10px 14px' }}>
        <div className="toolbar-row" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div className="control-group">
              <Layers size={14} color="#16a34a" />
              <label htmlFor="asm-summary-level">Aufsummieren bis Ebene:</label>
              <select
                id="asm-summary-level"
                className="select-input"
                value={summaryLevel}
                onChange={(e) => onChangeSummaryLevel(Number(e.target.value))}
              >
                <option value={1}>Ebene 1 – pro Hauptbaugruppe / Bandelement aufsummiert</option>
                {Array.from({ length: Math.max(0, maxSummaryLevel - 1) }).map((_, i) => {
                  const lvl = i + 2;
                  return (
                    <option key={lvl} value={lvl}>
                      Ebene {lvl} – pro Unterbaugruppe (Ebene {lvl}) aufsummiert
                    </option>
                  );
                })}
                <option value={0}>Alle Einzelpositionen (nicht aufsummiert)</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <label
              className={`checkbox-pill ${showInstallationLocation ? 'checked' : ''}`}
              style={{ fontSize: 12, padding: '4px 9px' }}
              title="Spalte „Einbauort“ im Webtool ein- oder ausblenden"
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
              title="Standardmäßig deaktiviert: Unterteile regulärer Komplett-Beistell-Baugruppen werden nicht doppelt gezählt. Phantombaugruppen werden immer aufgelöst."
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
            <button type="button" className="btn btn-sm" onClick={resetAllColumns}>
              <RotateCcw size={12} />
              Spaltenbreiten zurücksetzen
            </button>
          </div>
        </div>

        <div className="buyer-filter-bar" style={{ paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)', marginRight: 4 }}>
            Einkäufer:
          </span>
          <button
            type="button"
            className={`buyer-filter-pill ${activeBuyerFilter === null ? 'active' : ''}`}
            onClick={() => onChangeBuyerFilter(null)}
          >
            Alle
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
              onClick={() => onChangeBuyerFilter(activeBuyerFilter === b.id ? null : b.id)}
            >
              <span
                className="buyer-color-dot"
                style={{ background: activeBuyerFilter === b.id ? '#fff' : b.color }}
              />
              {b.name}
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
            Nicht zugewiesen
          </button>
        </div>

        <div className="buyer-filter-bar" style={{ paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)', marginRight: 4 }}>
            Kategorie:
          </span>
          <button
            type="button"
            className={`buyer-filter-pill ${activeCategoryFilter === null ? 'active' : ''}`}
            onClick={() => onChangeCategoryFilter(null)}
          >
            Alle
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
              {cat.name}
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
            Ohne Kategorie
          </button>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="table-card">
          <div className="empty-state">
            <h3>Keine Beistellteile für den gewählten Einkäufer-Filter</h3>
            <p>Wählen Sie oben einen anderen Einkäufer oder „Alle“.</p>
          </div>
        </div>
      ) : (
        groups.map((group) => (
          <div key={group.assemblyItem.id} className="assembly-group-card">
            <div className="assembly-group-header">
              <div className="assembly-group-title">
                <Layers size={16} color="#16a34a" />
                <span className="mono" style={{ color: 'var(--primary)' }}>
                  Pos {group.assemblyItem.objekt}
                </span>
                {group.assemblyItem.bauteilnummer && (
                  <span className="mono" style={{ color: 'var(--ink-secondary)', fontSize: 13 }}>
                    [{group.assemblyItem.bauteilnummer}]
                  </span>
                )}
                <span>{group.assemblyItem.bezeichnung1}</span>
                {group.assemblyItem.bezeichnung2 && (
                  <span style={{ fontWeight: 400, color: 'var(--ink-muted)', fontSize: 13 }}>
                    — {group.assemblyItem.bezeichnung2}
                  </span>
                )}
                {group.assemblyPathLabel && (
                  <span style={{ fontWeight: 400, color: 'var(--ink-muted)', fontSize: 11.5 }}>
                    ({group.assemblyPathLabel})
                  </span>
                )}
              </div>
              <div className="stats-strip">
                <span className="stat-pill">
                  BG-Menge: <strong>{formatQty(group.assemblyItem.totalAnzahl)}×</strong>
                </span>
                <span className="stat-pill amber">
                  <strong>{group.entries.length}</strong> {summaryLevel > 0 ? 'Artikel' : 'Positionen'} ·{' '}
                  <strong>{formatQty(group.totalPieces)} Stk</strong> Beistellung
                </span>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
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
                      sortActive={sortMode === 'numbering' || sortMode === 'numbering_desc'}
                      sortDirection={sortMode === 'numbering_desc' ? 'desc' : 'asc'}
                      onSort={() => toggleSort('numbering', 'numbering_desc')}
                    >
                      {summaryLevel > 0 ? 'Pos. / Anz.' : 'Objekt'}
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
                    {showInstallationLocation && (
                      <ResizableTh
                        colId="path"
                        width={getWidth('path')}
                        onStartResize={startResize}
                        onResetColumn={resetColumn}
                        title="Einbauort innerhalb der Baugruppe"
                      >
                        Einbauort
                      </ResizableTh>
                    )}
                    <ResizableTh
                      colId="qtyBg"
                      width={getWidth('qtyBg')}
                      onStartResize={startResize}
                      onResetColumn={resetColumn}
                      className="num-col"
                      sortActive={sortMode === 'qty_bg_desc' || sortMode === 'qty_bg_asc'}
                      sortDirection={sortMode === 'qty_bg_asc' ? 'asc' : 'desc'}
                      onSort={() => toggleSort('qty_bg_asc', 'qty_bg_desc', 'desc')}
                      title="Menge je Baugruppe"
                    >
                      Anz./BG
                    </ResizableTh>
                    <ResizableTh
                      colId="qtyTotal"
                      width={getWidth('qtyTotal')}
                      onStartResize={startResize}
                      onResetColumn={resetColumn}
                      className="num-col"
                      sortActive={sortMode === 'qty_desc' || sortMode === 'qty_asc'}
                      sortDirection={sortMode === 'qty_asc' ? 'asc' : 'desc'}
                      onSort={() => toggleSort('qty_asc', 'qty_desc', 'desc')}
                    >
                      Gesamt
                    </ResizableTh>
                    <ResizableTh colId="note" width={getWidth('note')} onStartResize={startResize} onResetColumn={resetColumn}>
                      Hinweis
                    </ResizableTh>
                    <th style={{ width: getWidth('actions') }}></th>
                  </tr>
                </thead>
                <tbody>
                  {group.entries.map((entry) => {
                    const assignKey = entry.item.bauteilnummer || entry.item.id;
                    const assignedBuyer = buyers.find((b) => b.id === entry.buyerId) ?? null;
                    const assignedCategory =
                      categories.find((c) => c.id === entry.categoryId) ?? null;
                    return (
                      <tr key={entry.rowKey}>
                        <td className="mono" style={{ fontWeight: 600 }}>
                          {entry.sourceItems.length > 1
                            ? `${entry.sourceItems.length}× verbaut`
                            : entry.item.objekt}
                        </td>
                        <td>
                          {entry.item.isDoc ? (
                            <span className="doc-badge">{entry.item.bauteilnummer}</span>
                          ) : (
                            <span className="part-num">{entry.item.bauteilnummer || '—'}</span>
                          )}
                        </td>
                        <td style={{ fontWeight: 500 }}>
                          <div>{entry.item.bezeichnung1}</div>
                          {entry.isCompleteAssembly && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center', marginTop: 3 }}>
                              {entry.isPhantom ? (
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
                              {entry.item.bauteilnummer && (
                                <button
                                  type="button"
                                  className={`phantom-toggle-btn ${entry.isPhantom ? 'active' : ''}`}
                                  style={{ marginTop: 0 }}
                                  onClick={() => onTogglePhantomPart(entry.item.bauteilnummer)}
                                  title="Phantombaugruppe umschalten: Als Phantom markierte Baugruppen werden auf der Liste als Phantom gekennzeichnet, ihre Bauteile werden einzeln mitgezählt und auf dem Ausdruck vermerkt."
                                >
                                  <GitFork size={10} />
                                  {entry.isPhantom ? 'Phantom ✓' : 'Als Phantom'}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td style={{ color: 'var(--ink-secondary)' }}>{entry.item.bezeichnung2}</td>
                        <td>
                          <select
                            className="buyer-select"
                            style={{
                              width: '100%',
                              borderColor: assignedBuyer ? assignedBuyer.color : undefined,
                              color: assignedBuyer ? assignedBuyer.color : 'var(--ink-muted)',
                            }}
                            value={entry.buyerId || ''}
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
                            value={entry.categoryId || ''}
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
                        {showInstallationLocation && (
                          <td style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                            <div>{entry.relativePath}</div>
                            {entry.isPhantom && entry.phantomChildren.length > 0 && (
                              <div
                                className="subsumed-hint-pill"
                                style={{
                                  marginTop: 4,
                                  background: '#faf5ff',
                                  borderColor: '#d8b4fe',
                                  color: '#581c87',
                                }}
                              >
                                <GitFork size={11} style={{ flexShrink: 0, color: '#7c3aed' }} />
                                <span>{formatPhantomContainedPartsText(entry.phantomChildren)}</span>
                              </div>
                            )}
                          </td>
                        )}
                        <td className="qty-cell qty-sub">{formatQty(entry.anzahlPerAssembly)}</td>
                        <td
                          className="qty-cell"
                          style={{ fontWeight: 700, color: 'var(--beistell-dark)' }}
                        >
                          {formatQty(entry.totalAnzahl)}
                        </td>
                        <td>
                          <input
                            type="text"
                            className="note-inline-input"
                            style={{ minWidth: 90 }}
                            placeholder="Hinweis…"
                            value={entry.note}
                            onChange={(e) => onUpdateNote(assignKey, e.target.value)}
                          />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-ghost"
                            title="Aus Beistellteilen entfernen"
                            onClick={() => onRemoveEntry(entry)}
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
          </div>
        ))
      )}
    </div>
  );
};
