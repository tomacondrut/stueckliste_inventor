import React, { useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Filter,
  Layers,
  PackageCheck,
  FileDown,
  ShieldCheck,
  Play,
} from 'lucide-react';

interface UploadScreenProps {
  onFileSelected: (file: File) => void;
  onLoadDemo: () => void;
  errorMessage: string | null;
}

export const UploadScreen: React.FC<UploadScreenProps> = ({
  onFileSelected,
  onLoadDemo,
  errorMessage,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onFileSelected(files[0]);
  };

  return (
    <div className="upload-page">
      <div className="upload-card">
        <div className="upload-hero">
          <h2>Inventor Stücklisten aufarbeiten & Beistellteile verwalten</h2>
          <p>
            Laden Sie eine aus Autodesk Inventor exportierte Excel-Stückliste (.xlsx / .xls / .csv).
            Die hierarchische Struktur aus der Spalte <strong>„Objekt“</strong> wird automatisch
            erkannt, strukturiert und für die Lieferanten-Übersicht aufbereitet.
          </p>
        </div>

        <div
          className={`dropzone ${dragging ? 'dragging' : ''}`}
          onClick={() => inputRef.current?.click()}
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
              onClick={() => inputRef.current?.click()}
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
              <Layers size={15} color="#1d4ed8" />
              Hierarchie & Tiefen-Slider
            </h4>
            <p>
              Einzelne Baugruppen gezielt aufklappen oder alle Ebenen stufenlos per Slider von
              Ebene 1 bis zur tiefsten Verschachtelung steuern.
            </p>
          </div>
          <div className="feature-box">
            <h4>
              <Filter size={15} color="#1d4ed8" />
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
              Beistellteile-Verwaltung
            </h4>
            <p>
              Mitgelieferte Teile definieren – farblich in der Gesamtstückliste, aggregiert über
              alle Baugruppen oder separat je Baugruppe.
            </p>
          </div>
          <div className="feature-box">
            <h4>
              <FileDown size={15} color="#1d4ed8" />
              Lieferanten-PDF Export
            </h4>
            <p>
              Professionelle PDF-Gesamtübersicht für den Lieferanten: welche Teile beigestellt
              werden, in welcher Gesamtmenge und wo sie verbaut sind.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
