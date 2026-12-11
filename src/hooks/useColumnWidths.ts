import { useCallback, useEffect, useRef, useState } from 'react';

const COL_STORAGE_PREFIX = 'inventor_bom_colwidths_v1::';

export interface ColumnDef {
  id: string;
  defaultWidth: number;
  minWidth?: number;
}

export function useColumnWidths(tableKey: string, columns: ColumnDef[]) {
  const defaultMapRef = useRef<Record<string, number>>({});
  const minMapRef = useRef<Record<string, number>>({});

  for (const col of columns) {
    defaultMapRef.current[col.id] = col.defaultWidth;
    minMapRef.current[col.id] = col.minWidth ?? 52;
  }

  const [widths, setWidths] = useState<Record<string, number>>(() => {
    const base: Record<string, number> = {};
    for (const col of columns) base[col.id] = col.defaultWidth;
    try {
      const raw = localStorage.getItem(COL_STORAGE_PREFIX + tableKey);
      if (raw) {
        const saved = JSON.parse(raw) as Record<string, number>;
        for (const col of columns) {
          if (typeof saved[col.id] === 'number' && saved[col.id] >= (col.minWidth ?? 52)) {
            base[col.id] = saved[col.id];
          }
        }
      }
    } catch {
      // Ignore storage errors
    }
    return base;
  });

  // Ensure dynamically added extra columns receive default widths
  useEffect(() => {
    setWidths((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const col of columns) {
        if (next[col.id] === undefined) {
          next[col.id] = col.defaultWidth;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [columns]);

  // Persist widths
  useEffect(() => {
    try {
      localStorage.setItem(COL_STORAGE_PREFIX + tableKey, JSON.stringify(widths));
    } catch {
      // Ignore storage errors
    }
  }, [tableKey, widths]);

  const startResize = useCallback(
    (colId: string, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startWidth = widths[colId] ?? defaultMapRef.current[colId] ?? 140;
      const minW = minMapRef.current[colId] ?? 52;

      document.body.classList.add('is-col-resizing');

      const handleMove = (ev: MouseEvent) => {
        const delta = ev.clientX - startX;
        const nextW = Math.max(minW, Math.round(startWidth + delta));
        setWidths((prev) => (prev[colId] === nextW ? prev : { ...prev, [colId]: nextW }));
      };

      const handleUp = () => {
        document.body.classList.remove('is-col-resizing');
        window.removeEventListener('mousemove', handleMove);
        window.removeEventListener('mouseup', handleUp);
      };

      window.addEventListener('mousemove', handleMove);
      window.addEventListener('mouseup', handleUp);
    },
    [widths]
  );

  const resetColumn = useCallback((colId: string) => {
    const def = defaultMapRef.current[colId];
    if (def !== undefined) {
      setWidths((prev) => ({ ...prev, [colId]: def }));
    }
  }, []);

  const resetAllColumns = useCallback(() => {
    const next: Record<string, number> = {};
    for (const col of columns) next[col.id] = col.defaultWidth;
    setWidths(next);
  }, [columns]);

  const getWidth = useCallback(
    (colId: string) => widths[colId] ?? defaultMapRef.current[colId] ?? 140,
    [widths]
  );

  const totalWidth = columns.reduce((sum, col) => sum + getWidth(col.id), 0);

  return {
    getWidth,
    startResize,
    resetColumn,
    resetAllColumns,
    totalWidth,
  };
}
