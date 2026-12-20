import React, { useMemo, useState } from 'react';
import {
  Wrench,
  SlidersHorizontal,
  FileDown,
  MapPin,
  Layers,
  RotateCcw,
  X,
  PackageCheck,
  Eye,
  EyeOff,
} from 'lucide-react';
import type {
  AggregatedFastener,
  Buyer,
  Category,
  FastenerConfig,
  FastenerScopeMode,
  SortMode,
} from '../types/bom';
import { formatQty } from '../utils/bomParser';
import { useColumnWidths, type ColumnDef } from '../hooks/useColumnWidths';
import { ResizableTh } from './ResizableTh';

interface FastenersViewProps {
  items: AggregatedFastener[];
  fastenerConfig: FastenerConfig;
  buyers: Buyer[];
  categories: Category[];
  sortMode: SortMode;
  onChangeSortMode: (mode: SortMode) => void;
  showInstallationLocation: boolean;
  onToggleShowInstallationLocation: (show: boolean) => void;
  onChangeScopeMode: (mode: FastenerScopeMode) => void;
  onRemoveKeyword: (kw: string) => void;
  onOpenFilterModal: () => void;
  onExportFastenersPdf: () => void;
  onUpdateNote: (keyOrPartNumber: string, note: string) => void;
  onAssignAllToBeistellteile: (buyerId: string | null, categoryId: string | null) => void;
}

