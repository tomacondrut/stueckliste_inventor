import React, { useState } from 'react';
import {
  GitBranch,
  X,
  CheckCircle2,
  ArrowUpCircle,
  Edit3,
  History,
  RotateCcw,
  BookmarkCheck,
  AlertTriangle,
} from 'lucide-react';
import type { RevisionScheme, RevisionState } from '../types/bom';
import {
  findNextLowerRevisionEntry,
  formatRevisionDisplay,
  getDefaultInitialRevision,
  getNextRevisionCode,
  type RevisionChangeSummary,
} from '../utils/revisionDiff';

interface RevisionModalProps {
  revisionState: RevisionState;
  changeSummary: RevisionChangeSummary;
  onChangeScheme: (scheme: RevisionScheme) => void;
  onReleaseInitial: (initialRev: string, note: string) => void;
  onBumpRevision: (note: string) => void;
  onManualOverrideRevision: (manualRev: string) => void;
  onSelectCompareBaseline: (entryId: string) => void;
  onFreezeCurrentAsBaseline: () => void;
  onResetRevisionSystem: () => void;
  onClose: () => void;
}

export const RevisionModal: React.FC<RevisionModalProps> = ({
  revisionState,
  changeSummary,
  onChangeScheme,
  onReleaseInitial,
  onBumpRevision,
  onManualOverrideRevision,
  onSelectCompareBaseline,
  onFreezeCurrentAsBaseline,
  onResetRevisionSystem,
  onClose,
}) => {
  const [initialRevInput, setInitialRevInput] = useState<string>(() =>
    getDefaultInitialRevision(revisionState.scheme)
  );
  const [releaseNote, setReleaseNote] = useState<string>(
    revisionState.released ? '' : 'Erstausgabe'
  );
  const [manualRevInput, setManualRevInput] = useState<string>(revisionState.currentRevision);
  const [manualFeedback, setManualFeedback] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const nextRevPreview = getNextRevisionCode(revisionState.currentRevision, revisionState.scheme);

  const handleSchemeSwitch = (scheme: RevisionScheme) => {
    onChangeScheme(scheme);
    if (!revisionState.released) {
      setInitialRevInput(getDefaultInitialRevision(scheme));
    }
  };

  const defaultLowerEntry = findNextLowerRevisionEntry(
    revisionState.history,
    revisionState.currentRevision
  );
  const baselineEntry =
    revisionState.history.find((h) => h.id === revisionState.compareBaselineId) ??
    defaultLowerEntry;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 980 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <GitBranch size={18} color="#d97706" />
              Revisionsverwaltung & Änderungsverfolgung
            </h3>
            <p>
              Erstausgabe freigeben, Revisionen numerisch oder alphabetisch hochzählen – alle
              Änderungen seit dem Vergleichsstand werden in PDF & Excel gelb hinterlegt und
              geänderte Textteile rot markiert.
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Scheme selector (always available) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              padding: '10px 14px',
              background: 'var(--bg-subtle)',
              borderRadius: 10,
              border: '1px solid var(--border)',
            }}
          >
            <div>
              <strong style={{ fontSize: 13 }}>Revisionsschema</strong>
              <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                Steuert die automatische Revisionserhöhung
              </div>
            </div>
            <div className="scope-segmented">
              <button
                type="button"
                className={`scope-seg-btn ${revisionState.scheme === 'numeric' ? 'active' : ''}`}
                onClick={() => handleSchemeSwitch('numeric')}
              >
                Numerisch (00, 01, 02…)
              </button>
              <button
                type="button"
                className={`scope-seg-btn ${revisionState.scheme === 'alphabetic' ? 'active' : ''}`}
                onClick={() => handleSchemeSwitch('alphabetic')}
              >
                Alphabetisch (A, B, C…)
              </button>
            </div>
          </div>

          {!revisionState.released ? (
            /* INITIAL RELEASE CARD */
            <div
              style={{
                padding: 18,
                borderRadius: 10,
                border: '1px solid #fcd34d',
                background: '#fffbeb',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <CheckCircle2 size={20} color="#d97706" />
                <div>
                  <strong style={{ fontSize: 15, color: '#78350f' }}>
                    Erstausgabe freigeben
                  </strong>
                  <div style={{ fontSize: 12.5, color: '#92400e' }}>
                    Sobald Sie die Erstausgabe freigeben, wird der aktuelle Stand als Basis
                    gespeichert. Alle nachfolgenden Änderungen werden automatisch erfasst und in PDF
                    und Excel hervorgehoben.
                  </div>
                </div>
              </div>

              <div className="form-grid">
                <div className="form-field">
                  <label>Start-Revisionsnummer (z. B. 00, 01 oder A)</label>
                  <input
                    type="text"
                    className="text-input mono"
                    value={initialRevInput}
                    onChange={(e) => setInitialRevInput(e.target.value)}
                    placeholder={revisionState.scheme === 'numeric' ? '00' : 'A'}
                  />
                </div>
                <div className="form-field">
                  <label>Kommentar zur Erstausgabe</label>
                  <input
                    type="text"
                    className="text-input"
                    value={releaseNote}
                    onChange={(e) => setReleaseNote(e.target.value)}
                    placeholder="z.B. Erstausgabe für Lieferantenabstimmung"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, color: '#92400e' }}>
                  Dateiname-Suffix nach Freigabe:{' '}
                  <strong className="mono">
                    _{formatRevisionDisplay(initialRevInput || getDefaultInitialRevision(revisionState.scheme))}
                  </strong>
                </span>
                <button
                  type="button"
                  className="btn btn-rev-amber"
                  disabled={!initialRevInput.trim()}
                  onClick={() => {
                    const clean = initialRevInput.trim();
                    onReleaseInitial(clean, releaseNote.trim() || 'Erstausgabe');
                    setManualRevInput(clean);
                    setReleaseNote('');
                  }}
                >
                  <CheckCircle2 size={15} />
                  Erstausgabe freigeben (
                  {formatRevisionDisplay(initialRevInput || getDefaultInitialRevision(revisionState.scheme))})
                </button>
              </div>
            </div>
          ) : (
            /* RELEASED STATE CONTROLS */
            <>
              <div className="summary-kpi-grid">
                <div className="kpi-card rev-amber">
                  <div className="kpi-value">
                    {formatRevisionDisplay(revisionState.currentRevision)}
                  </div>
                  <div className="kpi-label">Aktuelle Revision (Export-Suffix & Deckblatt)</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-value" style={{ fontSize: 18 }}>
                    {baselineEntry ? formatRevisionDisplay(baselineEntry.revision) : '—'}
                  </div>
                  <div className="kpi-label">Vergleichsstand (Basis für Gelb/Rot)</div>
                </div>
                <div className="kpi-card" style={changeSummary.totalChanged > 0 ? { background: '#fef9c3', borderColor: '#eab308' } : undefined}>
                  <div className="kpi-value" style={changeSummary.totalChanged > 0 ? { color: '#b91c1c' } : undefined}>
                    {changeSummary.totalChanged}
                  </div>
                  <div className="kpi-label">
                    Erkannte Änderungen ({changeSummary.addedCount} neu ·{' '}
                    {changeSummary.modifiedCount} geä. · {changeSummary.removedCount} entf.)
                  </div>
                </div>
              </div>

              {/* Action row: Bump revision + Manual override */}
              <div className="form-grid">
                {/* Auto Bump */}
                <div
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    border: '1px solid var(--primary-border)',
                    background: 'var(--primary-soft)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <strong style={{ fontSize: 13, color: 'var(--primary)' }}>
                    Revision automatisch erhöhen
                  </strong>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="Änderungskommentar (optional)..."
                    value={releaseNote}
                    onChange={(e) => setReleaseNote(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      onBumpRevision(releaseNote.trim());
                      setManualRevInput(nextRevPreview);
                      setReleaseNote('');
                    }}
                  >
                    <ArrowUpCircle size={15} />
                    Revision erhöhen auf {formatRevisionDisplay(nextRevPreview)}
                  </button>
                  <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                    Speichert den Stand in der Historie; Änderungen gegenüber der vorherigen
                    Revision bleiben für den Export markiert.
                  </span>
                </div>

                {/* Manual Override */}
                <div
                  style={{
                    padding: 14,
                    borderRadius: 10,
                    border: '1px solid var(--border)',
                    background: 'var(--bg-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <strong style={{ fontSize: 13 }}>Revision händisch überschreiben</strong>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input
                      type="text"
                      className="text-input mono"
                      style={{ flex: 1 }}
                      value={manualRevInput}
                      onChange={(e) => setManualRevInput(e.target.value)}
                      placeholder="z.B. 02, B, 01a..."
                    />
                    <button
                      type="button"
                      className="btn"
                      disabled={!manualRevInput.trim()}
                      onClick={() => {
                        onManualOverrideRevision(manualRevInput.trim());
                        setManualFeedback(
                          `Revision auf ${formatRevisionDisplay(manualRevInput.trim())} gesetzt`
                        );
                        setTimeout(() => setManualFeedback(null), 3000);
                      }}
                    >
                      <Edit3 size={14} />
                      Übernehmen
                    </button>
                  </div>
                  {manualFeedback ? (
                    <span style={{ fontSize: 11.5, color: '#166534', fontWeight: 600 }}>
                      ✓ {manualFeedback}
                    </span>
                  ) : (
                    <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      Überschreibt die aktuelle Revisionsnummer ohne den Vergleichsstand zu
                      verlieren.
                    </span>
                  )}
                </div>
              </div>

              {/* Baseline selector */}
              <div
                style={{
                  padding: '10px 14px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-surface)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <History size={15} color="#64748b" />
                  <strong style={{ fontSize: 12.5 }}>Vergleichsstand (Gelb/Rot-Basis):</strong>
                  <select
                    className="select-input"
                    style={{ fontSize: 12.5, padding: '4px 8px' }}
                    value={baselineEntry?.id || ''}
                    onChange={(e) => onSelectCompareBaseline(e.target.value)}
                  >
                    {revisionState.history.map((h) => (
                      <option key={h.id} value={h.id}>
                        {formatRevisionDisplay(h.revision)} –{' '}
                        {new Date(h.createdAt).toLocaleString('de-DE')}
                        {h.note ? ` (${h.note})` : ''}
                        {defaultLowerEntry && h.id === defaultLowerEntry.id
                          ? ' [Standard: letztniedrigere Rev.]'
                          : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onFreezeCurrentAsBaseline}
                  title="Übernimmt den aktuellen Stand als neue Basis (setzt Gelb/Rot-Markierungen auf 0 zurück)"
                >
                  <BookmarkCheck size={13} color="#0d9488" />
                  Aktuellen Stand als Basis setzen
                </button>
              </div>

              {/* Live Changes Preview */}
              <div>
                <strong style={{ fontSize: 13, display: 'block', marginBottom: 6 }}>
                  Änderungen seit Vergleichsstand ({changeSummary.totalChanged})
                </strong>
                {changeSummary.totalChanged === 0 ? (
                  <div
                    style={{
                      padding: '14px 16px',
                      borderRadius: 8,
                      border: '1px dashed var(--border-strong)',
                      color: 'var(--ink-muted)',
                      fontSize: 12.5,
                    }}
                  >
                    Keine Änderungen gegenüber dem gewählten Vergleichsstand.
                  </div>
                ) : (
                  <div
                    style={{
                      maxHeight: 260,
                      overflowY: 'auto',
                      overflowX: 'auto',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                    }}
                  >
                    <table
                      className="bom-table"
                      style={{ tableLayout: 'fixed', width: '100%', minWidth: 740 }}
                    >
                      <colgroup>
                        <col style={{ width: 88 }} />
                        <col style={{ width: 108 }} />
                        <col style={{ width: 96 }} />
                        <col style={{ width: 215 }} />
                        <col />
                      </colgroup>
                      <thead>
                        <tr>
                          <th style={{ whiteSpace: 'nowrap' }}>Status</th>
                          <th style={{ whiteSpace: 'nowrap' }}>Objekt</th>
                          <th style={{ whiteSpace: 'nowrap' }}>Art.nr.</th>
                          <th>Bezeichnung</th>
                          <th>Geänderte Felder</th>
                        </tr>
                      </thead>
                      <tbody>
                        {changeSummary.items.slice(0, 100).map((it) => (
                          <tr key={`${it.type}_${it.id}`} style={{ background: '#fef9c3' }}>
                            <td style={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                              <span
                                style={{
                                  display: 'inline-block',
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  background:
                                    it.type === 'added'
                                      ? '#dcfce7'
                                      : it.type === 'removed'
                                        ? '#fee2e2'
                                        : '#ffedd5',
                                  color:
                                    it.type === 'added'
                                      ? '#15803d'
                                      : it.type === 'removed'
                                        ? '#991b1b'
                                        : '#b91c1c',
                                }}
                              >
                                {it.type === 'added'
                                  ? 'NEU'
                                  : it.type === 'removed'
                                    ? 'ENTFERNT'
                                    : 'GEÄNDERT'}
                              </span>
                            </td>
                            <td
                              className="mono"
                              style={{
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                verticalAlign: 'top',
                                fontSize: 12,
                              }}
                              title={it.objekt}
                            >
                              {it.objekt}
                            </td>
                            <td
                              className="mono"
                              style={{
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                verticalAlign: 'top',
                                fontSize: 12,
                              }}
                              title={it.bauteilnummer || ''}
                            >
                              {it.bauteilnummer || '—'}
                            </td>
                            <td
                              style={{
                                fontSize: 12,
                                fontWeight: 600,
                                verticalAlign: 'top',
                                whiteSpace: 'normal',
                                overflowWrap: 'anywhere',
                              }}
                            >
                              {it.bezeichnung1 || '—'}
                            </td>
                            <td
                              style={{
                                fontSize: 11.5,
                                verticalAlign: 'top',
                                whiteSpace: 'normal',
                                overflowWrap: 'anywhere',
                              }}
                            >
                              {it.changedFields.length > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                  {it.changedFields.map((cf) => (
                                    <div key={cf.field} style={{ lineHeight: 1.35 }}>
                                      <strong>{cf.field}:</strong>{' '}
                                      <span style={{ textDecoration: 'line-through', color: '#64748b' }}>
                                        {cf.oldVal || '∅'}
                                      </span>{' '}
                                      →{' '}
                                      <span style={{ color: '#dc2626', fontWeight: 700 }}>
                                        {cf.newVal || '∅'}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span style={{ color: '#64748b', fontStyle: 'italic' }}>
                                  {it.type === 'added'
                                    ? 'Neue Position seit Vergleichsstand'
                                    : 'Position seit Vergleichsstand entfernt'}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {changeSummary.items.length > 100 && (
                      <div
                        style={{
                          padding: '6px 10px',
                          fontSize: 11.5,
                          color: 'var(--ink-muted)',
                          background: 'var(--bg-subtle)',
                          borderTop: '1px solid var(--border)',
                        }}
                      >
                        + {changeSummary.items.length - 100} weitere Änderungen (alle werden in PDF &
                        Excel markiert)
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <div>
            {revisionState.released && !confirmReset && (
              <button
                type="button"
                className="btn btn-sm btn-danger-ghost"
                onClick={() => setConfirmReset(true)}
              >
                <RotateCcw size={13} />
                Revisionssystem zurücksetzen
              </button>
            )}
            {revisionState.released && confirmReset && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={14} color="#dc2626" />
                <span style={{ fontSize: 12, color: '#991b1b' }}>Wirklich zurücksetzen?</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ background: '#dc2626', color: '#fff', borderColor: '#dc2626' }}
                  onClick={() => {
                    onResetRevisionSystem();
                    setConfirmReset(false);
                    setInitialRevInput(getDefaultInitialRevision(revisionState.scheme));
                    setReleaseNote('Erstausgabe');
                  }}
                >
                  Ja, zurücksetzen
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setConfirmReset(false)}
                >
                  Abbrechen
                </button>
              </div>
            )}
          </div>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
