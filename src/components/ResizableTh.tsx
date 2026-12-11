import React from 'react';

interface ResizableThProps {
  colId: string;
  width: number;
  onStartResize: (colId: string, e: React.MouseEvent) => void;
  onResetColumn: (colId: string) => void;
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
  className,
  style,
  title,
  children,
}) => {
  return (
    <th
      className={`resizable-th ${className ?? ''}`}
      style={{ width, minWidth: width, ...style }}
      title={title}
    >
      <div className="th-content">{children}</div>
      <div
        className="col-resize-handle"
        onMouseDown={(e) => onStartResize(colId, e)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onResetColumn(colId);
        }}
        title="Ziehen um Spaltenbreite anzupassen (Doppelklick zum Zurücksetzen)"
      />
    </th>
  );
};
