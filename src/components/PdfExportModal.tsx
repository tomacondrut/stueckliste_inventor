import React, { useState } from 'react';
import { FileDown, X, CheckCircle2, Users } from 'lucide-react';
import type { Buyer, FastenerScopeMode, PdfExportOptions } from '../types/bom';
import { UNASSIGNED_BUYER_ID } from '../utils/bomParser';

interface PdfExportModalProps {
  defaultProjectTitle: string;
  aggregatedCount: number;
  assemblyGroupsCount: number;
  fastenersCount: number;
  fastenerScopeMode: FastenerScopeMode;
  buyers: Buyer[];
  defaultSummaryLevel: number;
  maxSummaryLevel: number;
  preset: 'supplier' | 'fasteners';
  currentDepthSlider: number;
  activeFiltersCount: number;
  includeDoc: boolean;
  onExport: (options: PdfExportOptions) => void;
  onClose: () => void;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  defaultProjectTitle,
  aggregatedCount,
  assemblyGroupsCount,
  fastenersCount,
  fastenerScopeMode,
  buyers,
  defaultSummaryLevel,
  maxSummaryLevel,
  preset,
  currentDepthSlider,
  activeFiltersCount,
  includeDoc,
  onExport,
  onClose,
}) => {
  const todayStr = new Date().toLocaleDateString('de-DE');
  const isFastenerPreset = preset === 'fasteners';

  const scopeText =
    fastenerScopeMode === 'all'
      ? 'Alle Positionen (Gesamtsumme ohne Abzug)'
      : fastenerScopeMode === 'inside_beistell_bg'
        ? 'Nur in Beistell-Baugruppen (Vormontage)'
        : 'Nur außerhalb Beistell-Baugruppen';

  const allBuyerKeys = [...buyers.map((b) => b.id), UNASSIGNED_BUYER_ID];

  const [options, setOptions] = useState<PdfExportOptions>({
    projectTitle: defaultProjectTitle.replace(/\.xlsx?$/i, ''),
    orderNumber: '',
    supplierName: '',
    authorName: '',
    dateStr: todayStr,
    generalNote: isFastenerPreset
      ? `Gesamtübersicht Befestigungsmaterial (${scopeText}).`
      : 'Alle farblich (gelb/amber) markierten Positionen sind Beistellteile mit zugeordneter Beschaffungszuständigkeit.',
    includeSummaryHeader: true,
    includeAggregatedBeistell: !isFastenerPreset,
    includeByAssemblyBeistell: !isFastenerPreset,
    byAssemblySummaryLevel: defaultSummaryLevel,
    includeInstallationLocation: true,
    selectedBuyerIds: null, // null = alle Einkäufer
    includeFastenersList: isFastenerPreset,
    includeFullBomHighlighted: !isFastenerPreset,
    fullBomRespectCurrentFilters: true,
    fullBomRespectCurrentDepth: false,
    orientation: 'landscape',
  });

  const canExport =
    options.includeAggregatedBeistell ||
    options.includeByAssemblyBeistell ||
    options.includeFastenersList ||
    options.includeFullBomHighlighted;

  const update = <K extends keyof PdfExportOptions>(key: K, val: PdfExportOptions[K]) => {
    setOptions((prev) => ({ ...prev, [key]: val }));
  };

  const isBuyerChecked = (id: string) =>
    options.selectedBuyerIds === null || options.selectedBuyerIds.includes(id);

  const toggleBuyerSelection = (id: string) => {
    const current = options.selectedBuyerIds === null ? [...allBuyerKeys] : [...options.selectedBuyerIds];
    const idx = current.indexOf(id);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(id);

    if (current.length === allBuyerKeys.length) {
      update('selectedBuyerIds', null);
    } else {
      update('selectedBuyerIds', current);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel narrow" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <FileDown size={18} color="#1d4ed8" />
              Lieferanten-PDF exportieren
            </h3>
            <p>
              Erstellt eine übersichtliche PDF-Dokumentation über Beistellteile, Einkäufer-Zuordnung,
              Aufsummierung nach Baugruppen-Ebene und Befestigungsmaterial.
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Metadata */}
          <div>
            <strong style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>
              Dokumentdaten
            </strong>
            <div className="form-grid">
              <div className="form-field full">
                <label>Projekt / Anlagenbezeichnung</label>
                <input
                  type="text"
                  className="text-input"
                  value={options.projectTitle}
                  onChange={(e) => update('projectTitle', e.target.value)}
                />
              </div>
              <div className="form-field">
                <label>Auftrags- / Projektnummer</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z.B. 78366A"
                  value={options.orderNumber}
                  onChange={(e) => update('orderNumber', e.target.value)}
                />
              </div>
              <div className="form-field">
                <label>Lieferant</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Firmenname Lieferant"
                  value={options.supplierName}
                  onChange={(e) => update('supplierName', e.target.value)}
                />
              </div>
              <div className="form-field">
                <label>Erstellt von</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Name / Abteilung"
                  value={options.authorName}
                  onChange={(e) => update('authorName', e.target.value)}
                />
              </div>
              <div className="form-field">
                <label>Datum</label>
                <input
                  type="text"
                  className="text-input"
                  value={options.dateStr}
                  onChange={(e) => update('dateStr', e.target.value)}
                />
              </div>
              <div className="form-field full">
                <label>Allgemeiner Hinweis für den Lieferanten</label>
                <textarea
                  className="text-input"
                  rows={2}
                  value={options.generalNote}
                  onChange={(e) => update('generalNote', e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Buyer Filter for Export */}
          {(options.includeAggregatedBeistell || options.includeByAssemblyBeistell) && (
            <div
              style={{
                padding: '10px 12px',
                background: 'var(--bg-subtle)',
                borderRadius: 8,
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Users size={14} color="#2563eb" />
                  Einkäufer-Filter für Beistellteile im PDF
                </strong>
                {options.selectedBuyerIds !== null && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => update('selectedBuyerIds', null)}
                  >
                    Alle auswählen
                  </button>
                )}
              </div>
              <div className="buyer-filter-bar">
                {buyers.map((b) => {
                  const checked = isBuyerChecked(b.id);
                  return (
                    <label
                      key={b.id}
                      className="checkbox-pill"
                      style={{
                        padding: '4px 9px',
                        fontSize: 12,
                        borderColor: checked ? b.color : undefined,
                        background: checked ? '#fff' : undefined,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBuyerSelection(b.id)}
                      />
                      <span className="buyer-color-dot" style={{ background: b.color }} />
                      <span>{b.name}</span>
                    </label>
                  );
                })}
                <label
                  className="checkbox-pill"
                  style={{ padding: '4px 9px', fontSize: 12 }}
                >
                  <input
                    type="checkbox"
                    checked={isBuyerChecked(UNASSIGNED_BUYER_ID)}
                    onChange={() => toggleBuyerSelection(UNASSIGNED_BUYER_ID)}
                  />
                  <span>Nicht zugewiesen</span>
                </label>
              </div>
            </div>
          )}

          {/* Sections */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Enthaltene Kapitel im PDF</strong>

            <label
              className={`section-check-card ${options.includeAggregatedBeistell ? 'checked' : ''}`}
            >
              <input
                type="checkbox"
                checked={options.includeAggregatedBeistell}
                onChange={(e) => update('includeAggregatedBeistell', e.target.checked)}
              />
              <div>
                <div className="section-check-title">
                  1. Beistellteile – Gesamtübersicht ({aggregatedCount} eindeutige Artikel)
                </div>
                <div className="section-check-desc">
                  Gesamtheitlich über alle Baugruppen summierte Stückliste inkl. Einkäufer-Zuordnung
                  und Gesamtmenge.
                </div>
              </div>
            </label>

            <div
              className={`section-check-card ${options.includeByAssemblyBeistell ? 'checked' : ''}`}
              style={{ flexDirection: 'column', cursor: 'default' }}
            >
              <label style={{ display: 'flex', gap: 10, cursor: 'pointer', width: '100%' }}>
                <input
                  type="checkbox"
                  checked={options.includeByAssemblyBeistell}
                  onChange={(e) => update('includeByAssemblyBeistell', e.target.checked)}
                />
                <div>
                  <div className="section-check-title">
                    2. Beistellteile – Nach Baugruppen ({assemblyGroupsCount} Baugruppen)
                  </div>
                  <div className="section-check-desc">
                    Zeigt pro Baugruppe (z. B. pro Bandelement), welche Teile mitgeliefert werden –
                    wahlweise bis zu einer bestimmten Ebene aufsummiert.
                  </div>
                </div>
              </label>

              {options.includeByAssemblyBeistell && (
                <div className="sub-options-row" style={{ paddingLeft: 26, alignItems: 'center' }}>
                  <label
                    htmlFor="pdf-summary-level"
                    style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}
                  >
                    Aufsummieren bis Ebene:
                  </label>
                  <select
                    id="pdf-summary-level"
                    className="select-input"
                    style={{ fontSize: 12, padding: '4px 8px', flex: 1, minWidth: 220 }}
                    value={options.byAssemblySummaryLevel}
                    onChange={(e) => update('byAssemblySummaryLevel', Number(e.target.value))}
                  >
                    <option value={1}>Ebene 1 – pro Hauptbaugruppe / Bandelement aufsummiert</option>
                    {Array.from({ length: Math.max(0, maxSummaryLevel - 1) }).map((_, i) => {
                      const lvl = i + 2;
                      return (
                        <option key={lvl} value={lvl}>
                          Ebene {lvl} – pro Unterbaugruppe (Ebene {lvl}) aufsummiert
                        </option>
                      );
                    })}
                    <option value={0}>Alle Einzelpositionen (nicht aufsummiert)</option>
                  </select>
                </div>
              )}
            </div>

            <label
              className={`section-check-card ${options.includeFastenersList ? 'checked' : ''}`}
            >
              <input
                type="checkbox"
                checked={options.includeFastenersList}
                onChange={(e) => update('includeFastenersList', e.target.checked)}
              />
              <div>
                <div className="section-check-title">
                  Befestigungsmaterial – Schrauben- & Normteileliste ({fastenersCount} Artikel)
                </div>
                <div className="section-check-desc">
                  Aktiver Umfang: <strong>{scopeText}</strong>. Listet alle gefilterten Schrauben,
                  Scheiben, Muttern usw. mit Gesamtstückzahl.
                </div>
              </div>
            </label>

            <div
              className={`section-check-card ${options.includeFullBomHighlighted ? 'checked' : ''}`}
              style={{ flexDirection: 'column', cursor: 'default' }}
            >
              <label style={{ display: 'flex', gap: 10, cursor: 'pointer', width: '100%' }}>
                <input
                  type="checkbox"
                  checked={options.includeFullBomHighlighted}
                  onChange={(e) => update('includeFullBomHighlighted', e.target.checked)}
                />
                <div>
                  <div className="section-check-title">
                    Gesamtstückliste (Beistellteile farblich markiert)
                  </div>
                  <div className="section-check-desc">
                    Hierarchisch eingerückte Gesamtstückliste, in der alle Beistellteile farblich
                    hervorgehoben und mit Einkäufer gekennzeichnet sind.
                  </div>
                </div>
              </label>

              {options.includeFullBomHighlighted && (
                <div className="sub-options-row" style={{ paddingLeft: 26 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={options.fullBomRespectCurrentFilters}
                      onChange={(e) => update('fullBomRespectCurrentFilters', e.target.checked)}
                    />
                    Aktive Filter berücksichtigen ({activeFiltersCount} aktiv)
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={options.fullBomRespectCurrentDepth}
                      onChange={(e) => update('fullBomRespectCurrentDepth', e.target.checked)}
                    />
                    Auf aktuelle Slider-Tiefe begrenzen (Ebene 1–{currentDepthSlider})
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Druckoptionen: Einbauort & Seitenformat */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '10px 12px',
              background: 'var(--bg-subtle)',
              borderRadius: 8,
              border: '1px solid var(--border)',
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={options.includeInstallationLocation}
                onChange={(e) => update('includeInstallationLocation', e.target.checked)}
                style={{ width: 16, height: 16, accentColor: 'var(--primary)' }}
              />
              <span>Einbauort / Verbauorte in den Tabellen mitdrucken</span>
            </label>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <strong style={{ fontSize: 12.5 }}>Seitenformat:</strong>
                <select
                  className="select-input"
                  style={{ padding: '4px 8px', fontSize: 12.5 }}
                  value={options.orientation}
                  onChange={(e) =>
                    update('orientation', e.target.value as 'landscape' | 'portrait')
                  }
                >
                  <option value="landscape">A4 Querformat (empfohlen)</option>
                  <option value="portrait">A4 Hochformat</option>
                </select>
              </div>
              <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                DOC-Nummern: <strong>{includeDoc ? 'Einbezogen' : 'Ausgeblendet'}</strong>
              </span>
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canExport}
            onClick={() => {
              onExport(options);
              onClose();
            }}
          >
            <CheckCircle2 size={15} />
            PDF jetzt erzeugen & herunterladen
          </button>
        </div>
      </div>
    </div>
  );
};
