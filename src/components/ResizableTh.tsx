import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

interface ResizableThProps {
  colId: string;
  width: number;
  onStartResize: (colId: string, e: React.MouseEvent) => void;
  onResetColumn: (colId: string) => void;
  sortActive?: boolean;
  sortDirection?: 'asc' | 'desc';
  onSort?: () => void;
  className?: string;
  style?: React.CSSProperties;
  title?: string;
  children?: React.ReactNode;
}

export const ResizableTh: React.FC<ResizableThProps> = ({
  colId,
  width,
  onStartResize,
  onResetColumn,
  sortActive = false,
  sortDirection = 'asc',
  onSort,
  className,
  style,
  title,
  children,
}) => {
  const isRightAligned =
    className?.includes('num-col') || style?.textAlign === 'right';

  return (
    <th
      className={`resizable-th ${onSort ? 'sortable-th' : ''} ${sortActive ? 'sort-active' : ''} ${className ?? ''}`}
      style={{ width, minWidth: width, ...style }}
      title={
        onSort
          ? `${title ? title + ' – ' : ''}Klicken zum Sortieren (auf-/absteigend)`
          : title
      }
      onClick={onSort}
    >
      <div
        className="th-content"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          justifyContent: isRightAligned ? 'flex-end' : 'flex-start',
          width: '100%',
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{children}</span>
        {onSort && (
          <span className="sort-icon" aria-hidden="true">
            {sortActive ? (
              sortDirection === 'asc' ? (
                <ArrowUp size={13} />
              ) : (
                <ArrowDown size={13} />
              )
            ) : (
              <ArrowUpDown size={12} />
            )}
          </span>
        )}
      </div>
      <div
        className="col-resize-handle"
        onMouseDown={(e) => onStartResize(colId, e)}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onResetColumn(colId);
        }}
        title="Ziehen um Spaltenbreite anzupassen (Doppelklick zum Zurücksetzen)"
      />
    </th>
  );
};
