import React, { useMemo, useState } from 'react';
import { PackageCheck, Search, X, CheckSquare, Square, Layers, Users, Tags, GitFork } from 'lucide-react';
import type { BeistellteilConfig, BomItem, ParsedBom } from '../types/bom';
import {
  UNASSIGNED_BUYER_ID,
  formatQty,
  getBeistellteilAncestor,
  getBeistellteilNote,
  getItemBuyerId,
  getItemCategoryId,
  isEffectiveBeistellteil,
  isItemBeistellteil,
  isItemPhantomAssembly,
  matchesBuyerFilter,
} from '../utils/bomParser';

interface BeistellModalProps {
  bom: ParsedBom;
  includeDoc: boolean;
  beistellConfig: BeistellteilConfig;
  onSetPartBeistellteil: (bauteilnummer: string, enabled: boolean) => void;
  onSetPositionBeistellteil: (item: BomItem, enabled: boolean) => void;
  onBatchSetParts: (
    bauteilnummern: string[],
    enabled: boolean,
    buyerId?: string | null,
    categoryId?: string | null
  ) => void;
  onBatchSetPositions: (
    items: BomItem[],
    enabled: boolean,
    buyerId?: string | null,
    categoryId?: string | null
  ) => void;
  onAssignBuyer: (key: string, buyerId: string | null) => void;
  onAssignCategory: (key: string, categoryId: string | null) => void;
  onTogglePhantomPart: (bauteilnummer: string) => void;
  onUpdateNote: (key: string, note: string) => void;
  onOpenBuyerManager: () => void;
  onOpenCategoryManager: () => void;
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
  isAssembly: boolean;
  isPhantom: boolean;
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
  onAssignCategory,
  onTogglePhantomPart,
  onUpdateNote,
  onOpenBuyerManager,
  onOpenCategoryManager,
  onClearAll,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [scope, setScope] = useState<'by_part' | 'by_position'>('by_part');
  const [onlySelectedTab, setOnlySelectedTab] = useState(false);
  const [buyerFilter, setBuyerFilter] = useState<string>('');
  const [onlyAssemblies, setOnlyAssemblies] = useState(false);
  const [batchBuyerId, setBatchBuyerId] = useState<string>('');
  const [batchCategoryId, setBatchCategoryId] = useState<string>('');

  const visibleBomItems = useMemo(
    () =>
      bom.items.filter(
        (i) => i.removalStatus !== 'strikethrough' && (includeDoc || !i.isDoc)
      ),
    [bom.items, includeDoc]
  );

