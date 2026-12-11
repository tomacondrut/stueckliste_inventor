import React, { useState } from 'react';
import { FileDown, X, CheckCircle2 } from 'lucide-react';
import type { FastenerScopeMode, PdfExportOptions } from '../types/bom';

interface PdfExportModalProps {
  defaultProjectTitle: string;
  aggregatedCount: number;
  assemblyGroupsCount: number;
  fastenersCount: number;
  fastenerScopeMode: FastenerScopeMode;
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

  const [options, setOptions] = useState<PdfExportOptions>({
    projectTitle: defaultProjectTitle.replace(/\.xlsx?$/i, ''),
    orderNumber: '',
    supplierName: '',
    authorName: '',
    dateStr: todayStr,
    generalNote: isFastenerPreset
      ? `Gesamtübersicht Befestigungsmaterial (${scopeText}).`
      : 'Alle farblich (gelb/amber) markierten Positionen sind Beistellteile und werden durch uns beigestellt.',
    includeSummaryHeader: true,
    includeAggregatedBeistell: !isFastenerPreset,
    includeByAssemblyBeistell: !isFastenerPreset,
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
              Erstellt eine übersichtliche PDF-Dokumentation über alle mitgelieferten
              Beistellteile und deren genaue Verbauorte.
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
                  Gesamtheitlich über alle Baugruppen summierte Stückliste aller mitgelieferten
                  Teile inkl. Gesamtmenge und Auflistung aller Verbauorte.
                </div>
              </div>
            </label>

            <label
              className={`section-check-card ${options.includeByAssemblyBeistell ? 'checked' : ''}`}
            >
              <input
                type="checkbox"
                checked={options.includeByAssemblyBeistell}
                onChange={(e) => update('includeByAssemblyBeistell', e.target.checked)}
              />
              <div>
                <div className="section-check-title">
                  2. Beistellteile – Separat nach Baugruppen ({assemblyGroupsCount} Hauptbaugruppen)
                </div>
                <div className="section-check-desc">
                  Aufschlüsselung je Hauptbaugruppe mit exaktem Einbauort und Mengen pro Baugruppe
                  sowie Gesamtmenge.
                </div>
              </div>
            </label>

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
                  Scheiben, Muttern usw. mit Gesamtstückzahl und Verbauorten.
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
                    3. Gesamtstückliste (Beistellteile farblich markiert)
                  </div>
                  <div className="section-check-desc">
                    Hierarchisch eingerückte Gesamtstückliste, in der alle Beistellteile farblich
                    hervorgehoben und mit „BEISTELLTEIL“ gekennzeichnet sind.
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

          {/* Layout & DOC Info */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              padding: '10px 12px',
              background: 'var(--bg-subtle)',
              borderRadius: 8,
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <strong style={{ fontSize: 12.5 }}>Seitenformat:</strong>
              <select
                className="select-input"
                style={{ padding: '4px 8px', fontSize: 12.5 }}
                value={options.orientation}
                onChange={(e) => update('orientation', e.target.value as 'landscape' | 'portrait')}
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
