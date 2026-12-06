import { ImageResponse } from 'next/og';

export const alt = 'Looma — Every model. One loom.';
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#0A0B0D',
          color: '#F3F2EE',
          padding: '64px 72px',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          position: 'relative',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            fontSize: 18,
            letterSpacing: '0.16em',
            textTransform: 'uppercase',
            color: '#C6C4BC',
          }}
        >
          <div
            style={{
              width: 10,
              height: 10,
              borderRadius: 9999,
              backgroundColor: '#FF5630',
            }}
          />
          <span>LOOMA · MULTI-MODEL AI WORKSPACE &amp; CONSOLE</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              fontSize: 84,
              fontWeight: 600,
              letterSpacing: '-0.04em',
              lineHeight: 1.02,
              color: '#F3F2EE',
            }}
          >
            <span>Every model.</span>
            <span>
              One loom<span style={{ color: '#FF5630' }}>.</span>
            </span>
          </div>
          <div
            style={{
              fontSize: 26,
              lineHeight: 1.4,
              color: '#9E9C94',
              maxWidth: '860px',
            }}
          >
            Route every prompt to the right frontier model with full
            side-by-side visibility and per-token control over your own keys.
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderTop: '1px solid rgba(243, 242, 238, 0.14)',
            paddingTop: '24px',
            fontSize: 16,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: '#9E9C94',
          }}
        >
          <span>OBSIDIAN STUDIO</span>
          <span style={{ color: '#FF5630' }}>LIVE WORKSPACE · /WORKSPACE</span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
