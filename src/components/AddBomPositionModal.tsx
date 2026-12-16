import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { AddedBomItemSpec, BomItem } from '../types/bom';

interface AddBomPositionModalProps {
  nextObjekt: string;
  parentItem: BomItem | null;
  onAdd: (spec: AddedBomItemSpec, markAsBeistellteil: boolean) => void;
  onClose: () => void;
}

export const AddBomPositionModal: React.FC<AddBomPositionModalProps> = ({
  nextObjekt,
  parentItem,
  onAdd,
  onClose,
}) => {
  const [bauteilnummer, setBauteilnummer] = useState('');
  const [anzahlStr, setAnzahlStr] = useState('1');
  const [bezeichnung1, setBezeichnung1] = useState('');
  const [bezeichnung2, setBezeichnung2] = useState('');
  const [beschreibung, setBeschreibung] = useState('');
  const [markAsBeistellteil, setMarkAsBeistellteil] = useState(false);

  const parsedQty = Number(anzahlStr.replace(',', '.'));
  const isValidQty = Number.isFinite(parsedQty) && parsedQty >= 0;
  const canSubmit = (bezeichnung1.trim().length > 0 || bauteilnummer.trim().length > 0) && isValidQty;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const qty = Math.round(parsedQty * 10000) / 10000;
    onAdd(
      {
        id: nextObjekt,
        objekt: nextObjekt,
        parentId: parentItem ? parentItem.id : null,
        bauteilnummer: bauteilnummer.trim(),
        anzahl: qty,
        originalAnzahl: qty,
        bezeichnung1: bezeichnung1.trim(),
        bezeichnung2: bezeichnung2.trim(),
        beschreibung: beschreibung.trim(),
      },
      markAsBeistellteil
    );
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel narrow" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <Plus size={18} color="#00918e" />
              Position hinten anhängen
            </h3>
            <p>
              {parentItem
                ? `Neue Unterposition wird am Ende von Baugruppe ${parentItem.objekt} (${parentItem.bezeichnung1 || parentItem.bauteilnummer}) angehängt.`
                : 'Neue Hauptposition wird am Ende der Ebene 1 angehängt (bestehende Nummerierung bleibt unverändert).'}
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '8px 12px',
                borderRadius: 8,
                background: '#e6f5f4',
                border: '1px solid #99dedc',
                fontSize: 12.5,
              }}
            >
              <span style={{ color: '#006e6c', fontWeight: 600 }}>Neue Objekt-Nummer (hinten angehängt):</span>
              <span
                style={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                  fontWeight: 700,
                  fontSize: 14,
                  color: '#006e6c',
                  background: '#ffffff',
                  padding: '2px 10px',
                  borderRadius: 6,
                  border: '1px solid #99dedc',
                }}
              >
                {nextObjekt}
              </span>
            </div>

            <div className="form-grid">
              <div className="form-field">
                <label>Art.nr. (Bauteilnummer)</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z.B. 79250"
                  value={bauteilnummer}
                  onChange={(e) => setBauteilnummer(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="form-field">
                <label>Anzahl (je Baugruppe)</label>
                <input
                  type="number"
                  className="text-input"
                  min={0}
                  step="any"
                  value={anzahlStr}
                  onChange={(e) => setAnzahlStr(e.target.value)}
                  required
                />
              </div>
              <div className="form-field full">
                <label>Bezeichnung 1 *</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z.B. Induktiver Näherungsschalter"
                  value={bezeichnung1}
                  onChange={(e) => setBezeichnung1(e.target.value)}
                />
              </div>
              <div className="form-field full">
                <label>Bezeichnung 2 / Maße</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z.B. M18x1, 24V DC"
                  value={bezeichnung2}
                  onChange={(e) => setBezeichnung2(e.target.value)}
                />
              </div>
              <div className="form-field full">
                <label>Beschreibung</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="Optionaler Zusatztext / Werkstoff / Norm"
                  value={beschreibung}
                  onChange={(e) => setBeschreibung(e.target.value)}
                />
              </div>
            </div>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12.5,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={markAsBeistellteil}
                onChange={(e) => setMarkAsBeistellteil(e.target.checked)}
                style={{ width: 15, height: 15, accentColor: '#d97706' }}
              />
              <span>Neue Position direkt als Beistellteil markieren</span>
            </label>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={!canSubmit}>
              <Plus size={15} />
              Position {nextObjekt} anhängen
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
