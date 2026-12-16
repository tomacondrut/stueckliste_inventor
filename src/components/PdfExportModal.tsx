import React, { useState } from 'react';
import { FileDown, FileSpreadsheet, X, Users, Tags, GitBranch } from 'lucide-react';
import type {
  Buyer,
  Category,
  FastenerScopeMode,
  PdfExportOptions,
  PersistedExportMeta,
  RevisionState,
  SortMode,
} from '../types/bom';
import { UNASSIGNED_BUYER_ID, UNASSIGNED_CATEGORY_ID } from '../utils/bomParser';
import {
  buildExportFileName,
  formatRevisionDisplay,
  getActiveBaselineEntry,
} from '../utils/revisionDiff';

export type PdfModalPreset = 'bandhersteller' | 'supplier' | 'lieferabstimmung' | 'fasteners';

interface PdfExportModalProps {
  defaultProjectTitle: string;
  aggregatedCount: number;
  assemblyGroupsCount: number;
  lieferabstimmungSuppliersCount: number;
  lieferabstimmungPartsCount: number;
  fastenersCount: number;
  fastenerScopeMode: FastenerScopeMode;
  buyers: Buyer[];
  categories: Category[];
  defaultSummaryLevel: number;
  maxSummaryLevel: number;
  defaultSortMode: SortMode;
  preset: PdfModalPreset;
  currentDepthSlider: number;
  activeFiltersCount: number;
  includeDoc: boolean;
  revisionState: RevisionState;
  savedExportMeta: PersistedExportMeta;
  onUpdateExportMeta: (patch: Partial<PersistedExportMeta>) => void;
  onExportPdf: (options: PdfExportOptions) => void;
  onExportExcel: (options: PdfExportOptions) => void | Promise<void>;
  onClose: () => void;
}

