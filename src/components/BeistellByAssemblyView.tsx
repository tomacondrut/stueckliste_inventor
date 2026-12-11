import React, { useMemo } from 'react';
import { Layers, PackageCheck, PlusCircle, Trash2, RotateCcw } from 'lucide-react';
import type { AssemblyBeistellGroup, BomItem } from '../types/bom';
import { formatQty } from '../utils/bomParser';
import { useColumnWidths, type ColumnDef } from '../hooks/useColumnWidths';
import { ResizableTh } from './ResizableTh';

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
  const columns: ColumnDef[] = useMemo(
    () => [
      { id: 'objekt', defaultWidth: 120, minWidth: 75 },
      { id: 'bn', defaultWidth: 130, minWidth: 85 },
      { id: 'bez1', defaultWidth: 205, minWidth: 100 },
      { id: 'bez2', defaultWidth: 175, minWidth: 95 },
      { id: 'path', defaultWidth: 290, minWidth: 130 },
      { id: 'qtyBg', defaultWidth: 96, minWidth: 70 },
      { id: 'qtyTotal', defaultWidth: 96, minWidth: 70 },
      { id: 'note', defaultWidth: 160, minWidth: 90 },
      { id: 'actions', defaultWidth: 50, minWidth: 42 },
    ],
    []
  );

  const { getWidth, startResize, resetColumn, resetAllColumns, totalWidth } = useColumnWidths(
    'beistell_by_asm',
    columns
  );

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
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <button type="button" className="btn btn-sm" onClick={resetAllColumns}>
          <RotateCcw size={12} />
          Spaltenbreiten zurücksetzen
        </button>
      </div>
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
            <table className="bom-table" style={{ width: Math.max(totalWidth, 960) }}>
              <colgroup>
                {columns.map((c) => (
                  <col key={c.id} style={{ width: getWidth(c.id) }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <ResizableTh colId="objekt" width={getWidth('objekt')} onStartResize={startResize} onResetColumn={resetColumn}>
                    Objekt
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
