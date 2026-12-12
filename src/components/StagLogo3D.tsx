import React from 'react';
import { STAG_LOGO_DATA_URL } from '../assets/stagLogoData';

interface StagLogo3DProps {
  /** Logo height in pixels (e.g. 36 in header, 52 on landing hero) */
  height?: number;
  className?: string;
}

/**
 * Renders the STAG logo with a subtle, machined 3D extruded depth effect
 * and a slow, gentle isometric left-right sway animation.
 */
export const StagLogo3D: React.FC<StagLogo3DProps> = ({ height = 36, className = '' }) => {
  const isLarge = height >= 46;
  const depthStep = isLarge ? 1.1 : 0.8;

  return (
    <div
      className={`stag-logo-3d-stage ${isLarge ? 'is-hero' : 'is-header'} ${className}`.trim()}
      style={{ height }}
      aria-label="STAG Bulk Material Technology"
    >
      <div className="stag-logo-3d-pivot">
        {/* Soft cast depth shadow */}
        <img
          src={STAG_LOGO_DATA_URL}
          alt=""
          aria-hidden="true"
          className="stag-logo-3d-shadow"
          style={{ height }}
        />

        {/* Subtle 3D extrusion layers behind the front face */}
        <img
          src={STAG_LOGO_DATA_URL}
          alt=""
          aria-hidden="true"
          className="stag-logo-3d-depth"
          style={{ height, transform: `translateZ(${-depthStep * 3}px)` }}
        />
        <img
          src={STAG_LOGO_DATA_URL}
          alt=""
          aria-hidden="true"
          className="stag-logo-3d-depth"
          style={{ height, transform: `translateZ(${-depthStep * 2}px)` }}
        />
        <img
          src={STAG_LOGO_DATA_URL}
          alt=""
          aria-hidden="true"
          className="stag-logo-3d-depth"
          style={{ height, transform: `translateZ(${-depthStep}px)` }}
        />

        {/* Crisp front face */}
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
