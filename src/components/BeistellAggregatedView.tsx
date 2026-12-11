import React from 'react';
import { PackageCheck, Trash2, PlusCircle, MapPin } from 'lucide-react';
import type { AggregatedBeistellteil } from '../types/bom';
import { formatQty } from '../utils/bomParser';

interface BeistellAggregatedViewProps {
  items: AggregatedBeistellteil[];
  affectedAssembliesCount: number;
  onUpdateNote: (keyOrPartNumber: string, note: string) => void;
  onRemoveAggregated: (agg: AggregatedBeistellteil) => void;
  onOpenBeistellModal: () => void;
}

export const BeistellAggregatedView: React.FC<BeistellAggregatedViewProps> = ({
  items,
  affectedAssembliesCount,
  onUpdateNote,
  onRemoveAggregated,
  onOpenBeistellModal,
}) => {
  const totalPieces = items.reduce((sum, item) => sum + item.totalAnzahl, 0);
  const totalOccurrences = items.reduce((sum, item) => sum + item.occurrencesCount, 0);

  if (items.length === 0) {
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

      <div className="table-card">
        <div className="table-scroll">
          <table className="bom-table">
            <thead>
              <tr>
                <th style={{ width: 42 }}>#</th>
                <th style={{ minWidth: 120 }}>Bauteilnummer</th>
                <th style={{ minWidth: 175 }}>Bezeichnung 1</th>
                <th style={{ minWidth: 150 }}>Bezeichnung 2 / Maße</th>
                <th style={{ minWidth: 160 }}>Beschreibung</th>
                <th className="num-col" style={{ width: 95 }}>
                  Gesamtmenge
                </th>
                <th style={{ minWidth: 320 }}>Verbaut in (Baugruppen & Positionen)</th>
                <th style={{ minWidth: 170 }}>Hinweis (PDF)</th>
                <th style={{ width: 46 }}></th>
              </tr>
            </thead>
            <tbody>
              {items.map((agg, index) => {
                const noteKey = agg.bauteilnummer || agg.usages[0]?.item.id || agg.key;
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
                    <td style={{ fontWeight: 600 }}>{agg.bezeichnung1 || '—'}</td>
                    <td style={{ color: 'var(--ink-secondary)' }}>{agg.bezeichnung2}</td>
                    <td style={{ color: 'var(--ink-muted)', fontSize: 12.5 }}>
                      {agg.beschreibung}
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
                      </div>
                    </td>
                    <td>
                      <input
                        type="text"
                        className="note-inline-input"
                        placeholder="z.B. Beistellung ab Lager..."
                        value={agg.note}
                        onChange={(e) => onUpdateNote(noteKey, e.target.value)}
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
      </div>
    </div>
  );
};
