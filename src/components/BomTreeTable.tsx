import React from 'react';
import {
  ChevronDown,
  ChevronRight,
  PackageCheck,
  PackagePlus,
  CornerDownRight,
  Layers,
} from 'lucide-react';
import type { BomItem } from '../types/bom';
import type { FlattenedTreeRow } from '../utils/bomParser';
import { formatQty } from '../utils/bomParser';

interface BomTreeTableProps {
  rows: FlattenedTreeRow[];
  partOccurrenceCounts: Record<string, number>;
  beistellAssignScope: 'part' | 'position';
  onToggleExpand: (id: string) => void;
  onToggleBeistellteil: (item: BomItem) => void;
  extraHeaders: string[];
}

interface BomRowProps {
  row: FlattenedTreeRow;
  occurrenceCount: number;
  beistellAssignScope: 'part' | 'position';
  onToggleExpand: (id: string) => void;
  onToggleBeistellteil: (item: BomItem) => void;
  extraHeaders: string[];
}

const BomRow = React.memo<BomRowProps>(
  ({
    row,
    occurrenceCount,
    beistellAssignScope,
    onToggleExpand,
    onToggleBeistellteil,
    extraHeaders,
  }) => {
    const { item } = row;
    const indentSteps = Math.max(0, item.depth - 1);

    const rowClasses = [
      item.depth === 1 ? 'row-depth-1' : '',
      row.isContextOnly ? 'row-context-only' : '',
      row.isBeistellteil ? 'row-beistellteil' : '',
      row.coveredByBeistellAncestor ? 'row-inside-beistell' : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <tr className={rowClasses}>
        <td>
          <div className="objekt-cell">
            {indentSteps > 0 && (
              <span className="tree-indent-guides" aria-hidden="true">
                {Array.from({ length: indentSteps }).map((_, idx) => (
                  <span key={idx} className="tree-guide-step" />
                ))}
              </span>
            )}
            {row.hasVisibleChildren ? (
              <button
                type="button"
                className="expand-btn"
                onClick={() => onToggleExpand(item.id)}
                title={row.isExpanded ? 'Baugruppe zuklappen' : 'Baugruppe aufklappen'}
                aria-label={row.isExpanded ? 'Zuklappen' : 'Aufklappen'}
              >
                {row.isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              </button>
            ) : (
              <span className="leaf-spacer" aria-hidden="true">
                {item.depth > 1 ? <CornerDownRight size={12} /> : null}
              </span>
            )}
            <span
              className="objekt-badge"
              style={{ cursor: row.hasVisibleChildren ? 'pointer' : 'default' }}
              onClick={() => {
                if (row.hasVisibleChildren) onToggleExpand(item.id);
              }}
            >
              {item.objekt}
            </span>
            {row.hasVisibleChildren && (
              <span className="child-count-tag" title="Unterpositionen in aktueller Ansicht">
                {row.visibleChildrenCount}
              </span>
            )}
            {!row.isBeistellteil && row.hasBeistellteilDescendant && (
              <span
                className="contains-beistell-dot"
                title="Diese Baugruppe enthält mindestens ein Beistellteil"
              >
                BT
              </span>
            )}
          </div>
        </td>
        <td>
          {item.isDoc ? (
            <span className="doc-badge" title="DOC-Nummer">
              {item.bauteilnummer}
            </span>
          ) : item.bauteilnummer ? (
            <span className="part-num">{item.bauteilnummer}</span>
          ) : (
            <span className="no-art-badge">ohne Artikelnr.</span>
          )}
        </td>
        <td className="qty-cell qty-sub" title="Menge innerhalb der übergeordneten Baugruppe">
          {formatQty(item.anzahl)}
        </td>
        <td
          className="qty-cell qty-total"
          title="Gesamtmenge (multipliziert über alle übergeordneten Baugruppen)"
        >
          {formatQty(item.totalAnzahl)}
        </td>
        <td>{item.bezeichnung1 || <span style={{ color: '#94a3b8' }}>—</span>}</td>
        <td style={{ color: 'var(--ink-secondary)' }}>{item.bezeichnung2}</td>
        <td style={{ color: 'var(--ink-muted)', fontSize: '12.5px' }}>{item.beschreibung}</td>
        {extraHeaders.map((h) => (
          <td key={h} style={{ color: 'var(--ink-muted)', fontSize: '12.5px' }}>
            {item.extraColumns[h] || ''}
          </td>
        ))}
        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
          {row.coveredByBeistellAncestor ? (
            <span
              className={`covered-beistell-badge ${row.isDirectlyMarkedBeistellteil ? 'also-separate' : ''}`}
              title={
                row.isDirectlyMarkedBeistellteil
                  ? `Bereits in komplett gelieferter Beistell-Baugruppe ${row.coveredByBeistellAncestor.objekt} (${row.coveredByBeistellAncestor.bezeichnung1}) enthalten – wird NICHT doppelt zur Gesamtsumme gezählt.`
                  : `Unterteil der komplett gelieferten Beistell-Baugruppe ${row.coveredByBeistellAncestor.objekt} (${row.coveredByBeistellAncestor.bezeichnung1}).`
              }
            >
              <Layers size={11} />
              In BG {row.coveredByBeistellAncestor.objekt} enthalten
            </span>
          ) : (
            <>
              <button
                type="button"
                className={`beistell-toggle-btn ${row.isBeistellteil ? 'active' : ''}`}
                onClick={() => onToggleBeistellteil(item)}
                title={
                  beistellAssignScope === 'part' && item.bauteilnummer
                    ? `Beistellteil umschalten für alle ${occurrenceCount} Vorkommen von ${item.bauteilnummer}`
                    : `Beistellteil nur für Position ${item.objekt} umschalten`
                }
              >
                {row.isBeistellteil ? (
                  <>
                    <PackageCheck size={13} />
                    {row.hasVisibleChildren ? 'Beistell-BG' : 'Beistellteil'}
                  </>
                ) : (
                  <>
                    <PackagePlus size={13} />
                    Beistellen
                  </>
                )}
              </button>
              {occurrenceCount > 1 && item.bauteilnummer && (
                <span
                  className="occurrence-hint"
                  title={`Artikel ${item.bauteilnummer} kommt ${occurrenceCount}× in der Stückliste vor`}
                >
                  {occurrenceCount}×
                </span>
              )}
            </>
          )}
        </td>
      </tr>
    );
  }
);

BomRow.displayName = 'BomRow';

export const BomTreeTable: React.FC<BomTreeTableProps> = ({
  rows,
  partOccurrenceCounts,
  beistellAssignScope,
  onToggleExpand,
  onToggleBeistellteil,
  extraHeaders,
}) => {
  if (rows.length === 0) {
    return (
      <div className="table-card">
        <div className="empty-state">
          <h3>Keine Positionen sichtbar</h3>
          <p>
            Aktuelle Suchbegriffe, aktive Filter oder die DOC-Einstellung blenden alle Positionen
            aus. Passen Sie die Filter an oder deaktivieren Sie aktive Filterregeln.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="table-card">
      <div className="table-scroll">
        <table className="bom-table">
          <thead>
            <tr>
              <th style={{ minWidth: 210 }}>Objekt (Hierarchie)</th>
              <th style={{ minWidth: 125 }}>Bauteilnummer</th>
              <th className="num-col" style={{ width: 78 }} title="Menge je übergeordneter Baugruppe">
                Anzahl
              </th>
              <th
                className="num-col"
                style={{ width: 84 }}
                title="Gesamtmenge über alle Baugruppen-Ebenen"
              >
                Gesamt
              </th>
              <th style={{ minWidth: 190 }}>Bezeichnung 1</th>
              <th style={{ minWidth: 165 }}>Bezeichnung 2 / Maße</th>
              <th style={{ minWidth: 180 }}>Beschreibung</th>
              {extraHeaders.map((h) => (
                <th key={h}>{h}</th>
              ))}
              <th style={{ textAlign: 'right', minWidth: 145 }}>Beistellteil</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <BomRow
                key={row.item.id}
                row={row}
                occurrenceCount={
                  row.item.bauteilnummer ? partOccurrenceCounts[row.item.bauteilnummer] ?? 1 : 1
                }
                beistellAssignScope={beistellAssignScope}
                onToggleExpand={onToggleExpand}
                onToggleBeistellteil={onToggleBeistellteil}
                extraHeaders={extraHeaders}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
