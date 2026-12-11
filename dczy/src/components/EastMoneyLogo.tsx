import React, { useState } from 'react';

interface EastMoneyLogoProps {
  size?: number;
  className?: string;
}

export const FIERCE_LOGO_SRC = '/assets/aistudio/fierce_logo_cutout.png';

/**
 * Custom user-crafted Volcanic Demon × EastMoney Flame Orb emblem for 东财天枢.
 * Falls back gracefully to an inline flame-orange emblem if the image asset cannot load.
 */
export const EastMoneyLogo: React.FC<EastMoneyLogoProps> = ({ size = 32, className = '' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="emLavaFallback" x1="3" y1="3" x2="33" y2="33" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FF6A1A" />
            <stop offset="60%" stopColor="#EA3815" />
            <stop offset="100%" stopColor="#991B1B" />
          </linearGradient>
        </defs>
        <rect x="1.5" y="1.5" width="33" height="33" rx="9" fill="url(#emLavaFallback)" />
        <path
          d="M8.5 19.2C9.6 12.6 15.2 8.2 22.8 8.2C25.2 8.2 27.1 8.8 28.4 9.7C25.3 10.6 22.6 12.1 20.6 14.3C17.4 14.1 14.4 15.6 12.5 18.2L8.5 19.2Z"
          fill="#FFFFFF"
        />
        <path
          d="M27.6 14.6C26.7 21.8 21.2 27.6 13.4 27.8C10.9 27.8 9.0 27.0 7.7 25.9C11.1 25.2 14.2 23.4 16.5 20.4C19.5 20.7 22.7 19.0 24.8 15.8L27.6 14.6Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }

  return (
    <img
      src={FIERCE_LOGO_SRC}
      alt="东财天枢徽标"
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      style={{ width: size, height: size }}
      className={`object-contain select-none drop-shadow-[0_2px_10px_rgba(255,68,26,0.48)] ${className}`}
    />
  );
};
