import React, { useMemo, useState } from 'react';
import {
  Filter,
  Search,
  X,
  Save,
  Trash2,
  Pencil,
  CheckSquare,
  Square,
  RefreshCw,
} from 'lucide-react';
import type {
  BomItem,
  FilterGroupMode,
  FilterRuleMode,
  ParsedBom,
  SavedFilter,
} from '../types/bom';
import { formatQty, getPartGroupKey } from '../utils/bomParser';

interface FilterModalProps {
  bom: ParsedBom;
  includeDoc: boolean;
  savedFilters: SavedFilter[];
  onSaveFilter: (filter: SavedFilter) => void;
  onToggleFilter: (id: string) => void;
  onDeleteFilter: (id: string) => void;
  onToggleAllFilters: (enabled: boolean) => void;
  onClose: () => void;
}

interface SearchCandidate {
  key: string;
  bauteilnummer: string;
  bezeichnung1: string;
  bezeichnung2: string;
  beschreibung: string;
  objektLabel: string;
  occurrencesCount: number;
  totalAnzahl: number;
  isDoc: boolean;
}

export const FilterModal: React.FC<FilterModalProps> = ({
  bom,
  includeDoc,
  savedFilters,
  onSaveFilter,
  onToggleFilter,
  onDeleteFilter,
  onToggleAllFilters,
  onClose,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterName, setFilterName] = useState('');
  const [groupMode, setGroupMode] = useState<FilterGroupMode>('by_part');
  const [ruleMode, setRuleMode] = useState<FilterRuleMode>('exclude_unchecked');
  // Stores unchecked keys relative to current search (so newly matched items default to checked)
  const [uncheckedSet, setUncheckedSet] = useState<Set<string>>(new Set());

  // Compute matching candidates for current searchQuery
  const candidates: SearchCandidate[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);

    const matchedItems: BomItem[] = [];
    for (const item of bom.items) {
      if (item.removalStatus === 'strikethrough') continue;
      if (!includeDoc && item.isDoc) continue;
      let ok = true;
      for (const tok of tokens) {
        if (!item.searchText.includes(tok)) {
          ok = false;
          break;
        }
      }
      if (ok) matchedItems.push(item);
    }

    if (groupMode === 'by_position') {
      return matchedItems.map((item) => ({
        key: item.id,
        bauteilnummer: item.bauteilnummer,
        bezeichnung1: item.bezeichnung1,
        bezeichnung2: item.bezeichnung2,
        beschreibung: item.beschreibung,
        objektLabel: `Pos ${item.objekt}`,
        occurrencesCount: 1,
        totalAnzahl: item.totalAnzahl,
        isDoc: item.isDoc,
      }));
    }

    // Group by unique part key
    const map = new Map<string, SearchCandidate>();
    for (const item of matchedItems) {
      const k = getPartGroupKey(item);
      const existing = map.get(k);
      if (existing) {
        existing.occurrencesCount += 1;
        existing.totalAnzahl = Math.round((existing.totalAnzahl + item.totalAnzahl) * 10000) / 10000;
      } else {
        map.set(k, {
          key: k,
          bauteilnummer: item.bauteilnummer,
          bezeichnung1: item.bezeichnung1,
          bezeichnung2: item.bezeichnung2,
          beschreibung: item.beschreibung,
          objektLabel: `ab Pos ${item.objekt}`,
          occurrencesCount: 1,
          totalAnzahl: item.totalAnzahl,
          isDoc: item.isDoc,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.bezeichnung1.localeCompare(b.bezeichnung1, 'de', { numeric: true, sensitivity: 'base' })
    );
  }, [bom.items, includeDoc, searchQuery, groupMode]);

  const checkedCount = useMemo(() => {
    let c = 0;
    for (const cand of candidates) {
      if (!uncheckedSet.has(cand.key)) c++;
    }
    return c;
  }, [candidates, uncheckedSet]);

  const handleToggleCandidate = (key: string) => {
    setUncheckedSet((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSelectAll = () => {
    setUncheckedSet(new Set());
  };

  const handleDeselectAll = () => {
    setUncheckedSet(new Set(candidates.map((c) => c.key)));
  };

  const handleInvertSelection = () => {
    setUncheckedSet((prev) => {
      const next = new Set<string>();
      for (const c of candidates) {
        if (!prev.has(c.key)) next.add(c.key);
      }
      return next;
    });
  };

  const handleSave = () => {
    if (candidates.length === 0) return;
    const matchedKeys = candidates.map((c) => c.key);
    const checkedKeys = matchedKeys.filter((k) => !uncheckedSet.has(k));
    const trimmedName = filterName.trim() || `Suche: "${searchQuery.trim()}"`;

    const existing = editingId ? savedFilters.find((f) => f.id === editingId) : null;
    const filterObj: SavedFilter = {
      id: existing ? existing.id : `flt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      searchQuery: searchQuery.trim(),
      groupMode,
      mode: ruleMode,
      enabled: existing ? existing.enabled : true,
      matchedKeys,
      checkedKeys,
      createdAt: existing ? existing.createdAt : Date.now(),
    };
    onSaveFilter(filterObj);

    // Reset form for next filter
    setEditingId(null);
    setSearchQuery('');
    setFilterName('');
    setUncheckedSet(new Set());
  };

  const handleEditSaved = (f: SavedFilter) => {
    setEditingId(f.id);
    setSearchQuery(f.searchQuery);
    setFilterName(f.name);
    setGroupMode(f.groupMode);
    setRuleMode(f.mode);
    const checked = new Set(f.checkedKeys);
    const unchecked = new Set<string>();
    for (const k of f.matchedKeys) {
      if (!checked.has(k)) unchecked.add(k);
    }
    setUncheckedSet(unchecked);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setSearchQuery('');
    setFilterName('');
    setUncheckedSet(new Set());
  };

  const activeCount = savedFilters.filter((f) => f.enabled).length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <Filter size={18} color="#00918e" />
              Filter-Manager
            </h3>
            <p>
              Suchbegriff eingeben, per Häkchen festlegen welche Objekte weiterhin angezeigt werden,
              und als wiederverwendbare Filtereinstellung speichern.
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body split-grid">
          {/* LEFT PANE: Search & Checkbox selection */}
          <div className="split-pane">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 13.5 }}>
                  {editingId ? 'Filter bearbeiten' : 'Neuen Filter aus Suchergebnis erstellen'}
                </strong>
                {editingId && (
                  <button type="button" className="btn btn-sm" onClick={handleCancelEdit}>
                    Abbrechen
                  </button>
                )}
              </div>

              <div className="search-box" style={{ maxWidth: 'none' }}>
                <Search size={15} />
                <input
                  type="text"
                  className="text-input"
                  placeholder="Suchbegriff eingeben (z.B. Schraube, Blech, U-Scheibe, 78632)..."
                  value={searchQuery}
                  onChange={(e) => {
                    const v = e.target.value;
                    setSearchQuery(v);
                    if (!editingId) {
                      setFilterName(v.trim());
                      setUncheckedSet(new Set());
                    }
                  }}
                  autoFocus
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="search-clear-btn"
                    onClick={() => {
                      setSearchQuery('');
                      if (!editingId) setFilterName('');
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  className="select-input"
                  style={{ fontSize: 12, padding: '5px 8px' }}
                  value={groupMode}
                  onChange={(e) => {
                    setGroupMode(e.target.value as FilterGroupMode);
                    setUncheckedSet(new Set());
                  }}
                  title="Gruppierung der Suchergebnisse"
                >
                  <option value="by_part">Nach Artikel gruppiert (empfohlen)</option>
                  <option value="by_position">Einzelne Positionen (Objekt-Nr.)</option>
                </select>

                <select
                  className="select-input"
                  style={{ fontSize: 12, padding: '5px 8px', flex: 1 }}
                  value={ruleMode}
                  onChange={(e) => setRuleMode(e.target.value as FilterRuleMode)}
                  title="Wirkungsweise des Filters"
                >
                  <option value="exclude_unchecked">
                    Abgewählte Treffer ausblenden (angehakte bleiben sichtbar)
                  </option>
                  <option value="include_only_checked">
                    Nur angehakte Treffer anzeigen (Fokus-Filter)
                  </option>
                </select>
              </div>

              {candidates.length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    paddingTop: 4,
                  }}
                >
                  <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                    <strong>{candidates.length}</strong> Suchergebnisse ·{' '}
                    <strong style={{ color: 'var(--primary)' }}>{checkedCount}</strong> angehakt
                    {ruleMode === 'exclude_unchecked' && (
                      <>
                        {' '}
                        ·{' '}
                        <strong style={{ color: '#dc2626' }}>
                          {candidates.length - checkedCount}
                        </strong>{' '}
                        werden ausgeblendet
                      </>
                    )}
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button type="button" className="btn btn-sm" onClick={handleSelectAll}>
                      <CheckSquare size={13} /> Alle an
                    </button>
                    <button type="button" className="btn btn-sm" onClick={handleDeselectAll}>
                      <Square size={13} /> Alle ab
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={handleInvertSelection}
                      title="Auswahl umkehren"
                    >
                      <RefreshCw size={13} />
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="pane-scroll">
              {!searchQuery.trim() ? (
                <div className="empty-state" style={{ padding: '42px 16px' }}>
                  <Search size={28} color="#94a3b8" />
                  <h3>Suchbegriff eingeben</h3>
                  <p>
                    Geben Sie z.B. <strong>„Schraube“</strong>, <strong>„Blech“</strong> oder eine
                    Artikelnummer ein. Alle passenden Objekte erscheinen hier mit Häkchen.
                  </p>
                </div>
              ) : candidates.length === 0 ? (
                <div className="empty-state" style={{ padding: '42px 16px' }}>
                  <h3>Keine Treffer für „{searchQuery}“</h3>
                  <p>
                    {!includeDoc
                      ? 'Hinweis: DOC-Nummern sind aktuell ausgeblendet. Aktivieren Sie „DOC-Nummern einbeziehen“, falls Sie nach DOC-Bauteilen suchen.'
                      : 'Versuchen Sie einen anderen Suchbegriff.'}
                  </p>
                </div>
              ) : (
                <div className="result-list">
                  {candidates.map((cand) => {
                    const isChecked = !uncheckedSet.has(cand.key);
                    return (
                      <label key={cand.key} className="result-item">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleCandidate(cand.key)}
                        />
                        <div className="result-main">
                          <div className="result-top-line">
                            {cand.isDoc ? (
                              <span className="doc-badge">{cand.bauteilnummer}</span>
                            ) : (
                              <span className="part-num">{cand.bauteilnummer || 'ohne Nr.'}</span>
                            )}
                            <span style={{ fontWeight: 600 }}>{cand.bezeichnung1 || '—'}</span>
                            <span className="badge-count subtle">
                              {cand.occurrencesCount}× · Ges. {formatQty(cand.totalAnzahl)}
                            </span>
                          </div>
                          <div className="result-sub-line">
                            {[cand.bezeichnung2, cand.beschreibung, cand.objektLabel]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Save bar */}
            <div
              style={{
                marginTop: 12,
                paddingTop: 12,
                borderTop: '1px solid var(--border)',
                display: 'flex',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <input
                type="text"
                className="text-input"
                style={{ flex: 1 }}
                placeholder="Name der Filtereinstellung..."
                value={filterName}
                onChange={(e) => setFilterName(e.target.value)}
                disabled={candidates.length === 0}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={candidates.length === 0}
                onClick={handleSave}
              >
                <Save size={15} />
                {editingId ? 'Aktualisieren' : 'Filter speichern'}
              </button>
            </div>
          </div>

          {/* RIGHT PANE: Saved Filters with toggles */}
          <div className="split-pane right-pane">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong style={{ fontSize: 13.5 }}>Gespeicherte Filter</strong>
                <span className="badge-count">{activeCount}/{savedFilters.length}</span>
              </div>
              {savedFilters.length > 0 && (
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onToggleAllFilters(true)}
                  >
                    Alle an
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onToggleAllFilters(false)}
                  >
                    Alle aus
                  </button>
                </div>
              )}
            </div>

            <div className="pane-scroll">
              {savedFilters.length === 0 ? (
                <div className="empty-state" style={{ padding: '48px 14px' }}>
                  <h3>Noch keine Filter gespeichert</h3>
                  <p>
                    Erstellen Sie links einen Filter aus einem Suchergebnis. Gespeicherte Filter
                    können hier jederzeit aktiviert oder deaktiviert werden.
                  </p>
                </div>
              ) : (
                savedFilters.map((f) => {
                  const hiddenCount = f.matchedKeys.length - f.checkedKeys.length;
                  return (
                    <div
                      key={f.id}
                      className={`saved-filter-card ${f.enabled ? 'active' : ''}`}
                    >
                      <div className="saved-filter-top">
                        <div>
                          <div className="saved-filter-name">{f.name}</div>
                          <div className="saved-filter-meta">
                            Suche: <strong>„{f.searchQuery}“</strong> ·{' '}
                            {f.mode === 'exclude_unchecked' ? (
                              <>
                                blendet <strong>{hiddenCount}</strong> von {f.matchedKeys.length}{' '}
                                aus
                              </>
                            ) : (
                              <>
                                zeigt nur <strong>{f.checkedKeys.length}</strong> Treffer
                              </>
                            )}
                          </div>
                        </div>
                        <label
                          className="toggle-switch"
                          title={f.enabled ? 'Filter deaktivieren' : 'Filter aktivieren'}
                        >
                          <input
                            type="checkbox"
                            checked={f.enabled}
                            onChange={() => onToggleFilter(f.id)}
                          />
                          <span className="toggle-slider" />
                        </label>
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          marginTop: 8,
                          paddingTop: 6,
                          borderTop: '1px solid #f1f5f9',
                        }}
                      >
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            color: f.enabled ? 'var(--primary)' : 'var(--ink-muted)',
                          }}
                        >
                          {f.enabled ? '● Aktiv in Hauptansicht' : '○ Deaktiviert'}
                        </span>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => handleEditSaved(f)}
                            title="Auswahl bearbeiten"
                          >
                            <Pencil size={12} /> Bearbeiten
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger-ghost"
                            onClick={() => onDeleteFilter(f.id)}
                            title="Filter löschen"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            Änderungen an aktivierten Filtern wirken sich unmittelbar auf die Hauptansicht aus.
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