export const PdfExportModal: React.FC<PdfExportModalProps> = ({
  defaultProjectTitle,
  aggregatedCount,
  assemblyGroupsCount,
  lieferabstimmungSuppliersCount,
  lieferabstimmungPartsCount,
  fastenersCount,
  fastenerScopeMode,
  buyers,
  categories,
  defaultSummaryLevel,
  maxSummaryLevel,
  defaultSortMode,
  preset,
  currentDepthSlider,
  activeFiltersCount,
  includeDoc,
  revisionState,
  savedExportMeta,
  onUpdateExportMeta,
  onExportPdf,
  onExportExcel,
  onClose,
}) => {
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportingExcel, setExportingExcel] = useState(false);
  const todayStr = new Date().toLocaleDateString('de-DE');

  const scopeText =
    fastenerScopeMode === 'all'
      ? 'Alle Positionen (Gesamtsumme ohne Abzug)'
      : fastenerScopeMode === 'inside_beistell_bg'
        ? 'Nur in Beistell-Baugruppen (Vormontage)'
        : 'Nur außerhalb Beistell-Baugruppen';

  const allBuyerKeys = [...buyers.map((b) => b.id), UNASSIGNED_BUYER_ID];
  const allCategoryKeys = [...categories.map((c) => c.id), UNASSIGNED_CATEGORY_ID];

  const buildInitialOptions = (p: PdfModalPreset): PdfExportOptions => ({
    projectTitle: savedExportMeta.projectTitle || defaultProjectTitle.replace(/\.xlsx?$/i, ''),
    orderNumber: savedExportMeta.orderNumber || '',
    supplierName: savedExportMeta.supplierName || '',
    authorName: savedExportMeta.authorName || '',
    dateStr: todayStr,
    generalNote:
      p === 'bandhersteller'
        ? 'Alle aufgelisteten sowie in der Gesamtstückliste farblich (gelb/amber) markierten Positionen werden als Beistellteile beigestellt.'
        : p === 'lieferabstimmung'
          ? 'Lieferabstimmung: Aufsummierte Einzelteile getrennt nach Lieferanten/Einkäufern (ohne Baugruppenstruktur).'
          : p === 'fasteners'
            ? `Gesamtübersicht Befestigungsmaterial (${scopeText}).`
            : 'Alle farblich (gelb/amber) markierten Positionen sind Beistellteile mit zugeordneter Beschaffungszuständigkeit.',
    includeSummaryHeader: true,
    includeAggregatedBeistell: p === 'bandhersteller' || p === 'supplier',
    includeByAssemblyBeistell: p === 'bandhersteller' || p === 'supplier',
    byAssemblySummaryLevel: defaultSummaryLevel,
    includeInstallationLocation: false,
    includeBuyerColumn: p !== 'bandhersteller',
    listSortMode: p === 'lieferabstimmung' && defaultSortMode === 'numbering' ? 'category_asc' : defaultSortMode,
    selectedBuyerIds: null,
    selectedCategoryIds: null,
    includeLieferabstimmung: p === 'lieferabstimmung',
    lieferabstimmungExplodeAssemblies: false,
    lieferabstimmungPageBreakPerSupplier: true,
    includeFastenersList: p === 'fasteners',
    includeFullBomHighlighted: p === 'bandhersteller' || p === 'supplier',
    fullBomRespectCurrentFilters: true,
    fullBomRespectCurrentDepth: false,
    fullBomHideChildrenOfBeistellBg: true,
    orientation: 'landscape',
  });

  const [activePreset, setActivePreset] = useState<PdfModalPreset>(preset);
  const [options, setOptions] = useState<PdfExportOptions>(() => buildInitialOptions(preset));

  const applyPreset = (p: PdfModalPreset) => {
    setActivePreset(p);
    setOptions((prev) => ({
      ...buildInitialOptions(p),
      projectTitle: prev.projectTitle,
      orderNumber: prev.orderNumber,
      supplierName: prev.supplierName,
      authorName: prev.authorName,
      dateStr: prev.dateStr,
      orientation: prev.orientation,
      listSortMode:
        p === 'lieferabstimmung' && prev.listSortMode === 'numbering'
          ? 'category_asc'
          : prev.listSortMode,
    }));
  };

  const canExport =
    options.includeLieferabstimmung ||
    options.includeAggregatedBeistell ||
    options.includeByAssemblyBeistell ||
    options.includeFastenersList ||
    options.includeFullBomHighlighted;

  const update = <K extends keyof PdfExportOptions>(key: K, val: PdfExportOptions[K]) => {
    setOptions((prev) => ({ ...prev, [key]: val }));
    if (
      key === 'orderNumber' ||
      key === 'authorName' ||
      key === 'supplierName' ||
      key === 'projectTitle'
    ) {
      onUpdateExportMeta({ [key]: val as string });
    }
  };

  const baselineEntry = getActiveBaselineEntry(revisionState);
  const activeRevDisplay = revisionState.released
    ? formatRevisionDisplay(revisionState.currentRevision)
    : '';
  const previewBaseFileName = buildExportFileName(
    options.projectTitle,
    defaultProjectTitle,
    options,
    revisionState,
    'xlsx'
  ).replace(/\.xlsx$/i, '');

  const isBuyerChecked = (id: string) =>
    options.selectedBuyerIds === null || options.selectedBuyerIds.includes(id);

  const toggleBuyerSelection = (id: string) => {
    const current =
      options.selectedBuyerIds === null ? [...allBuyerKeys] : [...options.selectedBuyerIds];
    const idx = current.indexOf(id);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(id);
    update('selectedBuyerIds', current.length === allBuyerKeys.length ? null : current);
  };

  const isCategoryChecked = (id: string) =>
    options.selectedCategoryIds === null || options.selectedCategoryIds.includes(id);

  const toggleCategorySelection = (id: string) => {
    const current =
      options.selectedCategoryIds === null
        ? [...allCategoryKeys]
        : [...options.selectedCategoryIds];
    const idx = current.indexOf(id);
    if (idx >= 0) current.splice(idx, 1);
    else current.push(id);
    update('selectedCategoryIds', current.length === allCategoryKeys.length ? null : current);
  };

  const showBeistellFilters =
    options.includeLieferabstimmung ||
    options.includeAggregatedBeistell ||
    options.includeByAssemblyBeistell;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel narrow" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <FileDown size={18} color="#00918e" />
              Export konfigurieren (PDF & Excel)
            </h3>
            <p>
              Wählen Sie eine Vorlage (z. B. Bandhersteller oder Lieferabstimmung) und exportieren
              Sie das Ergebnis wahlweise als bearbeitbare Excel-Datei (.xlsx) oder als PDF.
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Export Quick Presets */}
          <div>
            <strong style={{ fontSize: 12.5, display: 'block', marginBottom: 6 }}>
              Export-Vorlage (Schnellauswahl)
            </strong>
            <div className="scope-segmented" style={{ width: '100%' }}>
              <button
                type="button"
                className={`scope-seg-btn ${activePreset === 'bandhersteller' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => applyPreset('bandhersteller')}
                title="Beistellteile, nach Baugruppen & markierte Gesamtstückliste OHNE Einkäufer-Spalte"
              >
                Bandhersteller (ohne Einkäufer)
              </button>
              <button
                type="button"
                className={`scope-seg-btn ${activePreset === 'supplier' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => applyPreset('supplier')}
                title="Vollständige Übersicht inkl. Einkäufer-Zuordnung"
              >
                Vollständig (mit Einkäufer)
              </button>
              <button
                type="button"
                className={`scope-seg-btn ${activePreset === 'lieferabstimmung' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => applyPreset('lieferabstimmung')}
                title="Einzelteile ohne Baugruppen getrennt nach Lieferanten"
              >
                Lieferabstimmung
              </button>
              <button
                type="button"
                className={`scope-seg-btn ${activePreset === 'fasteners' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => applyPreset('fasteners')}
                title="Nur Befestigungsmaterial / Schraubenliste"
              >
                Befestigungsmaterial
              </button>
            </div>
          </div>

          {/* Metadata */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                flexWrap: 'wrap',
                marginBottom: 8,
              }}
            >
              <strong style={{ fontSize: 13 }}>Dokumentdaten</strong>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 11.5,
                  fontWeight: 600,
                  padding: '3px 9px',
                  borderRadius: 999,
                  background: revisionState.released ? '#e6f5f4' : '#f1f5f9',
                  color: revisionState.released ? '#006f6d' : '#475569',
                  border: `1px solid ${revisionState.released ? '#99dedc' : '#cbd5e1'}`,
                }}
              >
                <GitBranch size={13} />
                {revisionState.released ? (
                  <>
                    Revision: <strong>{activeRevDisplay}</strong>
                    {baselineEntry && (
                      <span style={{ fontWeight: 500, color: '#0f766e' }}>
                        · Diff ggü. {formatRevisionDisplay(baselineEntry.revision)}
                      </span>
                    )}
                  </>
                ) : (
                  'Revision: Entwurf (noch nicht freigegeben)'
                )}
              </span>
            </div>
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
                <label>Lieferant / Empfänger</label>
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
                <label>Allgemeiner Hinweis</label>
                <textarea
                  className="text-input"
                  rows={2}
                  value={options.generalNote}
                  onChange={(e) => update('generalNote', e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Buyer & Category Filters */}
          {showBeistellFilters && (
            <div
              style={{
                padding: '10px 12px',
                background: 'var(--bg-subtle)',
                borderRadius: 8,
                border: '1px solid var(--border)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 6,
                  }}
                >
                  <strong style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Users size={14} color="#00918e" />
                    Einkäufer / Lieferanten im Export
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
                          padding: '3px 8px',
                          fontSize: 11.5,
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
                  <label className="checkbox-pill" style={{ padding: '3px 8px', fontSize: 11.5 }}>
                    <input
                      type="checkbox"
                      checked={isBuyerChecked(UNASSIGNED_BUYER_ID)}
                      onChange={() => toggleBuyerSelection(UNASSIGNED_BUYER_ID)}
                    />
                    <span>Nicht zugewiesen</span>
                  </label>
                </div>
              </div>

              <div style={{ paddingTop: 8, borderTop: '1px dashed var(--border)' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 6,
                  }}
                >
                  <strong style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Tags size={14} color="#7c3aed" />
                    Kategorien im PDF
                  </strong>
                  {options.selectedCategoryIds !== null && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => update('selectedCategoryIds', null)}
                    >
                      Alle auswählen
                    </button>
                  )}
                </div>
                <div className="buyer-filter-bar">
                  {categories.map((c) => {
                    const checked = isCategoryChecked(c.id);
                    return (
                      <label
                        key={c.id}
                        className="checkbox-pill"
                        style={{
                          padding: '3px 8px',
                          fontSize: 11.5,
                          borderColor: checked ? c.color : undefined,
                          background: checked ? '#fff' : undefined,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCategorySelection(c.id)}
                        />
                        <span className="buyer-color-dot" style={{ background: c.color }} />
                        <span>{c.name}</span>
                      </label>
                    );
                  })}
                  <label className="checkbox-pill" style={{ padding: '3px 8px', fontSize: 11.5 }}>
                    <input
                      type="checkbox"
                      checked={isCategoryChecked(UNASSIGNED_CATEGORY_ID)}
                      onChange={() => toggleCategorySelection(UNASSIGNED_CATEGORY_ID)}
                    />
                    <span>Ohne Kategorie</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Sections */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Enthaltene Kapitel im PDF</strong>

            {/* NEW: Lieferabstimmung */}
            <div
              className={`section-check-card ${options.includeLieferabstimmung ? 'checked' : ''}`}
              style={{ flexDirection: 'column', cursor: 'default' }}
            >
              <label style={{ display: 'flex', gap: 10, cursor: 'pointer', width: '100%' }}>
                <input
                  type="checkbox"
                  checked={options.includeLieferabstimmung}
                  onChange={(e) => update('includeLieferabstimmung', e.target.checked)}
                />
                <div>
                  <div className="section-check-title">
                    Lieferabstimmung – Teile getrennt nach Lieferanten (
                    {lieferabstimmungSuppliersCount} Lieferanten · {lieferabstimmungPartsCount}{' '}
                    Artikel)
                  </div>
                  <div className="section-check-desc">
                    Listet je Lieferant/Einkäufer getrennt alle Positionen aufsummiert und nach
                    Kategorien sortiert auf. Unterteile & Schrauben kompletter Beistell-Baugruppen
                    werden standardmäßig nicht doppelt aufgezählt (der Lieferant ermittelt diese
                    selbst).
                  </div>
                </div>
              </label>

              {options.includeLieferabstimmung && (
                <div className="sub-options-row" style={{ paddingLeft: 26 }}>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={options.lieferabstimmungExplodeAssemblies}
                      onChange={(e) =>
                        update('lieferabstimmungExplodeAssemblies', e.target.checked)
                      }
                    />
                    Unterteile kompletter Beistell-Baugruppen einzeln auflösen (optional)
                  </label>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={options.lieferabstimmungPageBreakPerSupplier}
                      onChange={(e) =>
                        update('lieferabstimmungPageBreakPerSupplier', e.target.checked)
                      }
                    />
                    Jeden Lieferanten auf neuer Seite beginnen
                  </label>
                </div>
              )}
            </div>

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
                  Beistellteile – Gesamtübersicht ({aggregatedCount} eindeutige Artikel)
                </div>
                <div className="section-check-desc">
                  Gesamtheitlich über alle Baugruppen summierte Stückliste inkl. Einkäufer,
                  Kategorie und Gesamtmenge.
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
                    Beistellteile – Nach Baugruppen ({assemblyGroupsCount} Baugruppen)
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
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={options.fullBomRespectCurrentFilters}
                      onChange={(e) => update('fullBomRespectCurrentFilters', e.target.checked)}
                    />
                    Aktive Filter berücksichtigen ({activeFiltersCount} aktiv)
                  </label>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={options.fullBomRespectCurrentDepth}
                      onChange={(e) => update('fullBomRespectCurrentDepth', e.target.checked)}
                    />
                    Auf aktuelle Slider-Tiefe begrenzen (Ebene 1–{currentDepthSlider})
                  </label>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={options.fullBomHideChildrenOfBeistellBg}
                      onChange={(e) => update('fullBomHideChildrenOfBeistellBg', e.target.checked)}
                    />
                    Unterteile / Schrauben kompletter Beistell-Baugruppen ausblenden
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Druckoptionen */}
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
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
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
                <span>Einbauort / Verbauorte mitdrucken (inkl. Lieferabstimmung)</span>
              </label>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
                title="Deaktivieren für Bandhersteller-PDF: druckt Beistellteile & markierte Stückliste ohne Einkäufer-Angabe"
              >
                <input
                  type="checkbox"
                  checked={options.includeBuyerColumn}
                  onChange={(e) => update('includeBuyerColumn', e.target.checked)}
                  style={{ width: 16, height: 16, accentColor: 'var(--primary)' }}
                />
                <span>Einkäufer / Lieferant in Tabellen mitdrucken</span>
              </label>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 12.5 }}>Sortierung (Listen):</strong>
                <select
                  className="select-input"
                  style={{ padding: '4px 8px', fontSize: 12.5 }}
                  value={options.listSortMode}
                  onChange={(e) => update('listSortMode', e.target.value as SortMode)}
                >
                  <option value="numbering">Nummerierung (aufsteigend)</option>
                  <option value="numbering_desc">Nummerierung (absteigend)</option>
                  <option value="alpha_asc">Bezeichnung 1 (A–Z)</option>
                  <option value="alpha_desc">Bezeichnung 1 (Z–A)</option>
                  <option value="bez2_asc">Bezeichnung 2 (A–Z)</option>
                  <option value="bez2_desc">Bezeichnung 2 (Z–A)</option>
                  <option value="beschr_asc">Beschreibung (A–Z)</option>
                  <option value="beschr_desc">Beschreibung (Z–A)</option>
                  <option value="category_asc">Kategorie (A–Z)</option>
                  <option value="category_desc">Kategorie (Z–A)</option>
                  <option value="buyer_asc">Einkäufer (A–Z)</option>
                  <option value="buyer_desc">Einkäufer (Z–A)</option>
                  <option value="qty_desc">Gesamtmenge (absteigend)</option>
                  <option value="qty_asc">Gesamtmenge (aufsteigend)</option>
                  <option value="qty_bg_desc">Menge / BG (absteigend)</option>
                  <option value="qty_bg_asc">Menge / BG (aufsteigend)</option>
                  <option value="partnumber_asc">Artikelnummer (aufsteigend)</option>
                  <option value="partnumber_desc">Artikelnummer (absteigend)</option>
                </select>
                <strong style={{ fontSize: 12.5 }}>Format:</strong>
                <select
                  className="select-input"
                  style={{ padding: '4px 8px', fontSize: 12.5 }}
                  value={options.orientation}
                  onChange={(e) =>
                    update('orientation', e.target.value as 'landscape' | 'portrait')
                  }
                >
                  <option value="landscape">A4 Querformat</option>
                  <option value="portrait">A4 Hochformat</option>
                </select>
              </div>
              <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                DOC-Nummern: <strong>{includeDoc ? 'Einbezogen' : 'Ausgeblendet'}</strong>
              </span>
            </div>

            <div
              style={{
                paddingTop: 8,
                borderTop: '1px dashed var(--border)',
                fontSize: 11.5,
                color: 'var(--ink-secondary)',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                flexWrap: 'wrap',
              }}
            >
              <strong>Dateiname:</strong>
              <code
                style={{
                  fontSize: 11.5,
                  padding: '2px 7px',
                  borderRadius: 5,
                  background: '#ffffff',
                  border: '1px solid var(--border)',
                  color: 'var(--ink)',
                  wordBreak: 'break-all',
                }}
              >
                {previewBaseFileName}.xlsx / .pdf
              </code>
            </div>
          </div>
        </div>

        <div className="modal-footer" style={{ flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button type="button" className="btn" onClick={onClose}>
              Schließen
            </button>
            {exportStatus && (
              <span style={{ fontSize: 12, fontWeight: 600, color: '#166534' }}>
                ✓ {exportStatus}
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-excel"
              disabled={!canExport || exportingExcel}
              onClick={async () => {
                setExportingExcel(true);
                setExportStatus('Excel wird erstellt…');
                try {
                  await onExportExcel(options);
                  setExportStatus('Excel (.xlsx) heruntergeladen');
                } catch (err) {
                  console.error(err);
                  setExportStatus('Fehler beim Excel-Export');
                } finally {
                  setExportingExcel(false);
                }
              }}
            >
              <FileSpreadsheet size={15} />
              {exportingExcel ? 'Erstelle Excel…' : 'Excel (.xlsx) exportieren'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canExport}
              onClick={() => {
                onExportPdf(options);
                setExportStatus('PDF heruntergeladen');
              }}
            >
              <FileDown size={15} />
              PDF exportieren
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
