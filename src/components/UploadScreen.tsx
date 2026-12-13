import React, { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Filter,
  Layers,
  PackageCheck,
  FileDown,
  ShieldCheck,
  Play,
  Link2,
  FolderOpen,
  X,
} from 'lucide-react';
import { StagLogo3D } from './StagLogo3D';
import inventorLogoUrl from '../assets/inventor_logo.png';

export interface PendingContainerLaunch {
  containerId: string | null;
  fileName: string;
  hasSavedHandle: boolean;
  checking: boolean;
  opening: boolean;
  error: string | null;
}

interface UploadScreenProps {
  onFileSelected: (file: File) => void;
  onOpenFileInteractive?: () => void;
  onLoadDemo: () => void;
  errorMessage: string | null;
  pendingContainerLaunch?: PendingContainerLaunch | null;
  onOpenPendingContainer?: () => void;
  onDismissPendingContainer?: () => void;
}

export const UploadScreen: React.FC<UploadScreenProps> = ({
  onFileSelected,
  onOpenFileInteractive,
  onLoadDemo,
  errorMessage,
  pendingContainerLaunch,
  onOpenPendingContainer,
  onDismissPendingContainer,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onFileSelected(files[0]);
  };

  const triggerOpenFile = () => {
    if (onOpenFileInteractive) {
      onOpenFileInteractive();
    } else {
      inputRef.current?.click();
    }
  };

  return (
    <div className="upload-page">
      <div className="upload-card">
        <div className="upload-hero">
          <div className="hero-brand-lockup">
            <StagLogo3D height={50} />
            <div className="hero-brand-divider" />
            <img
              src={inventorLogoUrl}
              alt="Autodesk Inventor"
              className="inventor-hero-logo"
              title="Autodesk Inventor"
            />
          </div>
          <h2>Inventor Stücklisten aufarbeiten & Beistellteile verwalten</h2>
          <p>
            Laden Sie eine aus Autodesk Inventor exportierte Excel-Stückliste (.xlsx / .xls / .csv).
            Die hierarchische Struktur aus der Spalte <strong>„Objekt“</strong> wird automatisch
            erkannt, strukturiert und für die Lieferanten-Übersicht aufbereitet.
          </p>
        </div>

        {pendingContainerLaunch && (
          <div
            style={{
              background: '#e6f5f4',
              border: '2px solid #00918e',
              borderRadius: 12,
              padding: '16px 18px',
              marginBottom: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#006e6c', fontWeight: 700, fontSize: 14 }}>
                <Link2 size={17} />
                {pendingContainerLaunch.checking
                  ? 'Verknüpfte Excel-Datei wird gesucht…'
                  : pendingContainerLaunch.hasSavedHandle
                    ? 'Verknüpfte Excel-Datei bereit zum Öffnen'
                    : 'Aus Excel-Link gestartet – Datei einmalig verknüpfen'}
              </div>
              {onDismissPendingContainer && (
                <button
                  type="button"
                  className="btn-icon"
                  title="Hinweis schließen"
                  onClick={onDismissPendingContainer}
                  style={{ color: '#006e6c' }}
                >
                  <X size={15} />
                </button>
              )}
            </div>

            <div style={{ fontSize: 13, color: '#181716' }}>
              Datei: <strong className="mono">{pendingContainerLaunch.fileName || 'Excel-Stückliste (.xlsx)'}</strong>
            </div>

            <div style={{ fontSize: 12, color: '#475569', lineHeight: 1.45 }}>
              {pendingContainerLaunch.checking
                ? 'Prüfe gespeicherte Browser-Verknüpfung…'
                : pendingContainerLaunch.hasSavedHandle
                  ? 'Die Datei ist auf diesem Gerät bereits verknüpft. Ein Klick genügt, um sie direkt zu laden – inkl. eingebetteter Konfiguration und Auto-Sync.'
                  : 'Aus Browser-Sicherheitsgründen darf eine Webseite lokale Dateien nicht ohne Ihre Freigabe lesen. Wählen Sie diese Datei einmalig aus – danach öffnet sie beim Klick aus Excel direkt per 1 Klick.'}
            </div>

            {pendingContainerLaunch.error && (
              <div className="error-banner" style={{ margin: 0 }}>
                {pendingContainerLaunch.error}
              </div>
            )}

            {!pendingContainerLaunch.checking && onOpenPendingContainer && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={pendingContainerLaunch.opening}
                  onClick={onOpenPendingContainer}
                >
                  {pendingContainerLaunch.hasSavedHandle ? (
                    <FileSpreadsheet size={15} />
                  ) : (
                    <FolderOpen size={15} />
                  )}
                  {pendingContainerLaunch.opening
                    ? 'Wird geöffnet…'
                    : pendingContainerLaunch.hasSavedHandle
                      ? `„${pendingContainerLaunch.fileName}“ jetzt direkt öffnen`
                      : `„${pendingContainerLaunch.fileName}“ auswählen & verknüpfen`}
                </button>
              </div>
            )}
          </div>
        )}

        <div
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onClick={triggerOpenFile}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={(e) => handleFiles(e.target.files)}
          />
          <div className="dropzone-icon">
            <FileSpreadsheet size={28} />
          </div>
          <h3>Stückliste hier ablegen oder Datei auswählen</h3>
          <p>Unterstützt Inventor-Exporte im Format .xlsx, .xls und .csv</p>
          <div className="upload-actions-row" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={triggerOpenFile}
            >
              <FileSpreadsheet size={16} />
              Excel-Datei öffnen
            </button>
            <button type="button" className="btn" onClick={onLoadDemo}>
              <Play size={15} />
              Demo-Stückliste laden
            </button>
          </div>
        </div>

        {errorMessage && <div className="error-banner">{errorMessage}</div>}

        <div className="privacy-note">
          <ShieldCheck size={16} />
          <span>
            <strong>100 % lokal im Browser:</strong> Ihre Stücklistendaten werden ausschließlich
            auf Ihrem Gerät verarbeitet und niemals auf einen Server hochgeladen.
          </span>
        </div>

        <div className="feature-grid">
          <div className="feature-box">
            <h4>
              <Layers size={15} color="#00918e" />
              Hierarchie & Tiefen-Slider
            </h4>
            <p>
              Einzelne Baugruppen gezielt aufklappen oder alle Ebenen stufenlos per Slider von
              Ebene 1 bis zur tiefsten Verschachtelung steuern.
            </p>
          </div>
          <div className="feature-box">
            <h4>
              <Filter size={15} color="#00918e" />
              Gespeicherte Suchfilter
            </h4>
            <p>
              Nach Begriffen suchen, Treffer per Häkchen steuern, als benannte Filter speichern und
              flexibel ein- oder ausschalten.
            </p>
          </div>
          <div className="feature-box">
            <h4>
              <PackageCheck size={15} color="#d97706" />
              Beistellteile & Einkäufer
            </h4>
            <p>
              Mitgelieferte Teile nach Einkäufer & Kategorie verwalten – farblich in der
              Stückliste, aggregiert, pro Baugruppe oder als Lieferabstimmung.
            </p>
          </div>
          <div className="feature-box">
            <h4>
              <FileDown size={15} color="#00918e" />
              PDF & Excel Export
            </h4>
            <p>
              Übersichtliche PDF- und bearbeitbare Excel-Exporte (.xlsx) mit STAG-Header für
              Bandhersteller, Zwischenlieferanten und interne Abstimmung.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