  const partRows: PartRow[] = useMemo(() => {
    const map = new Map<string, PartRow>();
    for (const item of visibleBomItems) {
      if (!item.bauteilnummer) continue;
      if (item.totalAnzahl <= 0) continue;
      const covered = beistellConfig.allowDoubleCounting
        ? false
        : getBeistellteilAncestor(item, bom, beistellConfig, includeDoc, true) !== null;
      const hasVisibleChildren = item.childrenIds.some((cid) => {
        const c = bom.byId[cid];
        return c && c.removalStatus !== 'strikethrough' && c.totalAnzahl > 0 && (includeDoc || !c.isDoc);
      });
      const existing = map.get(item.bauteilnummer);
      if (existing) {
        existing.occurrences.push(item);
        if (hasVisibleChildren) existing.isAssembly = true;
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
          isAssembly: hasVisibleChildren,
          isPhantom: isItemPhantomAssembly(item, beistellConfig),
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
      if (onlyAssemblies && !row.isAssembly) continue;

      if (buyerFilter) {
        if (!row.someSelected) continue;
        const firstOcc = row.occurrences[0];
        const bId = firstOcc
          ? getItemBuyerId(firstOcc, beistellConfig)
          : beistellConfig.buyerAssignments[row.bauteilnummer] ?? null;
        if (!matchesBuyerFilter(bId, [buyerFilter])) continue;
      }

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
  }, [
    visibleBomItems,
    bom,
    beistellConfig,
    includeDoc,
    searchQuery,
    onlySelectedTab,
    buyerFilter,
    onlyAssemblies,
  ]);

  const positionRows: BomItem[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

    return visibleBomItems.filter((item) => {
      if (item.totalAnzahl <= 0) return false;
      if (onlySelectedTab && !isEffectiveBeistellteil(item, bom, beistellConfig, includeDoc)) {
        return false;
      }
      if (onlyAssemblies) {
        const hasVis = item.childrenIds.some((cid) => {
          const c = bom.byId[cid];
          return c && c.removalStatus !== 'strikethrough' && c.totalAnzahl > 0 && (includeDoc || !c.isDoc);
        });
        if (!hasVis) return false;
      }
      if (buyerFilter) {
        if (!isEffectiveBeistellteil(item, bom, beistellConfig, includeDoc)) return false;
        const bId = getItemBuyerId(item, beistellConfig);
        if (!matchesBuyerFilter(bId, [buyerFilter])) return false;
      }
      if (tokens.length > 0 && !tokens.every((t) => item.searchText.includes(t))) return false;
      return true;
    });
  }, [
    visibleBomItems,
    bom,
    beistellConfig,
    includeDoc,
    searchQuery,
    onlySelectedTab,
    buyerFilter,
    onlyAssemblies,
  ]);

  const totalSelectedPositions = useMemo(
    () =>
      visibleBomItems.filter(
        (i) => i.totalAnzahl > 0 && isEffectiveBeistellteil(i, bom, beistellConfig, includeDoc)
      ).length,
    [visibleBomItems, bom, beistellConfig, includeDoc]
  );

  const displayedCount = scope === 'by_part' ? partRows.length : positionRows.length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <PackageCheck size={18} color="#16a34a" />
              Beistellteile definieren
            </h3>
            <p>
              Wählen Sie alle Artikel oder Einzelpositionen aus, die von uns beigestellt
              (mitgeliefert) werden. Optional können Sie je Artikel einen Hinweis für den
              Lieferanten hinterlegen.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-sm" onClick={onOpenBuyerManager}>
              <Users size={14} color="#2563eb" />
              Einkäufer ({beistellConfig.buyers.length})
            </button>
            <button type="button" className="btn btn-sm" onClick={onOpenCategoryManager}>
              <Tags size={14} color="#7c3aed" />
              Kategorien ({beistellConfig.categories.length})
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
              <option value="by_part">Nach Artikelnummer (alle Vorkommen)</option>
              <option value="by_position">Nach Einzelposition (Objekt-Nr.)</option>
            </select>

            <select
              className="select-input"
              value={buyerFilter}
              onChange={(e) => setBuyerFilter(e.target.value)}
              title="Nach Lieferant / Einkäufer filtern"
            >
              <option value="">Alle Lieferanten</option>
              {beistellConfig.buyers.map((b) => (
                <option key={b.id} value={b.id}>
                  Lieferant: {b.name}
                </option>
              ))}
              <option value={UNASSIGNED_BUYER_ID}>Lieferant: Nicht zugewiesen</option>
            </select>

            <label
              className={`checkbox-pill ${onlyAssemblies ? 'checked' : ''}`}
              style={{ padding: '5px 9px', fontSize: 12 }}
              title="Nur Baugruppen mit Unterpositionen anzeigen (ideal zum Definieren von Phantombaugruppen)"
            >
              <input
                type="checkbox"
                checked={onlyAssemblies}
                onChange={(e) => setOnlyAssemblies(e.target.checked)}
              />
              <span>Nur Baugruppen</span>
            </label>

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
                  <select
                    className="select-input"
                    style={{ fontSize: 12, padding: '4px 8px' }}
                    value={batchCategoryId}
                    onChange={(e) => setBatchCategoryId(e.target.value)}
                    title="Optional: Direkt diese Kategorie bei Massenauswahl zuweisen"
                  >
                    <option value="">Kategorie (unverändert)</option>
                    {beistellConfig.categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        Kategorie: {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-sm btn-amber"
                    onClick={() => {
                      const buyerVal = batchBuyerId || undefined;
                      const catVal = batchCategoryId || undefined;
                      if (scope === 'by_part') {
                        onBatchSetParts(
                          partRows.map((r) => r.bauteilnummer),
                          true,
                          buyerVal,
                          catVal
                        );
                      } else {
                        onBatchSetPositions(positionRows, true, buyerVal, catVal);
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
                        <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <select
                            className="buyer-select"
                            value={beistellConfig.buyerAssignments[row.bauteilnummer] || ''}
                            onChange={(e) =>
                              onAssignBuyer(row.bauteilnummer, e.target.value || null)
                            }
                            style={{ minWidth: 165 }}
                          >
                            <option value="">— Einkäufer —</option>
                            {beistellConfig.buyers.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </select>
                          <select
                            className="buyer-select"
                            value={beistellConfig.categoryAssignments[row.bauteilnummer] || ''}
                            onChange={(e) =>
                              onAssignCategory(row.bauteilnummer, e.target.value || null)
                            }
                            style={{ minWidth: 160 }}
                          >
                            <option value="">— Kategorie —</option>
                            {beistellConfig.categories.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                          {row.isAssembly && (
                            <button
                              type="button"
                              className={`phantom-toggle-btn ${row.isPhantom ? 'active' : ''}`}
                              style={{ marginTop: 0 }}
                              onClick={() => onTogglePhantomPart(row.bauteilnummer)}
                              title="Als Phantombaugruppe markieren: Für die Lieferabstimmung werden statt dieser Baugruppe ihre enthaltenen Bauteile/Schweißbaugruppen aufsummiert."
                            >
                              <GitFork size={11} />
                              {row.isPhantom ? 'Phantombaugruppe ✓' : 'Als Phantom'}
                            </button>
                          )}
                          <input
                            type="text"
                            className="text-input"
                            style={{ flex: 1, minWidth: 140, padding: '4px 8px', fontSize: 12 }}
                            placeholder="Optionaler Hinweis..."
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
                  const coveringAncestor = beistellConfig.allowDoubleCounting
                    ? null
                    : getBeistellteilAncestor(item, bom, beistellConfig, includeDoc, true);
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
                          <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <select
                              className="buyer-select"
                              value={getItemBuyerId(item, beistellConfig) || ''}
                              onChange={(e) => onAssignBuyer(item.id, e.target.value || null)}
                              style={{ minWidth: 165 }}
                            >
                              <option value="">— Einkäufer —</option>
                              {beistellConfig.buyers.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                            <select
                              className="buyer-select"
                              value={getItemCategoryId(item, beistellConfig) || ''}
                              onChange={(e) => onAssignCategory(item.id, e.target.value || null)}
                              style={{ minWidth: 160 }}
                            >
                              <option value="">— Kategorie —</option>
                              {beistellConfig.categories.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              className="text-input"
                              style={{ flex: 1, minWidth: 150, padding: '4px 8px', fontSize: 12 }}
                              placeholder="Optionaler Hinweis..."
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
            Aktuell markiert: <strong style={{ color: 'var(--beistell-dark)' }}>{totalSelectedPositions} Positionen</strong> als Beistellteil
          </span>
          <button type="button" className="btn btn-amber" onClick={onClose}>
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
