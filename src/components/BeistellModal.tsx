import React, { useMemo, useState } from 'react';
import { PackageCheck, Search, X, CheckSquare, Square, Layers, Users } from 'lucide-react';
import type { BeistellteilConfig, BomItem, ParsedBom } from '../types/bom';
import {
  formatQty,
  getBeistellteilAncestor,
  getBeistellteilNote,
  getItemBuyerId,
  isEffectiveBeistellteil,
  isItemBeistellteil,
} from '../utils/bomParser';

interface BeistellModalProps {
  bom: ParsedBom;
  includeDoc: boolean;
  beistellConfig: BeistellteilConfig;
  onSetPartBeistellteil: (bauteilnummer: string, enabled: boolean) => void;
  onSetPositionBeistellteil: (item: BomItem, enabled: boolean) => void;
  onBatchSetParts: (bauteilnummern: string[], enabled: boolean, buyerId?: string | null) => void;
  onBatchSetPositions: (items: BomItem[], enabled: boolean, buyerId?: string | null) => void;
  onAssignBuyer: (key: string, buyerId: string | null) => void;
  onUpdateNote: (key: string, note: string) => void;
  onOpenBuyerManager: () => void;
  onClearAll: () => void;
  onClose: () => void;
}

interface PartRow {
  bauteilnummer: string;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  occurrences: BomItem[];
  effectiveOccurrencesCount: number;
  subsumedOccurrencesCount: number;
  effectiveTotalAnzahl: number;
  subsumedTotalAnzahl: number;
  isDoc: boolean;
  allSelected: boolean;
  someSelected: boolean;
}

