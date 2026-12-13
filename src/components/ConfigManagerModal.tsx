import React, { useState } from 'react';
import {
  Save,
  X,
  FolderOpen,
  FileSpreadsheet,
  RefreshCw,
  Globe,
  FileText,
  Download,
  Unlink,
  CheckCircle2,
  AlertCircle,
  Upload,
} from 'lucide-react';
import type { ConfigScope } from '../types/bom';
import { supportsDirectoryPicker, supportsFileSystemAccess } from '../utils/fileSystem';

export type SyncStatusKind = 'idle' | 'saving' | 'saved' | 'error';

export interface LinkedTargetInfo {
  label: string;
  folderName?: string;
}

interface ConfigManagerModalProps {
  currentFileName: string;
  hasSourceExcelBuffer: boolean;
  configScope: ConfigScope;
  hasGlobalProfileInBrowser: boolean;
  autoSyncEnabled: boolean;
  linkedJsonTarget: LinkedTargetInfo | null;
  linkedExcelTarget: LinkedTargetInfo | null;
  syncStatus: SyncStatusKind;
  lastSyncedTime: string | null;
  syncError: string | null;
  suggestedJsonFileName: string;
  onChangeScope: (scope: ConfigScope) => void;
  onToggleAutoSync: (enabled: boolean) => void;
  onPickJsonDirectoryAndSave: (fileName: string) => Promise<void>;
  onPickJsonFileAndSave: (fileName: string) => Promise<void>;
  onSaveJsonNow: () => Promise<void>;
  onDownloadJsonFallback: (fileName: string) => void;
  onUnlinkJson: () => void;
  onPickExcelAndEmbedSave: () => Promise<void>;
  onSaveExcelNow: () => Promise<void>;
  onDownloadEmbeddedExcelFallback: () => Promise<void>;
  onUnlinkExcel: () => void;
  onLoadJsonConfigFile: () => Promise<void>;
  onApplyGlobalProfile: () => void;
  onClose: () => void;
}

