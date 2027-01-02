import React, { useMemo } from 'react';
import { encode } from 'uqr';
import { useThemeId } from '../../composition/AppContext';

interface ProfileQrCodeProps {
  readonly value: string;
  readonly ariaLabel: string;
  readonly className?: string;
}

export const ProfileQrCode: React.FC<ProfileQrCodeProps> = ({
  value,
  ariaLabel,
  className = '',
}) => {
  const themeId = useThemeId();

  const { size, pathData } = useMemo(() => {
    const qr = encode(value, { ecc: 'M', border: 4 });
    const segments: string[] = [];
    for (let r = 0; r < qr.data.length; r += 1) {
      const row = qr.data[r]!;
      for (let c = 0; c < row.length; c += 1) {
        if (row[c]) {
          segments.push(`M${c} ${r}h1v1h-1z`);
        }
      }
    }
    return {
      size: qr.size,
      pathData: segments.join(''),
    };
  }, [value]);

  const plateBackground = themeId === 'pixel-rpg' ? '#FFFFFF' : '#FAF6EE';
  const moduleInk = themeId === 'pixel-rpg' ? '#1E162B' : '#16100C';

  return (
    <div
      className={`inline-flex items-center justify-center rounded-[var(--theme-radius-panel)] border border-[var(--theme-border-strong)] p-2 shadow-[var(--theme-shadow-card)] ${className}`}
      style={{ backgroundColor: plateBackground }}
    >
      <svg
        viewBox={`0 0 ${size} ${size}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label={ariaLabel}
        data-testid="profile-qr-svg"
        data-qr-value={value}
        data-qr-size={size}
        className="block h-full w-full"
      >
        <rect width={size} height={size} fill={plateBackground} />
        <path d={pathData} fill={moduleInk} />
      </svg>
    </div>
  );
};
