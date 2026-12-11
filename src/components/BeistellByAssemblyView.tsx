import React, { useMemo } from 'react';
import { Layers, PackageCheck, PlusCircle, Trash2, RotateCcw, Users, Tags } from 'lucide-react';
import type { AssemblyBeistellEntry, AssemblyBeistellGroup, Buyer, Category } from '../types/bom';
import { UNASSIGNED_BUYER_ID, UNASSIGNED_CATEGORY_ID, formatQty } from '../utils/bomParser';
import { useColumnWidths, type ColumnDef } from '../hooks/useColumnWidths';
import { ResizableTh } from './ResizableTh';

interface BeistellByAssemblyViewProps {
  groups: AssemblyBeistellGroup[];
  hasAnyBeistellteile: boolean;
  buyers: Buyer[];
  categories: Category[];
  activeBuyerFilter: string | null;
  activeCategoryFilter: string | null;
  onChangeBuyerFilter: (buyerId: string | null) => void;
  onChangeCategoryFilter: (categoryId: string | null) => void;
  summaryLevel: number;
  maxSummaryLevel: number;
  onChangeSummaryLevel: (level: number) => void;
  onAssignBuyer: (keyOrPartNumber: string, buyerId: string | null) => void;
  onAssignCategory: (keyOrPartNumber: string, categoryId: string | null) => void;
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
  onChangeBuyerFilter,
  onChangeCategoryFilter,
  summaryLevel,
  maxSummaryLevel,
  onChangeSummaryLevel,
  onAssignBuyer,
  onAssignCategory,
  onRemoveEntry,
  onOpenBeistellModal,
  onOpenBuyerManager,
  onOpenCategoryManager,
}) => {
  const columns: ColumnDef[] = useMemo(
    () => [
      { id: 'objekt', defaultWidth: 108, minWidth: 72 },
      { id: 'bn', defaultWidth: 120, minWidth: 85 },
      { id: 'bez1', defaultWidth: 185, minWidth: 100 },
      { id: 'bez2', defaultWidth: 155, minWidth: 95 },
      { id: 'buyer', defaultWidth: 165, minWidth: 110 },
      { id: 'category', defaultWidth: 160, minWidth: 110 },
      { id: 'path', defaultWidth: 250, minWidth: 120 },
      { id: 'qtyBg', defaultWidth: 94, minWidth: 70 },
      { id: 'qtyTotal', defaultWidth: 94, minWidth: 70 },
      { id: 'note', defaultWidth: 145, minWidth: 90 },
      { id: 'actions', defaultWidth: 46, minWidth: 42 },
    ],
    []
  );

  const { getWidth, startResize, resetColumn, resetAllColumns, totalWidth } = useColumnWidths(
    'beistell_by_asm',
    columns
  );

  if (!hasAnyBeistellteile) {
    return (
      <div className="table-card">
        <div className="empty-state">
          <PackageCheck size={40} color="#d97706" />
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
              <Layers size={14} color="#d97706" />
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

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
                <Layers size={16} color="#d97706" />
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
                    <ResizableTh colId="objekt" width={getWidth('objekt')} onStartResize={startResize} onResetColumn={resetColumn}>
                      {summaryLevel > 0 ? 'Pos. / Anz.' : 'Objekt'}
                    </ResizableTh>
                    <ResizableTh colId="bn" width={getWidth('bn')} onStartResize={startResize} onResetColumn={resetColumn}>
                      Bauteilnummer
                    </ResizableTh>
                    <ResizableTh colId="bez1" width={getWidth('bez1')} onStartResize={startResize} onResetColumn={resetColumn}>
                      Bezeichnung 1
                    </ResizableTh>
                    <ResizableTh colId="bez2" width={getWidth('bez2')} onStartResize={startResize} onResetColumn={resetColumn}>
                      Bezeichnung 2 / Maße
                    </ResizableTh>
                    <ResizableTh colId="buyer" width={getWidth('buyer')} onStartResize={startResize} onResetColumn={resetColumn}>
                      Einkäufer / Beschaffung
                    </ResizableTh>
                    <ResizableTh colId="category" width={getWidth('category')} onStartResize={startResize} onResetColumn={resetColumn}>
                      Kategorie
                    </ResizableTh>
                    <ResizableTh colId="path" width={getWidth('path')} onStartResize={startResize} onResetColumn={resetColumn}>
                      Einbauort innerhalb der Baugruppe
                    </ResizableTh>
                    <ResizableTh
                      colId="qtyBg"
                      width={getWidth('qtyBg')}
                      onStartResize={startResize}
                      onResetColumn={resetColumn}
                      className="num-col"
                    >
                      Menge / BG
                    </ResizableTh>
                    <ResizableTh
                      colId="qtyTotal"
                      width={getWidth('qtyTotal')}
                      onStartResize={startResize}
                      onResetColumn={resetColumn}
                      className="num-col"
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
                            <span className="komplett-bg-tag">
                              <Layers size={10} /> Komplette Baugruppe
                            </span>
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
                        <td style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                          {entry.relativePath}
                        </td>
                        <td className="qty-cell qty-sub">{formatQty(entry.anzahlPerAssembly)}</td>
                        <td
                          className="qty-cell"
                          style={{ fontWeight: 700, color: 'var(--amber-dark)' }}
                        >
                          {formatQty(entry.totalAnzahl)}
                        </td>
                        <td style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{entry.note}</td>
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