export const BeistellModal: React.FC<BeistellModalProps> = ({
  bom,
  includeDoc,
  beistellConfig,
  onSetPartBeistellteil,
  onSetPositionBeistellteil,
  onBatchSetParts,
  onBatchSetPositions,
  onAssignBuyer,
  onUpdateNote,
  onOpenBuyerManager,
  onClearAll,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [scope, setScope] = useState<'by_part' | 'by_position'>('by_part');
  const [onlySelectedTab, setOnlySelectedTab] = useState(false);
  const [batchBuyerId, setBatchBuyerId] = useState<string>('');

  const visibleBomItems = useMemo(
    () => bom.items.filter((i) => includeDoc || !i.isDoc),
    [bom.items, includeDoc]
  );

  const partRows: PartRow[] = useMemo(() => {
    const map = new Map<string, PartRow>();
    for (const item of visibleBomItems) {
      if (!item.bauteilnummer) continue;
      const covered = getBeistellteilAncestor(item, bom, beistellConfig, includeDoc) !== null;
      const existing = map.get(item.bauteilnummer);
      if (existing) {
        existing.occurrences.push(item);
        if (covered) {
          existing.subsumedOccurrencesCount += 1;
          existing.subsumedTotalAnzahl =
            Math.round((existing.subsumedTotalAnzahl + item.totalAnzahl) * 10000) / 10000;
        } else {
          existing.effectiveOccurrencesCount += 1;
          existing.effectiveTotalAnzahl =
            Math.round((existing.effectiveTotalAnzahl + item.totalAnzahl) * 10000) / 10000;
        }
      } else {
        map.set(item.bauteilnummer, {
          bauteilnummer: item.bauteilnummer,
          bezeichnung1: item.bezeichnung1,
          bezeichnung2: item.bezeichnung2,
          beschreibung: item.beschreibung,
          occurrences: [item],
          effectiveOccurrencesCount: covered ? 0 : 1,
          subsumedOccurrencesCount: covered ? 1 : 0,
          effectiveTotalAnzahl: covered ? 0 : item.totalAnzahl,
          subsumedTotalAnzahl: covered ? item.totalAnzahl : 0,
          isDoc: item.isDoc,
          allSelected: false,
          someSelected: false,
        });
      }
    }

    const q = searchQuery.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
    const result: PartRow[] = [];

    for (const row of map.values()) {
      const effectiveSelectedCount = row.occurrences.filter((o) =>
        isEffectiveBeistellteil(o, bom, beistellConfig, includeDoc)
      ).length;
      const directSelectedCount = row.occurrences.filter((o) =>
        isItemBeistellteil(o, beistellConfig)
      ).length;
      row.allSelected =
        row.effectiveOccurrencesCount > 0 &&
        effectiveSelectedCount === row.effectiveOccurrencesCount;
      row.someSelected = effectiveSelectedCount > 0 || directSelectedCount > 0;

      if (onlySelectedTab && effectiveSelectedCount === 0) continue;

      if (tokens.length > 0) {
        const hay =
          `${row.bauteilnummer} ${row.bezeichnung1} ${row.bezeichnung2} ${row.beschreibung}`.toLowerCase();
        if (!tokens.every((t) => hay.includes(t))) continue;
      }
      result.push(row);
    }

    result.sort((a, b) => {
      if (a.someSelected !== b.someSelected) return a.someSelected ? -1 : 1;
      return a.bezeichnung1.localeCompare(b.bezeichnung1, 'de', {
        numeric: true,
        sensitivity: 'base',
      });
    });

    return result;
  }, [visibleBomItems, bom, beistellConfig, includeDoc, searchQuery, onlySelectedTab]);

  const positionRows: BomItem[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    return visibleBomItems.filter((item) => {
      if (onlySelectedTab && !isEffectiveBeistellteil(item, bom, beistellConfig, includeDoc)) {
        return false;
      }
      if (tokens.length > 0 && !tokens.every((t) => item.searchText.includes(t))) return false;
      return true;
    });
  }, [visibleBomItems, bom, beistellConfig, includeDoc, searchQuery, onlySelectedTab]);

  const totalSelectedPositions = useMemo(
    () =>
      visibleBomItems.filter((i) => isEffectiveBeistellteil(i, bom, beistellConfig, includeDoc))
        .length,
    [visibleBomItems, bom, beistellConfig, includeDoc]
  );

  const displayedCount = scope === 'by_part' ? partRows.length : positionRows.length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <PackageCheck size={18} color="#d97706" />
              Beistellteile definieren
            </h3>
            <p>
              Wählen Sie alle Artikel oder Einzelpositionen aus, die von uns beigestellt
              (mitgeliefert) werden. Optional können Sie je Artikel einen Hinweis für den
              Lieferanten hinterlegen.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button type="button" className="btn btn-sm" onClick={onOpenBuyerManager}>
              <Users size={14} color="#2563eb" />
              Einkäufer definieren ({beistellConfig.buyers.length})
            </button>
            <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="search-box" style={{ flex: 1, maxWidth: 'none', minWidth: 240 }}>
              <Search size={15} />
              <input
                type="text"
                className="text-input"
                placeholder="Bauteile suchen (z.B. Flanschlager, Motor, Schalter, 75559)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
              />
              {searchQuery && (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => setSearchQuery('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <select
              className="select-input"
              value={scope}
              onChange={(e) => setScope(e.target.value as 'by_part' | 'by_position')}
            >
              <option value="by_part">Nach Bauteilnummer (alle Vorkommen)</option>
              <option value="by_position">Nach Einzelposition (Objekt-Nr.)</option>
            </select>

            <div className="view-tabs" style={{ padding: 2 }}>
              <button
                type="button"
                className={`view-tab ${!onlySelectedTab ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setOnlySelectedTab(false)}
              >
                Alle ({displayedCount})
              </button>
              <button
                type="button"
                className={`view-tab amber-tab ${onlySelectedTab ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => setOnlySelectedTab(true)}
              >
                Nur Beistellteile ({totalSelectedPositions} Pos.)
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              Angezeigt: <strong>{displayedCount}</strong>{' '}
              {scope === 'by_part' ? 'eindeutige Artikel' : 'Positionen'}
              {displayedCount > 250 && ' (erste 250 angezeigt – Suche eingrenzen)'}
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {searchQuery.trim() && displayedCount > 0 && (
                <>
                  <select
                    className="select-input"
                    style={{ fontSize: 12, padding: '4px 8px' }}
                    value={batchBuyerId}
                    onChange={(e) => setBatchBuyerId(e.target.value)}
                    title="Optional: Direkt diesen Einkäufer bei Massenauswahl zuweisen"
                  >
                    <option value="">Einkäufer (unverändert)</option>
                    {beistellConfig.buyers.map((b) => (
                      <option key={b.id} value={b.id}>
                        Einkäufer: {b.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm btn-amber"
                    onClick={() => {
                      const buyerVal = batchBuyerId || undefined;
                      if (scope === 'by_part') {
                        onBatchSetParts(
                          partRows.map((r) => r.bauteilnummer),
                          true,
                          buyerVal
                        );
                      } else {
                        onBatchSetPositions(positionRows, true, buyerVal);
                      }
                    }}
                  >
                    <CheckSquare size={13} /> Alle Treffer als Beistellteil
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      if (scope === 'by_part') {
                        onBatchSetParts(
                          partRows.map((r) => r.bauteilnummer),
                          false
                        );
                      } else {
                        onBatchSetPositions(positionRows, false);
                      }
                    }}
                  >
                    <Square size={13} /> Treffer abwählen
                  </button>
                </>
              )}
              {totalSelectedPositions > 0 && (
                <button type="button" className="btn btn-sm btn-danger-ghost" onClick={onClearAll}>
                  Alle Beistellteile zurücksetzen
                </button>
              )}
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', minHeight: 280, maxHeight: '52vh' }}>
            {displayedCount === 0 ? (
              <div className="empty-state" style={{ padding: '40px 16px' }}>
                <h3>Keine Einträge gefunden</h3>
                <p>Passen Sie den Suchbegriff oder den Filter-Tab an.</p>
              </div>
            ) : scope === 'by_part' ? (
              <div className="result-list">
                {partRows.slice(0, 250).map((row) => (
                  <div
                    key={row.bauteilnummer}
                    className={`result-item ${row.someSelected ? 'is-selected-amber' : ''}`}
                    style={{ cursor: 'default' }}
                  >
                    <input
                      type="checkbox"
                      checked={row.someSelected}
                      onChange={(e) => onSetPartBeistellteil(row.bauteilnummer, e.target.checked)}
                    />
                    <div className="result-main">
                      <div className="result-top-line">
                        {row.isDoc ? (
                          <span className="doc-badge">{row.bauteilnummer}</span>
                        ) : (
                          <span className="part-num">{row.bauteilnummer}</span>
                        )}
                        <span style={{ fontWeight: 600 }}>{row.bezeichnung1 || '—'}</span>
                        <span className="badge-count subtle">
                          {row.effectiveOccurrencesCount}× separat · Ges.{' '}
                          {formatQty(row.effectiveTotalAnzahl)} Stk
                        </span>
                        {row.subsumedOccurrencesCount > 0 && (
                          <span
                            className="covered-beistell-badge"
                            title="Diese Stückzahl ist bereits in komplett gelieferten Beistell-Baugruppen enthalten und wird nicht doppelt gezählt."
                          >
                            <Layers size={10} />+{formatQty(row.subsumedTotalAnzahl)} Stk in
                            Beistell-BG
                          </span>
                        )}
                      </div>
                      <div className="result-sub-line">
                        {[row.bezeichnung2, row.beschreibung].filter(Boolean).join(' · ')}
                      </div>
                      {row.someSelected && (
                        <div style={{ marginTop: 6, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <select
                            className="buyer-select"
                            value={beistellConfig.buyerAssignments[row.bauteilnummer] || ''}
                            onChange={(e) =>
                              onAssignBuyer(row.bauteilnummer, e.target.value || null)
                            }
                            style={{ minWidth: 190 }}
                          >
                            <option value="">— Einkäufer wählen —</option>
                            {beistellConfig.buyers.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            className="text-input"
                            style={{ flex: 1, minWidth: 180, padding: '4px 8px', fontSize: 12 }}
                            placeholder="Optionaler Lieferanten-Hinweis (z.B. Anlieferung KW 14)..."
                            value={beistellConfig.notes[row.bauteilnummer] || ''}
                            onChange={(e) => onUpdateNote(row.bauteilnummer, e.target.value)}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="result-list">
                {positionRows.slice(0, 250).map((item) => {
                  const coveringAncestor = getBeistellteilAncestor(
                    item,
                    bom,
                    beistellConfig,
                    includeDoc
                  );
                  const selected = isEffectiveBeistellteil(item, bom, beistellConfig, includeDoc);
                  const note = getBeistellteilNote(item, beistellConfig);
                  return (
                    <div
                      key={item.id}
                      className={`result-item ${selected ? 'is-selected-amber' : ''}`}
                      style={{
                        cursor: 'default',
                        opacity: coveringAncestor ? 0.72 : 1,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        disabled={coveringAncestor !== null}
                        onChange={(e) => onSetPositionBeistellteil(item, e.target.checked)}
                      />
                      <div className="result-main">
                        <div className="result-top-line">
                          <span className="mono" style={{ fontWeight: 700, color: 'var(--primary)' }}>
                            Pos {item.objekt}
                          </span>
                          {item.isDoc ? (
                            <span className="doc-badge">{item.bauteilnummer}</span>
                          ) : (
                            <span className="part-num">{item.bauteilnummer || 'ohne Nr.'}</span>
                          )}
                          <span style={{ fontWeight: 600 }}>{item.bezeichnung1 || '—'}</span>
                          <span className="badge-count subtle">
                            Anz. {formatQty(item.anzahl)} · Ges. {formatQty(item.totalAnzahl)}
                          </span>
                          {coveringAncestor && (
                            <span className="covered-beistell-badge">
                              <Layers size={10} /> In BG {coveringAncestor.objekt} enthalten
                            </span>
                          )}
                        </div>
                        <div className="result-sub-line">
                          {[
                            item.bezeichnung2,
                            item.ancestorPathLabels.length > 0
                              ? `Pfad: ${item.ancestorPathLabels.join(' > ')}`
                              : 'Hauptebene',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                        {selected && (
                          <div style={{ marginTop: 6, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <select
                              className="buyer-select"
                              value={getItemBuyerId(item, beistellConfig) || ''}
                              onChange={(e) => onAssignBuyer(item.id, e.target.value || null)}
                              style={{ minWidth: 190 }}
                            >
                              <option value="">— Einkäufer wählen —</option>
                              {beistellConfig.buyers.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              className="text-input"
                              style={{ flex: 1, minWidth: 180, padding: '4px 8px', fontSize: 12 }}
                              placeholder="Optionaler Hinweis für diese Position..."
                              value={note}
                              onChange={(e) => onUpdateNote(item.id, e.target.value)}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
            Aktuell markiert: <strong style={{ color: 'var(--amber-dark)' }}>{totalSelectedPositions} Positionen</strong> als Beistellteil
          </span>
          <button type="button" className="btn btn-amber" onClick={onClose}>
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
