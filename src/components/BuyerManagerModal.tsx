import React, { useState } from 'react';
import { Users, X, Plus, Trash2, Pencil, Check } from 'lucide-react';
import type { Buyer } from '../types/bom';
import { BUYER_COLOR_PALETTE } from '../utils/bomParser';

interface BuyerManagerModalProps {
  buyers: Buyer[];
  assignmentCounts: Record<string, number>;
  onAddBuyer: (buyer: Buyer) => void;
  onUpdateBuyer: (buyer: Buyer) => void;
  onDeleteBuyer: (buyerId: string) => void;
  onClose: () => void;
}

export const BuyerManagerModal: React.FC<BuyerManagerModalProps> = ({
  buyers,
  assignmentCounts,
  onAddBuyer,
  onUpdateBuyer,
  onDeleteBuyer,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(
    BUYER_COLOR_PALETTE[buyers.length % BUYER_COLOR_PALETTE.length]
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editColor, setEditColor] = useState(BUYER_COLOR_PALETTE[0]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const newBuyer: Buyer = {
      id: `buyer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      color,
      description: description.trim() || undefined,
    };
    onAddBuyer(newBuyer);
    setName('');
    setDescription('');
    setColor(BUYER_COLOR_PALETTE[(buyers.length + 1) % BUYER_COLOR_PALETTE.length]);
  };

  const startEdit = (b: Buyer) => {
    setEditingId(b.id);
    setEditName(b.name);
    setEditDesc(b.description ?? '');
    setEditColor(b.color);
  };

  const commitEdit = () => {
    if (!editingId || !editName.trim()) return;
    onUpdateBuyer({
      id: editingId,
      name: editName.trim(),
      color: editColor,
      description: editDesc.trim() || undefined,
    });
    setEditingId(null);
  };

  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 120 }}>
      <div className="modal-panel narrow" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>
              <Users size={18} color="#00918e" />
              Einkäufer / Beschaffer definieren
            </h3>
            <p>
              Definieren Sie Zuständigkeiten (z. B. Eigenfertigung, Zukauf durch uns,
              Zwischenlieferant), um Beistellteile klar für die Abstimmung zuzuweisen.
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Add new buyer */}
          <form
            onSubmit={handleCreate}
            style={{
              background: 'var(--bg-subtle)',
              border: '1px solid var(--border)',
              borderRadius: 10,
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: 13 }}>Neuen Einkäufer / Beschaffer anlegen</strong>
            <div className="form-grid">
              <div className="form-field">
                <label>Name / Zuständigkeit</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z.B. STAG Einkauf, Lieferant Vormontage..."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="form-field">
                <label>Beschreibung (optional)</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z.B. Schrauben & Normteile komplett"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-secondary)' }}>
                  Farbe:
                </span>
                {BUYER_COLOR_PALETTE.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`color-swatch ${color === c ? 'selected' : ''}`}
                    style={{ background: c }}
                    onClick={() => setColor(c)}
                    title={c}
                  />
                ))}
              </div>
              <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
                <Plus size={15} />
                Einkäufer hinzufügen
              </button>
            </div>
          </form>

          {/* Existing buyers list */}
          <div>
            <strong style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>
              Definierte Einkäufer ({buyers.length})
            </strong>
            {buyers.length === 0 ? (
              <div className="empty-state" style={{ padding: '24px 12px' }}>
                <p>Noch keine Einkäufer definiert. Legen Sie oben den ersten an.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {buyers.map((b) => {
                  const isEditing = editingId === b.id;
                  const count = assignmentCounts[b.id] ?? 0;

                  if (isEditing) {
                    return (
                      <div
                        key={b.id}
                        style={{
                          padding: 12,
                          border: '1px solid var(--primary-border)',
                          borderRadius: 8,
                          background: 'var(--primary-soft)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div className="form-grid">
                          <input
                            type="text"
                            className="text-input"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                          />
                          <input
                            type="text"
                            className="text-input"
                            placeholder="Beschreibung (optional)"
                            value={editDesc}
                            onChange={(e) => setEditDesc(e.target.value)}
                          />
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div style={{ display: 'flex', gap: 5 }}>
                            {BUYER_COLOR_PALETTE.map((c) => (
                              <button
                                key={c}
                                type="button"
                                className={`color-swatch ${editColor === c ? 'selected' : ''}`}
                                style={{ background: c }}
                                onClick={() => setEditColor(c)}
                              />
                            ))}
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setEditingId(null)}
                            >
                              Abbrechen
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={!editName.trim()}
                              onClick={commitEdit}
                            >
                              <Check size={13} /> Speichern
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={b.id} className="buyer-list-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <span
                          className="buyer-color-dot"
                          style={{ background: b.color, width: 12, height: 12 }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span>{b.name}</span>
                            <span className="badge-count subtle">{count} Artikel</span>
                          </div>
                          {b.description && (
                            <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                              {b.description}
                            </div>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => startEdit(b)}
                          title="Bearbeiten"
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-ghost"
                          onClick={() => onDeleteBuyer(b.id)}
                          title="Einkäufer löschen"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            Einkäufer können direkt in der Stückliste, im Beistellteile-Popup oder in den Übersichten zugewiesen werden.
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
