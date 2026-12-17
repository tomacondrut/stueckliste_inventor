import React, { useMemo, useState } from 'react';
import {
  Wrench,
  X,
  Plus,
  CheckSquare,
  Square,
  Search,
} from 'lucide-react';
import type { FastenerConfig, ParsedBom } from '../types/bom';
import {
  DEFAULT_FASTENER_SUGGESTIONS,
  formatQty,
  getFastenerCandidateParts,
  getPartGroupKey,
} from '../utils/bomParser';

interface FastenerFilterModalProps {
  bom: ParsedBom;
  includeDoc: boolean;
  fastenerConfig: FastenerConfig;
  onChangeConfig: (next: FastenerConfig) => void;
  onClose: () => void;
}

export const FastenerFilterModal: React.FC<FastenerFilterModalProps> = ({
  bom,
  includeDoc,
  fastenerConfig,
  onChangeConfig,
  onClose,
}) => {
  const [keywordInput, setKeywordInput] = useState('');
  const [listFilter, setListFilter] = useState('');
  const [extraSearch, setExtraSearch] = useState('');

  const candidates = useMemo(
    () => getFastenerCandidateParts(bom, fastenerConfig, includeDoc),
    [bom, fastenerConfig, includeDoc]
  );

  const filteredCandidates = useMemo(() => {
    const q = listFilter.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter((c) =>
      `${c.bauteilnummer} ${c.bezeichnung1} ${c.bezeichnung2} ${c.beschreibung}`
        .toLowerCase()
        .includes(q)
    );
  }, [candidates, listFilter]);

  const candidateKeySet = useMemo(() => new Set(candidates.map((c) => c.key)), [candidates]);

  const extraMatches = useMemo(() => {
    const q = extraSearch.trim().toLowerCase();
    if (q.length < 2) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const map = new Map<
      string,
      { key: string; bn: string; bez1: string; bez2: string; count: number }
    >();
    for (const item of bom.items) {
      if (item.removalStatus === 'strikethrough') continue;
      if (item.totalAnzahl <= 0) continue;
      if (!includeDoc && item.isDoc) continue;
      const key = getPartGroupKey(item);
      if (candidateKeySet.has(key)) continue;
      if (!tokens.every((t) => item.searchText.includes(t))) continue;
      const ex = map.get(key);
      if (ex) ex.count += 1;
      else {
        map.set(key, {
          key,
          bn: item.bauteilnummer,
          bez1: item.bezeichnung1,
          bez2: item.bezeichnung2,
          count: 1,
        });
      }
      if (map.size >= 30) break;
    }
    return Array.from(map.values());
  }, [bom.items, includeDoc, extraSearch, candidateKeySet]);

  const addKeyword = (raw: string) => {
    const parts = raw
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    const existingLower = new Set(fastenerConfig.keywords.map((k) => k.toLowerCase()));
    const merged = [...fastenerConfig.keywords];
    for (const p of parts) {
      if (!existingLower.has(p.toLowerCase())) {
        merged.push(p);
        existingLower.add(p.toLowerCase());
      }
    }
    onChangeConfig({ ...fastenerConfig, keywords: merged });
    setKeywordInput('');
  };

  const removeKeyword = (kw: string) => {
    onChangeConfig({
      ...fastenerConfig,
      keywords: fastenerConfig.keywords.filter((k) => k !== kw),
    });
  };

  const toggleCandidate = (key: string) => {
    const excluded = new Set(fastenerConfig.excludedPartKeys);
    if (excluded.has(key)) excluded.delete(key);
    else excluded.add(key);
    onChangeConfig({
      ...fastenerConfig,
      excludedPartKeys: Array.from(excluded),
    });
  };

  const setAllFiltered = (selected: boolean) => {
    const excluded = new Set(fastenerConfig.excludedPartKeys);
    for (const c of filteredCandidates) {
      if (selected) excluded.delete(c.key);
      else excluded.add(c.key);
    }
    onChangeConfig({
      ...fastenerConfig,
      excludedPartKeys: Array.from(excluded),
    });
  };

  const addExtraPart = (key: string) => {
    const extra = new Set(fastenerConfig.extraIncludedPartKeys);
    extra.add(key);
    const excluded = fastenerConfig.excludedPartKeys.filter((k) => k !== key);
    onChangeConfig({
      ...fastenerConfig,
      extraIncludedPartKeys: Array.from(extra),
      excludedPartKeys: excluded,
    });
  };

  const selectedCount = candidates.filter((c) => c.isSelected).length;
  const activeLowerSet = new Set(fastenerConfig.keywords.map((k) => k.toLowerCase()));
  const unusedSuggestions = DEFAULT_FASTENER_SUGGESTIONS.filter(
    (s) => !activeLowerSet.has(s.toLowerCase())
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <Wrench size={18} color="#0d9488" />
              Befestigungsmaterial-Filter konfigurieren
            </h3>
            <p>
              Geben Sie alle Suchbegriffe für Schrauben, Scheiben, Muttern, Bohrschrauben usw. ein
              und prüfen Sie die erkannten Artikel per Häkchen.
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body split-grid">
          {/* LEFT: Keywords + Manual Add */}
          <div className="split-pane" style={{ gap: 12 }}>
            <div>
              <strong style={{ fontSize: 13.5, display: 'block', marginBottom: 6 }}>
                1. Suchbegriffe für Befestigungsmaterial
              </strong>
              <form
                style={{ display: 'flex', gap: 6 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  addKeyword(keywordInput);
                }}
              >
                <input
                  type="text"
                  className="text-input"
                  style={{ flex: 1 }}
                  placeholder="Begriff eingeben (z.B. Bohrschraube, Scheibe, Mutter)..."
                  value={keywordInput}
                  onChange={(e) => setKeywordInput(e.target.value)}
                  autoFocus
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ background: '#0d9488', borderColor: '#0d9488' }}
                  disabled={!keywordInput.trim()}
                >
                  <Plus size={15} />
                  Hinzufügen
                </button>
              </form>
              <span style={{ fontSize: 11.5, color: 'var(--ink-muted)', display: 'block', marginTop: 4 }}>
                Mehrere Begriffe können mit Komma getrennt eingegeben werden (ODER-Verknüpfung).
              </span>
            </div>

            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)', marginBottom: 6 }}>
                Aktive Suchbegriffe ({fastenerConfig.keywords.length}):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {fastenerConfig.keywords.length === 0 ? (
                  <span style={{ fontSize: 12, color: 'var(--ink-muted)', fontStyle: 'italic' }}>
                    Noch keine Suchbegriffe hinterlegt.
                  </span>
                ) : (
                  fastenerConfig.keywords.map((kw) => (
                    <span key={kw} className="keyword-chip">
                      {kw}
                      <button
                        type="button"
                        onClick={() => removeKeyword(kw)}
                        title="Begriff entfernen"
                      >
                        <X size={13} />
                      </button>
                    </span>
                  ))
                )}
              </div>
            </div>

            {unusedSuggestions.length > 0 && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)', marginBottom: 6 }}>
                  Schnell-Vorschläge hinzufügen:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {unusedSuggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="suggestion-chip"
                      onClick={() => addKeyword(s)}
                    >
                      <Plus size={11} />
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div
              style={{
                borderTop: '1px solid var(--border)',
                paddingTop: 12,
                display: 'flex',
                flexDirection: 'column',
                flex: 1,
                minHeight: 0,
              }}
            >
              <strong style={{ fontSize: 13, marginBottom: 6 }}>
                2. Einzelnen Artikel manuell ergänzen (optional)
              </strong>
              <div className="search-box" style={{ maxWidth: 'none' }}>
                <Search size={14} />
                <input
                  type="text"
                  className="text-input"
                  placeholder="Artikelnummer oder Bezeichnung suchen..."
                  value={extraSearch}
                  onChange={(e) => setExtraSearch(e.target.value)}
                />
              </div>
              <div className="pane-scroll">
                {extraMatches.length > 0 && (
                  <div className="result-list">
                    {extraMatches.map((m) => (
                      <div
                        key={m.key}
                        className="result-item"
                        style={{ justifyContent: 'space-between', alignItems: 'center' }}
                      >
                        <div className="result-main">
                          <div className="result-top-line">
                            <span className="part-num">{m.bn || 'ohne Nr.'}</span>
                            <span style={{ fontWeight: 600 }}>{m.bez1}</span>
                          </div>
                          <div className="result-sub-line">{m.bez2}</div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => addExtraPart(m.key)}
                        >
                          <Plus size={12} /> Aufnehmen
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT: Matched parts checklist */}
          <div className="split-pane right-pane">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 13.5 }}>
                  Erkannte Artikel ({selectedCount}/{candidates.length} aktiv)
                </strong>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button type="button" className="btn btn-sm" onClick={() => setAllFiltered(true)}>
                    <CheckSquare size={12} /> Alle an
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => setAllFiltered(false)}>
                    <Square size={12} /> Alle ab
                  </button>
                </div>
              </div>

              <div className="search-box" style={{ maxWidth: 'none' }}>
                <Search size={14} />
                <input
                  type="text"
                  className="text-input"
                  placeholder="Trefferliste durchsuchen..."
                  value={listFilter}
                  onChange={(e) => setListFilter(e.target.value)}
                />
              </div>
            </div>

            <div className="pane-scroll">
              {filteredCandidates.length === 0 ? (
                <div className="empty-state" style={{ padding: '42px 14px' }}>
                  <h3>Keine Treffer</h3>
                  <p>Fügen Sie links Suchbegriffe hinzu (z. B. Schraube, Scheibe, Mutter).</p>
                </div>
              ) : (
                <div className="result-list">
                  {filteredCandidates.map((cand) => (
                    <label key={cand.key} className="result-item">
                      <input
                        type="checkbox"
                        checked={cand.isSelected}
                        onChange={() => toggleCandidate(cand.key)}
                      />
                      <div className="result-main">
                        <div className="result-top-line">
                          <span className="part-num">{cand.bauteilnummer || 'ohne Nr.'}</span>
                          <span style={{ fontWeight: 600 }}>{cand.bezeichnung1}</span>
                          <span className="badge-count subtle">
                            {cand.occurrencesCount}× · Ges. {formatQty(cand.totalAnzahlAll)}
                          </span>
                        </div>
                        <div className="result-sub-line">
                          {[cand.bezeichnung2, cand.beschreibung].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
            Aktiv ausgewählt: <strong>{selectedCount}</strong> eindeutige Befestigungsartikel
          </span>
          <button
            type="button"
            className="btn btn-primary"
            style={{ background: '#0d9488', borderColor: '#0d9488' }}
            onClick={onClose}
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