export const FastenersView: React.FC<FastenersViewProps> = ({
  items,
  fastenerConfig,
  buyers,
  categories,
  sortMode,
  onChangeSortMode,
  showInstallationLocation,
  onToggleShowInstallationLocation,
  onChangeScopeMode,
  onRemoveKeyword,
  onOpenFilterModal,
  onExportFastenersPdf,
  onUpdateNote,
  onAssignAllToBeistellteile,
}) => {
  const toggleSort = (asc: SortMode, desc: SortMode, defaultDir: 'asc' | 'desc' = 'asc') => {
    if (sortMode === asc) onChangeSortMode(desc);
    else if (sortMode === desc) onChangeSortMode(asc);
    else onChangeSortMode(defaultDir === 'asc' ? asc : desc);
  };
  const defaultFastenerBuyer =
    buyers.find((b) => b.name.toLowerCase().includes('zwischen'))?.id ?? buyers[0]?.id ?? '';
  const defaultFastenerCat =
    categories.find((c) => c.name.toLowerCase().includes('befestig'))?.id ?? categories[0]?.id ?? '';

  const [targetBuyerId, setTargetBuyerId] = useState<string>(defaultFastenerBuyer);
  const [targetCategoryId, setTargetCategoryId] = useState<string>(defaultFastenerCat);
  const [assignedFeedback, setAssignedFeedback] = useState<string | null>(null);
  const effectiveTargetBuyerId = buyers.some((b) => b.id === targetBuyerId) ? targetBuyerId : '';
  const effectiveTargetCategoryId = categories.some((c) => c.id === targetCategoryId)
    ? targetCategoryId
    : '';
  const columns: ColumnDef[] = useMemo(() => {
    const cols: ColumnDef[] = [
      { id: 'pos', defaultWidth: 46, minWidth: 38 },
      { id: 'bn', defaultWidth: 94, minWidth: 72 },
      { id: 'bez1', defaultWidth: 175, minWidth: 90 },
      { id: 'bez2', defaultWidth: 165, minWidth: 90 },
      { id: 'beschr', defaultWidth: 195, minWidth: 90 },
      { id: 'gesamt', defaultWidth: 92, minWidth: 68 },
    ];
    if (showInstallationLocation) {
      cols.push({ id: 'usages', defaultWidth: 300, minWidth: 140 });
    }
    cols.push({ id: 'note', defaultWidth: 160, minWidth: 95 });
    return cols;
  }, [showInstallationLocation]);

  const { getWidth, startResize, resetColumn, resetAllColumns, totalWidth } = useColumnWidths(
    'fasteners_list',
    columns
  );

  const totalPieces = items.reduce((s, x) => s + x.totalAnzahl, 0);
  const totalInBgPieces = items.reduce((s, x) => s + x.inBeistellBgAnzahl, 0);
  const totalOutsideBgPieces = items.reduce((s, x) => s + x.outsideBeistellBgAnzahl, 0);
  const totalOccurrences = items.reduce((s, x) => s + x.occurrencesCount, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Dedicated Fastener Filter & Scope Bar */}
      <div className="toolbar-card">
        <div className="toolbar-row" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#0f766e', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Wrench size={15} />
              Mengenumfang:
            </span>
            <div className="scope-segmented" role="group" aria-label="Mengenumfang Befestigungsmaterial">
              <button
                type="button"
                className={`scope-seg-btn ${fastenerConfig.scopeMode === 'outside_beistell_bg' ? 'active' : ''}`}
                onClick={() => onChangeScopeMode('outside_beistell_bg')}
                title="Standard: Schrauben & Befestigungsteile innerhalb kompletter Beistell-Baugruppen werden nicht mitgezählt (Lieferant ermittelt diese selbst)"
              >
                Ohne komplette Beistell-BG (Standard)
              </button>
              <button
                type="button"
                className={`scope-seg-btn ${fastenerConfig.scopeMode === 'all' ? 'active' : ''}`}
                onClick={() => onChangeScopeMode('all')}
                title="Zählt ausnahmslos alle Befestigungsteile über die gesamte Stückliste (inkl. innerhalb von Beistell-Baugruppen)"
              >
                Alle Positionen (Gesamtsumme)
              </button>
              <button
                type="button"
                className={`scope-seg-btn ${fastenerConfig.scopeMode === 'inside_beistell_bg' ? 'active' : ''}`}
                onClick={() => onChangeScopeMode('inside_beistell_bg')}
                title="Nur Befestigungsmaterial innerhalb markierter Beistell-Baugruppen"
              >
                Nur in Beistell-BG
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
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
            <button type="button" className="btn" onClick={onOpenFilterModal}>
              <SlidersHorizontal size={14} color="#0d9488" />
              Befestigungsmaterial-Filter bearbeiten
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ background: '#0d9488', borderColor: '#0d9488' }}
              disabled={items.length === 0}
              onClick={onExportFastenersPdf}
            >
              <FileDown size={14} />
              Schraubenliste exportieren (PDF / Excel)
            </button>
          </div>
        </div>

        <div className="active-filters-strip" style={{ paddingTop: 8 }}>
          <span style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>
            Filter-Begriffe:
          </span>
          {fastenerConfig.keywords.length === 0 ? (
            <span style={{ color: 'var(--ink-muted)', fontStyle: 'italic' }}>
              Keine Begriffe definiert – klicken Sie auf „Befestigungsmaterial-Filter bearbeiten“.
            </span>
          ) : (
            fastenerConfig.keywords.map((kw) => (
              <span key={kw} className="keyword-chip">
                {kw}
                <button
                  type="button"
                  onClick={() => onRemoveKeyword(kw)}
                  title="Suchbegriff entfernen"
                >
                  <X size={12} />
                </button>
              </span>
            ))
          )}
          {fastenerConfig.excludedPartKeys.length > 0 && (
            <span className="stat-pill">
              {fastenerConfig.excludedPartKeys.length} Artikel manuell ausgeschlossen
            </span>
          )}
        </div>

        {/* 1-click handoff to Beistellteile + Einkäufer + Kategorie for Lieferabstimmung */}
        {items.length > 0 && (
          <div
            className="toolbar-row"
            style={{
              paddingTop: 8,
              borderTop: '1px dashed var(--border)',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                Für Lieferabstimmung übernehmen:
              </span>
              <select
                className="select-input"
                style={{ fontSize: 12, padding: '4px 8px' }}
                value={effectiveTargetBuyerId}
                onChange={(e) => setTargetBuyerId(e.target.value)}
                title="Einkäufer / Lieferant für dieses Befestigungsmaterial"
              >
                <option value="">— Einkäufer wählen —</option>
                {buyers.map((b) => (
                  <option key={b.id} value={b.id}>
                    Einkäufer: {b.name}
                  </option>
                ))}
              </select>
              <select
                className="select-input"
                style={{ fontSize: 12, padding: '4px 8px' }}
                value={effectiveTargetCategoryId}
                onChange={(e) => setTargetCategoryId(e.target.value)}
                title="Kategorie für dieses Befestigungsmaterial"
              >
                <option value="">— Kategorie wählen —</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kategorie: {c.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm btn-amber"
                onClick={() => {
                  onAssignAllToBeistellteile(
                    effectiveTargetBuyerId || null,
                    effectiveTargetCategoryId || null
                  );
                  setAssignedFeedback(
                    `${items.length} Befestigungsartikel als Beistellteile zugewiesen.`
                  );
                  setTimeout(() => setAssignedFeedback(null), 4000);
                }}
              >
                <PackageCheck size={13} />
                Alle {items.length} Artikel zu Beistellteilen zuweisen
              </button>
            </div>
            {assignedFeedback && (
              <span style={{ fontSize: 12, fontWeight: 600, color: '#166534' }}>
                ✓ {assignedFeedback}
              </span>
            )}
          </div>
        )}
      </div>

      {/* KPIs */}
      <div className="summary-kpi-grid">
        <div className="kpi-card teal">
          <div className="kpi-value">{items.length}</div>
          <div className="kpi-label">Eindeutige Befestigungsartikel</div>
        </div>
        <div className="kpi-card teal">
          <div className="kpi-value">{formatQty(totalPieces)}</div>
          <div className="kpi-label">
            {fastenerConfig.scopeMode === 'all'
              ? 'Gesamtstückzahl (alle Positionen, ohne Abzug)'
              : fastenerConfig.scopeMode === 'inside_beistell_bg'
                ? 'Gesamtstückzahl (nur in Beistell-Baugruppen)'
                : 'Gesamtstückzahl (nur außerhalb Beistell-BG)'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value">{formatQty(totalInBgPieces)}</div>
          <div className="kpi-label">Davon in Beistell-Baugruppen</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-value">
            {formatQty(totalOutsideBgPieces)}{' '}
            <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink-muted)' }}>
              ({totalOccurrences} Pos.)
            </span>
          </div>
          <div className="kpi-label">Davon außerhalb Beistell-BG</div>
        </div>
      </div>

      {/* Table */}
      {items.length === 0 ? (
        <div className="table-card">
          <div className="empty-state">
            <Wrench size={38} color="#0d9488" />
            <h3>Keine Befestigungsteile im gewählten Umfang gefunden</h3>
            <p>
              {fastenerConfig.scopeMode === 'inside_beistell_bg'
                ? 'Es sind aktuell keine Beistell-Baugruppen mit passenden Befestigungsteilen markiert, oder schalten Sie oben auf „Alle Positionen (Gesamtsumme)“ um.'
                : 'Passen Sie die Suchbegriffe im Befestigungsmaterial-Filter an (z. B. Schraube, Scheibe, Mutter, Bohrschraube).'}
            </p>
            <button type="button" className="btn" onClick={onOpenFilterModal}>
              <SlidersHorizontal size={14} />
              Befestigungsmaterial-Filter öffnen
            </button>
          </div>
        </div>
      ) : (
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
                    colId="pos"
                    width={getWidth('pos')}
                    onStartResize={startResize}
                    onResetColumn={resetColumn}
                    sortActive={sortMode === 'numbering' || sortMode === 'numbering_desc'}
                    sortDirection={sortMode === 'numbering_desc' ? 'desc' : 'asc'}
                    onSort={() => toggleSort('numbering', 'numbering_desc')}
                  >
                    Pos.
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
                    title="Beschreibung / Norm"
                  >
                    Beschreibung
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
                      title="Verbauorte (Position & Menge)"
                    >
                      Verbaut in
                    </ResizableTh>
                  )}
                  <ResizableTh colId="note" width={getWidth('note')} onStartResize={startResize} onResetColumn={resetColumn}>
                    Hinweis
                  </ResizableTh>
                </tr>
              </thead>
              <tbody>
                {items.map((item, idx) => {
                  const noteKey = item.bauteilnummer || item.usages[0]?.item.id || item.key;
                  return (
                  <tr key={item.key}>
                    <td className="mono" style={{ color: 'var(--ink-muted)' }}>
                      {idx + 1}
                    </td>
                    <td>
                      {item.isDoc ? (
                        <span className="doc-badge">{item.bauteilnummer}</span>
                      ) : (
                        <span className="part-num">{item.bauteilnummer || '—'}</span>
                      )}
                    </td>
                    <td style={{ fontWeight: 600 }}>{item.bezeichnung1 || '—'}</td>
                    <td style={{ color: 'var(--ink-secondary)' }}>{item.bezeichnung2}</td>
                    <td style={{ color: 'var(--ink-muted)', fontSize: 12.5 }}>{item.beschreibung}</td>
                    <td
                      className="qty-cell"
                      style={{
                        fontWeight: 700,
                        fontSize: 14,
                        color: '#115e59',
                        background: '#f0fdfa',
                      }}
                    >
                      <div>{formatQty(item.totalAnzahl)}</div>
                      {fastenerConfig.scopeMode === 'all' &&
                        item.inBeistellBgAnzahl > 0 &&
                        item.outsideBeistellBgAnzahl > 0 && (
                          <div style={{ fontSize: 10, fontWeight: 500, color: '#64748b' }}>
                            {formatQty(item.inBeistellBgAnzahl)} BG /{' '}
                            {formatQty(item.outsideBeistellBgAnzahl)} frei
                          </div>
                        )}
                    </td>
                    {showInstallationLocation && (
                      <td>
                        <div className="usage-list">
                          {item.usages.map((u) => (
                            <div key={u.item.id} className="usage-pill">
                              <MapPin size={11} color="#0d9488" style={{ flexShrink: 0 }} />
                              <span className="mono" style={{ fontWeight: 600 }}>
                                Pos {u.item.objekt}
                              </span>
                              <span className="usage-qty" style={{ color: '#0f766e' }}>
                                ({formatQty(u.totalAnzahl)} Stk)
                              </span>
                              {u.coveredByBeistellBg && (
                                <span className="covered-beistell-badge" style={{ padding: '1px 6px', fontSize: 10 }}>
                                  <Layers size={9} /> BG {u.coveredByBeistellBg.objekt}
                                </span>
                              )}
                              <span className="usage-path">{u.parentLabel}</span>
                            </div>
                          ))}
                        </div>
                      </td>
                    )}
                    <td>
                      <input
                        type="text"
                        className="note-inline-input"
                        style={{ minWidth: 90 }}
                        placeholder="Hinweis…"
                        value={item.note}
                        onChange={(e) => onUpdateNote(noteKey, e.target.value)}
                      />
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
      )}
    </div>
  );
};
