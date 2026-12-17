import React, { useMemo, useState } from 'react';
import { FolderInput, Pencil, Plus, Search, X } from 'lucide-react';
import type { AddedBomItemSpec, BomItem } from '../types/bom';

export interface TargetParentOption {
  id: string;
  objekt: string;
  bauteilnummer: string;
  bezeichnung1: string;
  depth: number;
}

interface AddBomPositionModalProps {
  mode?: 'add' | 'edit';
  nextObjekt: string;
  parentItem: BomItem | null;
  editingItem?: BomItem | null;
  availableParents?: TargetParentOption[];
  previewObjektForParent?: (targetParentId: string | null) => string;
  onAdd?: (spec: AddedBomItemSpec, markAsBeistellteil: boolean) => void;
  onSaveEdit?: (
    itemId: string,
    patch: {
      bauteilnummer: string;
      anzahl: number;
      bezeichnung1: string;
      bezeichnung2: string;
      beschreibung: string;
    },
    targetParentId: string | null
  ) => void;
  onClose: () => void;
}

export const AddBomPositionModal: React.FC<AddBomPositionModalProps> = ({
  mode = 'add',
  nextObjekt,
  parentItem,
  editingItem,
  availableParents = [],
  previewObjektForParent,
  onAdd,
  onSaveEdit,
  onClose,
}) => {
  const isEdit = mode === 'edit' && Boolean(editingItem);

  const [bauteilnummer, setBauteilnummer] = useState(
    isEdit && editingItem ? editingItem.bauteilnummer : ''
  );
  const [anzahlStr, setAnzahlStr] = useState(
    isEdit && editingItem ? String(editingItem.anzahl) : '1'
  );
  const [bezeichnung1, setBezeichnung1] = useState(
    isEdit && editingItem ? editingItem.bezeichnung1 : ''
  );
  const [bezeichnung2, setBezeichnung2] = useState(
    isEdit && editingItem ? editingItem.bezeichnung2 : ''
  );
  const [beschreibung, setBeschreibung] = useState(
    isEdit && editingItem ? editingItem.beschreibung : ''
  );
  const [markAsBeistellteil, setMarkAsBeistellteil] = useState(false);

  const initialParentId = isEdit && editingItem ? editingItem.parentId : parentItem?.id ?? null;
  const [targetParentId, setTargetParentId] = useState<string | null>(initialParentId);
  const [parentSearch, setParentSearch] = useState('');

  const filteredParents = useMemo(() => {
    const q = parentSearch.trim().toLowerCase();
    if (!q) return availableParents;
    const tokens = q.split(/\s+/).filter(Boolean);
    return availableParents.filter((p) => {
      const hay = `${p.objekt} ${p.bauteilnummer} ${p.bezeichnung1}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
  }, [availableParents, parentSearch]);

  const effectiveObjektPreview = useMemo(() => {
    if (!isEdit || !editingItem) return nextObjekt;
    if (targetParentId === editingItem.parentId) return editingItem.objekt;
    return previewObjektForParent ? previewObjektForParent(targetParentId) : editingItem.objekt;
  }, [isEdit, editingItem, targetParentId, nextObjekt, previewObjektForParent]);

  const parentChanged = isEdit && editingItem ? targetParentId !== editingItem.parentId : false;

  const parsedQty = Number(anzahlStr.replace(',', '.'));
  const isValidQty = Number.isFinite(parsedQty) && parsedQty >= 0;
  const canSubmit =
    (bezeichnung1.trim().length > 0 || bauteilnummer.trim().length > 0) && isValidQty;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    const qty = Math.round(parsedQty * 10000) / 10000;

    if (isEdit && editingItem && onSaveEdit) {
      onSaveEdit(
        editingItem.id,
        {
          bauteilnummer: bauteilnummer.trim(),
          anzahl: qty,
          bezeichnung1: bezeichnung1.trim(),
          bezeichnung2: bezeichnung2.trim(),
          beschreibung: beschreibung.trim(),
        },
        targetParentId
      );
      onClose();
      return;
    }

    if (onAdd) {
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
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel narrow"
        style={{ maxWidth: 580 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div>
            <h3>
              {isEdit ? (
                <>
                  <Pencil size={17} color="#00918e" />
                  Neu erstellte Position bearbeiten / verschieben
                </>
              ) : (
                <>
                  <Plus size={18} color="#00918e" />
                  Position hinten anhängen
                </>
              )}
            </h3>
            <p>
              {isEdit && editingItem
                ? `Bearbeitung innerhalb der aktuellen Revision für Position ${editingItem.objekt}. Bereits freigegebene Positionen bleiben unverändert.`
                : parentItem
                  ? `Neue Unterposition wird am Ende von Baugruppe ${parentItem.objekt} (${parentItem.bezeichnung1 || parentItem.bauteilnummer}) angehängt.`
                  : 'Neue Hauptposition wird am Ende der Ebene 1 angehängt (bestehende Nummerierung bleibt unverändert).'}
            </p>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Schließen"
          >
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
              <span style={{ color: '#006e6c', fontWeight: 600 }}>
                {isEdit
                  ? parentChanged
                    ? 'Neue Objekt-Nummer nach Verschiebung:'
                    : 'Aktuelle Objekt-Nummer:'
                  : 'Neue Objekt-Nummer (hinten angehängt):'}
              </span>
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
                {parentChanged && editingItem
                  ? `${editingItem.objekt} → ${effectiveObjektPreview}`
                  : effectiveObjektPreview}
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
                  autoFocus={!isEdit}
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
                  autoFocus={isEdit}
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

            {isEdit && (
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <FolderInput size={14} color="#00918e" />
                  <span>In andere Baugruppe / Ebene verschieben (optional)</span>
                </div>

                {availableParents.length > 10 && (
                  <div className="search-box" style={{ maxWidth: 'none' }}>
                    <Search size={14} />
                    <input
                      type="text"
                      className="text-input"
                      style={{ fontSize: 12, paddingTop: 5, paddingBottom: 5 }}
                      placeholder="Ziel-Baugruppe filtern (z.B. 1.1, Antriebstation, 78635)…"
                      value={parentSearch}
                      onChange={(e) => setParentSearch(e.target.value)}
                    />
                  </div>
                )}

                <select
                  className="select-input"
                  value={targetParentId ?? '__ROOT__'}
                  onChange={(e) =>
                    setTargetParentId(e.target.value === '__ROOT__' ? null : e.target.value)
                  }
                >
                  <option value="__ROOT__">Ebene 1 (Hauptebene – keine übergeordnete BG)</option>
                  {filteredParents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {'  '.repeat(Math.max(0, p.depth - 1))}
                      {p.objekt}
                      {p.bauteilnummer ? ` [${p.bauteilnummer}]` : ''}
                      {p.bezeichnung1 ? ` – ${p.bezeichnung1}` : ''}
                    </option>
                  ))}
                </select>
                {parentSearch.trim() && filteredParents.length === 0 && (
                  <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                    Keine passende Baugruppe für „{parentSearch}“ gefunden.
                  </span>
                )}
              </div>
            )}

            {!isEdit && (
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
                  style={{ width: 15, height: 15, accentColor: '#16a34a' }}
                />
                <span>Neue Position direkt als Beistellteil markieren</span>
              </label>
            )}
          </div>

          <div className="modal-footer">
            <button type="button" className="btn" onClick={onClose}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={!canSubmit}>
              {isEdit ? (
                <>
                  <Pencil size={14} />
                  {parentChanged
                    ? `Speichern & nach ${effectiveObjektPreview} verschieben`
                    : 'Änderungen speichern'}
                </>
              ) : (
                <>
                  <Plus size={15} />
                  Position {nextObjekt} anhängen
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