export const ConfigManagerModal: React.FC<ConfigManagerModalProps> = ({
  currentFileName,
  hasSourceExcelBuffer,
  configScope,
  hasGlobalProfileInBrowser,
  autoSyncEnabled,
  linkedJsonTarget,
  linkedExcelTarget,
  syncStatus,
  lastSyncedTime,
  syncError,
  suggestedJsonFileName,
  onChangeScope,
  onToggleAutoSync,
  onPickJsonDirectoryAndSave,
  onPickJsonFileAndSave,
  onSaveJsonNow,
  onDownloadJsonFallback,
  onUnlinkJson,
  onPickExcelAndEmbedSave,
  onSaveExcelNow,
  onDownloadEmbeddedExcelFallback,
  onUnlinkExcel,
  onLoadJsonConfigFile,
  onApplyGlobalProfile,
  onClose,
}) => {
  const [jsonFileName, setJsonFileName] = useState(suggestedJsonFileName);
  const [busy, setBusy] = useState(false);

  const fsSupported = supportsFileSystemAccess();
  const dirSupported = supportsDirectoryPicker();
  const hasAnyLinkedTarget = linkedJsonTarget !== null || linkedExcelTarget !== null;

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel narrow" style={{ maxWidth: 740 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <Save size={18} color="#1d4ed8" />
              Konfiguration speichern, einbetten & synchronisieren
            </h3>
            <p>
              Speichern Sie Filter, Beistellteile, Einkäufer, Kategorien und Befestigungsmaterial
              als separate Datei im Wunschordner oder direkt in Ihrer Quellexcel-Datei.
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* 1. Gültigkeitsbereich */}
          <div>
            <strong style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>
              1. Gültigkeitsbereich der Konfiguration
            </strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label
                className={`section-check-card ${configScope === 'current_file' ? 'checked' : ''}`}
              >
                <input
                  type="radio"
                  name="config-scope"
                  checked={configScope === 'current_file'}
                  onChange={() => onChangeScope('current_file')}
                />
                <div>
                  <div className="section-check-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <FileText size={14} color="#1d4ed8" />
                    Nur für aktuelle Excel-Datei
                  </div>
                  <div className="section-check-desc">
                    Gilt exklusiv für <strong>{currentFileName}</strong> (inkl. einzelner
                    Positions-Ausnahmen nach Objekt-Nr.).
                  </div>
                </div>
              </label>

              <label className={`section-check-card ${configScope === 'global' ? 'checked' : ''}`}>
                <input
                  type="radio"
                  name="config-scope"
                  checked={configScope === 'global'}
                  onChange={() => onChangeScope('global')}
                />
                <div>
                  <div className="section-check-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Globe size={14} color="#0d9488" />
                    Global (über mehrere Excel-Tabellen)
                  </div>
                  <div className="section-check-desc">
                    Gilt projektübergreifend für neue Excel-Dateien (Einkäufer, Kategorien,
                    Artikelnummer-Beistellteile, Artikel-Filter & Schraubenfilter).
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* 2. Option A: Separate JSON-Datei im Wunschordner */}
          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: 14,
              background: 'var(--bg-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <FolderOpen size={15} color="#1d4ed8" />
                2A. Als separate Konfigurationsdatei (.json) im Wunschordner speichern
              </strong>
              {linkedJsonTarget && (
                <span className="stat-pill" style={{ background: '#dcfce7', borderColor: '#86efac', color: '#166534' }}>
                  ● Verknüpft
                </span>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                Dateiname:
              </label>
              <input
                type="text"
                className="text-input"
                style={{ flex: 1, minWidth: 220, padding: '5px 9px', fontSize: 12.5 }}
                value={jsonFileName}
                onChange={(e) => setJsonFileName(e.target.value)}
              />
            </div>

            {linkedJsonTarget && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '7px 10px',
                  background: '#fff',
                  border: '1px solid #bbf7d0',
                  borderRadius: 6,
                  fontSize: 12,
                }}
              >
                <span>
                  Ziel:{' '}
                  <strong className="mono">
                    {linkedJsonTarget.folderName ? `${linkedJsonTarget.folderName}/` : ''}
                    {linkedJsonTarget.label}
                  </strong>
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busy}
                    onClick={() => runAction(onSaveJsonNow)}
                  >
                    <Save size={12} /> Jetzt aktualisieren
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-ghost"
                    onClick={onUnlinkJson}
                    title="Dateiverknüpfung lösen"
                  >
                    <Unlink size={12} />
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {dirSupported && (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy}
                  onClick={() => runAction(() => onPickJsonDirectoryAndSave(jsonFileName))}
                >
                  <FolderOpen size={13} />
                  Ordner wählen & speichern
                </button>
              )}
              {fsSupported && (
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => runAction(() => onPickJsonFileAndSave(jsonFileName))}
                >
                  <Save size={13} />
                  Datei / Speicherort wählen…
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => onDownloadJsonFallback(jsonFileName)}
              >
                <Download size={13} />
                Als JSON herunterladen
              </button>
            </div>

            {!fsSupported && (
              <div style={{ fontSize: 11.5, color: 'var(--amber-ink)' }}>
                Hinweis: Ihr aktueller Browser unterstützt keine direkte Ordner-Verknüpfung (File
                System Access API). Nutzen Sie <strong>Chrome</strong> oder <strong>Edge</strong>,
                um einen Zielordner direkt zu verknüpfen und Auto-Sync zu verwenden.
              </div>
            )}
          </div>

          {/* 2B. Option B: Direkt in Quellexcel einbetten */}
          <div
            style={{
              border: '1px solid #bbf7d0',
              borderRadius: 10,
              padding: 14,
              background: '#f0fdf4',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6, color: '#14532d' }}>
                <FileSpreadsheet size={15} color="#15803d" />
                2B. Alternative: Direkt in Quellexcel-Datei (.xlsx) einbetten
              </strong>
              {linkedExcelTarget && (
                <span className="stat-pill" style={{ background: '#dcfce7', borderColor: '#86efac', color: '#166534' }}>
                  ● Excel verknüpft
                </span>
              )}
            </div>

            <p style={{ margin: 0, fontSize: 12, color: '#166534' }}>
              Ergänzt eine formatierte Startseite (<code className="mono">Stücklisten-Manager</code>)
              mit Direktlink zur Bearbeitungsseite als erstes Tabellenblatt und speichert alle
              Einstellungen unsichtbar im ausgeblendeten Blatt{' '}
              <code className="mono">_STKL_CONFIG</code>. Das eigentliche Stücklisten-Tabellenblatt
              bleibt dabei vollständig unverändert.
            </p>

            {linkedExcelTarget && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '7px 10px',
                  background: '#fff',
                  border: '1px solid #86efac',
                  borderRadius: 6,
                  fontSize: 12,
                }}
              >
                <span>
                  Verknüpfte Excel-Datei: <strong className="mono">{linkedExcelTarget.label}</strong>
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-excel"
                    disabled={busy || !hasSourceExcelBuffer}
                    onClick={() => runAction(onSaveExcelNow)}
                  >
                    <Save size={12} /> Jetzt in Excel schreiben
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger-ghost"
                    onClick={onUnlinkExcel}
                    title="Excel-Verknüpfung lösen"
                  >
                    <Unlink size={12} />
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {fsSupported && (
                <button
                  type="button"
                  className="btn btn-sm btn-excel"
                  disabled={busy || !hasSourceExcelBuffer}
                  onClick={() => runAction(onPickExcelAndEmbedSave)}
                >
                  <FileSpreadsheet size={13} />
                  In Quellexcel (.xlsx) speichern (Datei/Ordner wählen)…
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy || !hasSourceExcelBuffer}
                onClick={() => runAction(onDownloadEmbeddedExcelFallback)}
              >
                <Download size={13} />
                Quellexcel inkl. Konfiguration herunterladen
              </button>
            </div>
          </div>

          {/* 3. Automatische Synchronisation */}
          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: 14,
              background: '#fff',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <strong style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <RefreshCw size={15} color="#1d4ed8" />
                  3. Automatisch bei jeder Änderung aktualisieren (Auto-Sync)
                </strong>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                  Schreibt Änderungen an Beistellteilen, Einkäufern, Kategorien und Filtern
                  automatisch in die oben verknüpfte(n) Datei(en) (JSON und/oder Quellexcel).
                </div>
              </div>
              <label
                className="toggle-switch"
                title={
                  hasAnyLinkedTarget
                    ? 'Auto-Sync umschalten'
                    : 'Bitte zuerst oben eine JSON- oder Excel-Datei verknüpfen'
                }
              >
                <input
                  type="checkbox"
                  checked={autoSyncEnabled}
                  disabled={!hasAnyLinkedTarget}
                  onChange={(e) => onToggleAutoSync(e.target.checked)}
                />
                <span className="toggle-slider" />
              </label>
            </div>

            {!hasAnyLinkedTarget && (
              <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                Wählen Sie zuerst unter <strong>2A</strong> oder <strong>2B</strong> einen
                Speicherort, um Auto-Sync zu aktivieren.
              </div>
            )}

            {hasAnyLinkedTarget && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  color:
                    syncStatus === 'error'
                      ? '#dc2626'
                      : syncStatus === 'saved'
                        ? '#166534'
                        : 'var(--ink-secondary)',
                }}
              >
                {syncStatus === 'error' ? (
                  <>
                    <AlertCircle size={14} />
                    <span>{syncError || 'Fehler beim automatischen Speichern.'}</span>
                  </>
                ) : syncStatus === 'saving' ? (
                  <>
                    <RefreshCw size={14} />
                    <span>Aktualisiere verknüpfte Datei(en)…</span>
                  </>
                ) : lastSyncedTime ? (
                  <>
                    <CheckCircle2 size={14} color="#16a34a" />
                    <span>
                      Zuletzt gespeichert um <strong>{lastSyncedTime}</strong>
                      {autoSyncEnabled ? ' (Auto-Sync aktiv)' : ' (Auto-Sync pausiert)'}
                    </span>
                  </>
                ) : (
                  <span>Bereit zur Synchronisation.</span>
                )}
              </div>
            )}
          </div>

          {/* 4. Bestehende Konfiguration laden */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              padding: '10px 12px',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              borderRadius: 8,
            }}
          >
            <strong style={{ fontSize: 12.5 }}>Bestehende Konfiguration laden:</strong>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => runAction(onLoadJsonConfigFile)}
              >
                <Upload size={13} />
                JSON-Datei öffnen & verknüpfen
              </button>
              {hasGlobalProfileInBrowser && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={onApplyGlobalProfile}
                  title="Gespeichertes globales Profil aus dem Browser auf diese Stückliste anwenden"
                >
                  <Globe size={13} color="#0d9488" />
                  Globales Profil anwenden
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            Änderungen werden zusätzlich immer lokal im Browser zwischengespeichert.
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
