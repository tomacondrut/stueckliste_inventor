import React, { useState } from 'react';
import { Tags, X, Plus, Trash2, Pencil, Check } from 'lucide-react';
import type { Category } from '../types/bom';
import { BUYER_COLOR_PALETTE } from '../utils/bomParser';

interface CategoryManagerModalProps {
  categories: Category[];
  assignmentCounts: Record<string, number>;
  onAddCategory: (category: Category) => void;
  onUpdateCategory: (category: Category) => void;
  onDeleteCategory: (categoryId: string) => void;
  onClose: () => void;
}

export const CategoryManagerModal: React.FC<CategoryManagerModalProps> = ({
  categories,
  assignmentCounts,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState(
    BUYER_COLOR_PALETTE[(categories.length + 2) % BUYER_COLOR_PALETTE.length]
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editColor, setEditColor] = useState(BUYER_COLOR_PALETTE[0]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    const newCategory: Category = {
      id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      color,
      description: description.trim() || undefined,
    };
    onAddCategory(newCategory);
    setName('');
    setDescription('');
    setColor(BUYER_COLOR_PALETTE[(categories.length + 3) % BUYER_COLOR_PALETTE.length]);
  };

  const startEdit = (c: Category) => {
    setEditingId(c.id);
    setEditName(c.name);
    setEditDesc(c.description ?? '');
    setEditColor(c.color);
  };

  const commitEdit = () => {
    if (!editingId || !editName.trim()) return;
    onUpdateCategory({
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
              <Tags size={18} color="#7c3aed" />
              Kategorien für Beistellteile definieren
            </h3>
            <p>
              Trennen Sie Beistellteile übersichtlich nach Fachbereichen (z. B. Befestigungsmaterial,
              EMSR-Technik, Bandzubehör, Folien, Tragrollen).
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Add new category */}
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
            <strong style={{ fontSize: 13 }}>Neue Kategorie anlegen</strong>
            <div className="form-grid">
              <div className="form-field">
                <label>Kategoriename</label>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z.B. EMSR-Technik, Bandzubehör, Pneumatik..."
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
                  placeholder="z.B. Sensoren, Schalter, Lichtschranken..."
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
              <button
                type="submit"
                className="btn btn-primary"
                style={{ background: '#7c3aed', borderColor: '#7c3aed' }}
                disabled={!name.trim()}
              >
                <Plus size={15} />
                Kategorie hinzufügen
              </button>
            </div>
          </form>

          {/* Existing categories list */}
          <div>
            <strong style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>
              Definierte Kategorien ({categories.length})
            </strong>
            {categories.length === 0 ? (
              <div className="empty-state" style={{ padding: '24px 12px' }}>
                <p>Noch keine Kategorien definiert. Legen Sie oben die erste an.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {categories.map((cat) => {
                  const isEditing = editingId === cat.id;
                  const count = assignmentCounts[cat.id] ?? 0;

                  if (isEditing) {
                    return (
                      <div
                        key={cat.id}
                        style={{
                          padding: 12,
                          border: '1px solid #c4b5fd',
                          borderRadius: 8,
                          background: '#f5f3ff',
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
                              style={{ background: '#7c3aed', borderColor: '#7c3aed' }}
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
                    <div key={cat.id} className="buyer-list-row">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <span
                          className="buyer-color-dot"
                          style={{ background: cat.color, width: 12, height: 12 }}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: 13.5,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                            }}
                          >
                            <span>{cat.name}</span>
                            <span className="badge-count subtle">{count} Artikel</span>
                          </div>
                          {cat.description && (
                            <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                              {cat.description}
                            </div>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => startEdit(cat)}
                          title="Bearbeiten"
                        >
                          <Pencil size={12} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-danger-ghost"
                          onClick={() => onDeleteCategory(cat.id)}
                          title="Kategorie löschen"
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
            Kategorien werden in den Beistellteile-Ansichten und im Lieferabstimmungs-PDF zur
            übersichtlichen Gruppierung verwendet.
          </span>
          <button
            type="button"
            className="btn btn-primary"
            style={{ background: '#7c3aed', borderColor: '#7c3aed' }}
            onClick={onClose}
          >
            Fertig
          </button>
        </div>
      </div>
    </div>
  );
};
