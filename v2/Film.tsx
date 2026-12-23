import React from 'react';
import { AbsoluteFill, Audio, Img, useCurrentFrame } from 'remotion';
import type { Plan } from './plan.ts';
export type Props = { plan: Plan; media: string; audio?: string; logo?: string };

export function Film({ plan: p, media, audio, logo }: Props) {
  const n = useCurrentFrame(),
    f = p.frames[n];
  const { width: W, height: H, template: t, win, fps } = p;
  const u = Math.min(W, H) / 1080,
    portrait = H > W;
  const phase = n / fps;
  const b = t.background,
    brand = p.brand,
    accent = brand.primaryColor || t.colors.accent;
  const cols = b.colors;
  let bg = b.color || b.base || '#101118';
  if (b.type === 'mesh' || b.type === 'blobs') {
    const dots = cols.map(
      (v: string, i: number) =>
        'radial-gradient(ellipse at ' +
        ((i % 2) * 80 + 10 + 8 * Math.sin(phase * 0.32 + i)) +
        '% ' +
        (Math.floor(i / 2) * 80 + 10 + 8 * Math.cos(phase * 0.36 + i)) +
        '%,' +
        v +
        ',transparent 75%)',
    );
    bg = dots.join(',') + ',' + (b.base || '#f7faff');
  }
  if (b.type === 'linear') bg = 'linear-gradient(' + b.angle + 'deg,' + cols.join(',') + ')';
  if (b.type === 'grid')
    bg =
      'linear-gradient(#ffffff06 1px,transparent 1px) 0 0/64px 64px,linear-gradient(90deg,#ffffff06 1px,transparent 1px) 0 0/64px 64px,#0b0d11';
  const dark = t.colors.text.startsWith('#f') || t.id === 'dark-devtool';
  const type =
    t.id === 'editorial-warm'
      ? 'Georgia'
      : t.id === 'dark-devtool'
        ? 'Menlo'
        : '-apple-system, BlinkMacSystemFont, "Helvetica Neue"';
  const fontFamily = (brand.family ? brand.family + ',' : '') + type + ', "PingFang SC", sans-serif';
  const s = Math.max(win.w / p.vw, win.h / p.vh) * f.camera.z;
  const tx = win.w / 2 - f.camera.x * s,
    ty = win.h / 2 - f.camera.y * s;
  const x = tx + (f.cursor?.x || 0) * s,
    y = ty + (f.cursor?.y || 0) * s;
  const chrome = t.frame.style === 'browser' ? 42 * u : 0,
    r = t.frame.radius * u;
  const intro = f.card;
  const watermark = brand.logo || {};
  const cardName =
    n === 0 || (f.step < 0 && n < p.frames.length / 2) ? 'intro' : f.step >= 0 ? 'scene' : 'outro';
  const showLogo = intro
    ? (watermark.cards || ['intro', 'outro']).includes(cardName)
    : watermark.watermark !== false;
  const corner = String(watermark.watermarkPosition || 'top-right');
  const logoSize =
    Math.min(W, H) * (intro ? (watermark.cardScale ?? 0.1) : (watermark.watermarkScale ?? 0.047));
  const ramp = (v: number) => Math.max(0, Math.min(1, v));
  const alpha = intro ? Math.min(ramp(intro.u / 0.16), ramp((1 - intro.u) / 0.13)) : 1;
  const title = intro?.title || '';
  const titleSize = Math.min(
    108 * u,
    ((W * 0.8) /
      Math.max(
        1,
        Array.from(title).reduce((n, c) => n + (/[\u3400-\u9fff]/.test(c) ? 1 : 0.57), 0),
      )) *
      1.72,
  );
  const cap = f.caption || '';
  const size = Math.min(
    (portrait ? 50 : 39) * u,
    (W * 1.58) /
      Math.max(
        1,
        Array.from(cap).reduce((n, c) => n + (/[^\x00-\xff]/.test(c) ? 1 : 0.55), 0),
      ),
  );
  const capIn = Array.from({ length: 7 }, (_, k) => p.frames[n - k]?.caption === cap).findIndex(
    (a) => !a,
  );
  const edge = capIn < 0 ? 1 : Math.min(1, capIn / 6);
  const capBG =
    t.id === 'social-vertical' ? accent : dark ? 'rgba(7,10,19,.89)' : 'rgba(255,255,255,.94)';
  return (
    <AbsoluteFill style={{ background: bg, fontFamily, color: t.colors.text, overflow: 'hidden' }}>
      {audio && <Audio src={media + audio} />}
      {intro ? (
        <AbsoluteFill
          style={{
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            padding: '7%',
            opacity: alpha,
            transform: 'translateY(' + (1 - alpha) * 24 * u + 'px)',
          }}
        >
          <div
            style={{
              fontSize: titleSize,
              fontWeight: 750,
              letterSpacing: '-.04em',
              lineHeight: 1.1,
              overflowWrap: 'anywhere',
              textShadow: b.type === 'mesh' ? '0 3px 30px #15113244' : 'none',
            }}
          >
            {title}
          </div>
          {intro.subtitle && (
            <div style={{ fontSize: 42 * u, opacity: 0.88, marginTop: 28 * u, lineHeight: 1.3 }}>
              {intro.subtitle}
            </div>
          )}
        </AbsoluteFill>
      ) : (
        <>
          {portrait && (
            <div
              style={{
                position: 'absolute',
                left: '6%',
                right: '6%',
                top: '8%',
                fontSize: 53 * u,
                fontWeight: 700,
                textAlign: 'center',
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
              }}
            >
              {brand.name || t.name}
            </div>
          )}
          <div
            style={{
              position: 'absolute',
              left: win.x,
              top: win.y - chrome,
              width: win.w,
              height: win.h + chrome,
              borderRadius: r,
              overflow: 'hidden',
              boxShadow: '0 ' + 28 * u + 'px ' + 70 * u + 'px #0004,0 0 0 1px #ffffff40',
              background: '#fff',
            }}
          >
            {chrome > 0 && (
              <div
                style={{
                  height: chrome,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8 * u,
                  paddingLeft: 18 * u,
                  background: t.frame.chrome === 'dark' ? '#24262c' : '#f5f5f7',
                }}
              >
                {['#ff6159', '#ffbe2f', '#27c840'].map((k) => (
                  <div
                    key={k}
                    style={{ width: 13 * u, height: 13 * u, borderRadius: '50%', background: k }}
                  />
                ))}
                <div
                  style={{
                    position: 'absolute',
                    width: '42%',
                    marginLeft: '28%',
                    borderRadius: 6 * u,
                    height: 26 * u,
                    background: '#8882',
                    fontSize: 16 * u,
                    color: '#80828a',
                    lineHeight: 26 * u + 'px',
                    textAlign: 'center',
                    overflow: 'hidden',
                  }}
                >
                  {brand.name}
                </div>
              </div>
            )}
            <div style={{ position: 'relative', width: win.w, height: win.h, overflow: 'hidden' }}>
              <Img
                src={media + f.file}
                style={{ position: 'absolute', left: tx, top: ty, width: p.vw * s, height: p.vh * s }}
              />
              {f.cursor && (
                <div style={{ position: 'absolute', left: x, top: y, width: 0, height: 0 }}>
                  {f.pulse != null && (
                    <div
                      style={{
                        position: 'absolute',
                        transform: 'translate(-50%,-50%)',
                        width: (30 + 64 * f.pulse) * u,
                        aspectRatio: '1',
                        borderRadius: '50%',
                        border: 4 * u + 'px solid ' + accent,
                        background: accent + '35',
                        opacity: 1 - f.pulse,
                      }}
                    />
                  )}
                  <svg
                    width={31 * u}
                    height={40 * u}
                    viewBox="0 0 31 40"
                    style={{
                      position: 'absolute',
                      left: -3 * u,
                      top: -3 * u,
                      filter: 'drop-shadow(1px 2px 2px #0005)',
                    }}
                  >
                    <path
                      d="M3 3 L3 32 L10 25 L16 37 L22 34 L16 22 L27 22 Z"
                      fill="#171820"
                      stroke="white"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              )}
            </div>
          </div>
          {cap && (
            <div
              style={{
                position: 'absolute',
                top: win.y + win.h + Math.max(20 * u, (H - win.y - win.h) * 0.1),
                width: '100%',
                display: 'flex',
                justifyContent: 'center',
                opacity: edge,
                transform: 'translateY(' + (1 - edge) * 10 * u + 'px)',
              }}
            >
              <div
                style={{
                  maxWidth: '90%',
                  padding: '.33em .68em',
                  borderRadius: '.66em',
                  background: capBG,
                  fontSize: size,
                  color: t.id === 'social-vertical' || !dark ? '#14151b' : '#fff',
                  textAlign: 'center',
                  fontWeight: 650,
                  letterSpacing: '-.018em',
                  lineHeight: 1.24,
                  overflowWrap: 'anywhere',
                }}
              >
                {cap}
              </div>
            </div>
          )}
        </>
      )}
      {logo && showLogo && (
        <Img
          src={media + logo}
          style={{
            position: 'absolute',
            top: intro ? H * 0.16 : corner.startsWith('top') ? 20 * u : undefined,
            bottom: !intro && corner.startsWith('bottom') ? 20 * u : undefined,
            right: intro ? undefined : corner.endsWith('right') ? 24 * u : undefined,
            left: intro ? '50%' : corner.endsWith('left') ? 24 * u : undefined,
            transform: intro ? 'translateX(-50%)' : undefined,
            opacity: intro ? alpha : (watermark.watermarkOpacity ?? 0.9),
            height: logoSize,
            maxWidth: intro ? W * 0.4 : W * 0.18,
            objectFit: 'contain',
          }}
        />
      )}
    </AbsoluteFill>
  );
}
