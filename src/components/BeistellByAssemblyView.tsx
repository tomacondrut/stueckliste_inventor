import React from 'react';
import { Layers, PackageCheck, PlusCircle, Trash2 } from 'lucide-react';
import type { AssemblyBeistellGroup, BomItem } from '../types/bom';
import { formatQty } from '../utils/bomParser';

interface BeistellByAssemblyViewProps {
  groups: AssemblyBeistellGroup[];
  onRemovePosition: (item: BomItem) => void;
  onOpenBeistellModal: () => void;
}

export const BeistellByAssemblyView: React.FC<BeistellByAssemblyViewProps> = ({
  groups,
  onRemovePosition,
  onOpenBeistellModal,
}) => {
  if (groups.length === 0) {
    return (
      <div className="table-card">
        <div className="empty-state">
          <PackageCheck size={40} color="#d97706" />
          <h3>Noch keine Beistellteile nach Baugruppen vorhanden</h3>
          <p>
            Sobald Sie Beistellteile definieren, werden diese hier sauber nach Hauptbaugruppen
            getrennt mit genauem Verbaupfad aufgelistet.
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
    <div>
      {groups.map((group) => (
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
            </div>
            <div className="stats-strip">
              <span className="stat-pill">
                BG-Menge: <strong>{formatQty(group.assemblyItem.anzahl)}×</strong>
              </span>
              <span className="stat-pill amber">
                <strong>{group.entries.length}</strong> Positionen ·{' '}
                <strong>{formatQty(group.totalPieces)} Stk</strong> Beistellung
              </span>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table className="bom-table">
              <thead>
                <tr>
                  <th style={{ width: 110 }}>Objekt</th>
                  <th style={{ width: 120 }}>Bauteilnummer</th>
                  <th style={{ minWidth: 170 }}>Bezeichnung 1</th>
                  <th style={{ minWidth: 150 }}>Bezeichnung 2 / Maße</th>
                  <th style={{ minWidth: 240 }}>Einbauort innerhalb der Baugruppe</th>
                  <th className="num-col" style={{ width: 88 }}>
                    Menge / BG
                  </th>
                  <th className="num-col" style={{ width: 92 }}>
                    Gesamt
                  </th>
                  <th style={{ minWidth: 130 }}>Hinweis</th>
                  <th style={{ width: 44 }}></th>
                </tr>
              </thead>
              <tbody>
                {group.entries.map((entry) => (
                  <tr key={entry.item.id}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {entry.item.objekt}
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
                    <td style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                      {entry.relativePath}
                    </td>
                    <td className="qty-cell qty-sub">{formatQty(entry.anzahlPerParent)}</td>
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
                        title="Position aus Beistellteilen entfernen"
                        onClick={() => onRemovePosition(entry.item)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
};
