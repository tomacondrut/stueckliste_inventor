import React from 'react';
import { STAG_LOGO_DATA_URL } from '../assets/stagLogoData';

interface StagLogo3DProps {
  /** Logo height in pixels (e.g. 36 in header, 50 on landing hero) */
  height?: number;
  className?: string;
}

/**
 * Renders the STAG logo with a clean, crisp 3D isometric left-right sway animation
 * (no drop shadow or darkened side layers).
 */
export const StagLogo3D: React.FC<StagLogo3DProps> = ({ height = 36, className = '' }) => {
  const isLarge = height >= 46;

  return (
    <div
      className={`stag-logo-3d-stage ${isLarge ? 'is-hero' : 'is-header'} ${className}`.trim()}
      style={{ height }}
      aria-label="STAG Bulk Material Technology"
    >
      <div className="stag-logo-3d-pivot">
        <img
          src={STAG_LOGO_DATA_URL}
          alt="STAG Bulk Material Technology"
          className="stag-logo-3d-front"
          style={{ height }}
        />
      </div>
    </div>
  );
};
