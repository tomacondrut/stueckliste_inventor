import React, { useMemo } from 'react';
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
} from 'lucide-react';
import type { AggregatedBeistellteil, Buyer, Category } from '../types/bom';
import { UNASSIGNED_BUYER_ID, UNASSIGNED_CATEGORY_ID, formatQty } from '../utils/bomParser';
import { useColumnWidths, type ColumnDef } from '../hooks/useColumnWidths';
import { ResizableTh } from './ResizableTh';

interface BeistellAggregatedViewProps {
  items: AggregatedBeistellteil[];
  allItemsForCounts: AggregatedBeistellteil[];
  buyers: Buyer[];
  categories: Category[];
  activeBuyerFilter: string | null;
  activeCategoryFilter: string | null;
  onChangeBuyerFilter: (buyerId: string | null) => void;
  onChangeCategoryFilter: (categoryId: string | null) => void;
  onAssignBuyer: (keyOrPartNumber: string, buyerId: string | null) => void;
  onAssignCategory: (keyOrPartNumber: string, categoryId: string | null) => void;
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
  onChangeBuyerFilter,
  onChangeCategoryFilter,
  onAssignBuyer,
  onAssignCategory,
  affectedAssembliesCount,
  onUpdateNote,
  onRemoveAggregated,
  onOpenBeistellModal,
  onOpenBuyerManager,
  onOpenCategoryManager,
}) => {
  const columns: ColumnDef[] = useMemo(
    () => [
      { id: 'pos', defaultWidth: 52, minWidth: 42 },
      { id: 'bn', defaultWidth: 120, minWidth: 85 },
      { id: 'bez1', defaultWidth: 185, minWidth: 100 },
      { id: 'bez2', defaultWidth: 155, minWidth: 95 },
      { id: 'beschr', defaultWidth: 155, minWidth: 95 },
      { id: 'buyer', defaultWidth: 165, minWidth: 110 },
      { id: 'category', defaultWidth: 160, minWidth: 110 },
      { id: 'gesamt', defaultWidth: 98, minWidth: 75 },
      { id: 'usages', defaultWidth: 320, minWidth: 150 },
      { id: 'note', defaultWidth: 160, minWidth: 100 },
      { id: 'actions', defaultWidth: 48, minWidth: 42 },
    ],
    []
  );

  const { getWidth, startResize, resetColumn, resetAllColumns, totalWidth } = useColumnWidths(
    'beistell_agg',
    columns
  );

  const totalPieces = items.reduce((sum, item) => sum + item.totalAnzahl, 0);
  const totalOccurrences = items.reduce((sum, item) => sum + item.occurrencesCount, 0);
  const totalSubsumedPieces = items.reduce((sum, item) => sum + item.subsumedTotalAnzahl, 0);
  const totalSubsumedOccurrences = items.reduce(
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

  if (allItemsForCounts.length === 0) {
    return (
      <div className="table-card">
        <div className="empty-state">
          <PackageCheck size={40} color="#d97706" />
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
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
      <div className="summary-kpi-grid">
        <div className="kpi-card amber">
          <div className="kpi-value">{items.length}</div>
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
          <table className="bom-table" style={{ width: Math.max(totalWidth, 980) }}>
            <colgroup>
              {columns.map((c) => (
                <col key={c.id} style={{ width: getWidth(c.id) }} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <ResizableTh colId="pos" width={getWidth('pos')} onStartResize={startResize} onResetColumn={resetColumn}>
                  #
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
                <ResizableTh colId="beschr" width={getWidth('beschr')} onStartResize={startResize} onResetColumn={resetColumn}>
                  Beschreibung
                </ResizableTh>
                <ResizableTh colId="buyer" width={getWidth('buyer')} onStartResize={startResize} onResetColumn={resetColumn}>
                  Einkäufer / Beschaffung
                </ResizableTh>
                <ResizableTh colId="category" width={getWidth('category')} onStartResize={startResize} onResetColumn={resetColumn}>
                  Kategorie
                </ResizableTh>
                <ResizableTh
                  colId="gesamt"
                  width={getWidth('gesamt')}
                  onStartResize={startResize}
                  onResetColumn={resetColumn}
                  className="num-col"
                >
                  Gesamtmenge
                </ResizableTh>
                <ResizableTh colId="usages" width={getWidth('usages')} onStartResize={startResize} onResetColumn={resetColumn}>
                  Verbaut in (Baugruppen & Positionen)
                </ResizableTh>
                <ResizableTh colId="note" width={getWidth('note')} onStartResize={startResize} onResetColumn={resetColumn}>
                  Hinweis (PDF)
                </ResizableTh>
                <th style={{ width: getWidth('actions') }}></th>
              </tr>
            </thead>
            <tbody>
              {items.map((agg, index) => {
                const assignKey = agg.bauteilnummer || agg.usages[0]?.item.id || agg.key;
                const assignedBuyer = buyers.find((b) => b.id === agg.buyerId) ?? null;
                const assignedCategory = categories.find((c) => c.id === agg.categoryId) ?? null;
                return (
                  <tr key={agg.key}>
                    <td className="mono" style={{ color: 'var(--ink-muted)' }}>
                      {index + 1}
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
                        <span className="komplett-bg-tag">
                          <Layers size={10} /> Komplette Baugruppe
                        </span>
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
                        color: 'var(--amber-dark)',
                        background: 'var(--amber-soft)',
                      }}
                    >
                      {formatQty(agg.totalAnzahl)}
                    </td>
                    <td>
                      <div className="usage-list">
                        {agg.usages.map((u) => (
                          <div key={u.item.id} className="usage-pill">
                            <MapPin size={11} color="#d97706" style={{ flexShrink: 0 }} />
                            <span className="mono" style={{ fontWeight: 600 }}>
                              Pos {u.item.objekt}
                            </span>
                            <span className="usage-qty">({formatQty(u.totalAnzahl)} Stk)</span>
                            <span className="usage-path">{u.fullPath}</span>
                          </div>
                        ))}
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
          <span>Spaltenbreiten per Ziehen an der Kopfzeile anpassbar.</span>
          <button type="button" className="btn btn-sm" onClick={resetAllColumns}>
            <RotateCcw size={12} />
            Spaltenbreiten zurücksetzen
          </button>
        </div>
      </div>
    </div>
  );
};
