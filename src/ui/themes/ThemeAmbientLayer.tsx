import { useThemeId } from '../../composition/AppContext';

export function ThemeAmbientLayer() {
  const themeId = useThemeId();

  if (themeId === 'pixel-rpg') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div
          className="theme-ambient-anim absolute -top-16 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(245, 196, 67, 0.14) 0%, rgba(245, 196, 67, 0) 70%)',
            animation: 'pixel-torch-flicker 3.6s steps(3, end) infinite',
          }}
        />
        <span
          className="theme-ambient-anim absolute left-[12%] top-[18%] h-1.5 w-1.5 bg-[#f5c443]"
          style={{ animation: 'pixel-sparkle 2.8s steps(2, end) infinite' }}
        />
        <span
          className="theme-ambient-anim absolute right-[16%] top-[24%] h-1.5 w-1.5 bg-[#68d8d6]"
          style={{ animation: 'pixel-sparkle 3.4s steps(2, end) 0.9s infinite' }}
        />
        <span
          className="theme-ambient-anim absolute left-[22%] bottom-[22%] h-1 w-1 bg-[#f5c443]"
          style={{ animation: 'pixel-sparkle 4.1s steps(2, end) 1.5s infinite' }}
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <div
        className="theme-ambient-anim absolute -top-24 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(218, 172, 96, 0.16) 0%, rgba(218, 172, 96, 0) 72%)',
          animation: 'academia-candle-glow 6s ease-in-out infinite',
        }}
      />
      <span
        className="theme-ambient-anim absolute left-[18%] top-[22%] h-1 w-1 rounded-full bg-[#d4af6a]/45"
        style={{ animation: 'academia-mote-float 7s ease-in-out infinite' }}
      />
      <span
        className="theme-ambient-anim absolute right-[20%] top-[34%] h-1.5 w-1.5 rounded-full bg-[#d4af6a]/30"
        style={{ animation: 'academia-mote-float 9s ease-in-out 1.4s infinite' }}
      />
    </div>
  );
}
