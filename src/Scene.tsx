// The animated sky behind every screen: stars, a horizon glow, wandering lava, a still sun with a ringed planet
// and a mint moon orbiting it, and the grid floor. Purely decorative (hidden from screen readers). With reduced
// motion set, everything holds still.
import { useMemo } from 'react'

// A small seeded random generator, so the lava's paths are the same on every visit.
function random(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647
    return (seed - 1) / 2147483646
  }
}

/** A closed, smooth curve through the points (Catmull-Rom turned into Bezier curves). */
function loop(points: [number, number][]): string {
  const n = points.length
  let d = `M ${points[0][0]} ${points[0][1]}`
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n], p1 = points[i], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n]
    d += ` C ${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(0)} ${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(0)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(0)} ${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(0)} ${p2[0]} ${p2[1]}`
  }
  return `${d} Z`
}

export type SunSpot = 'corner' | 'bottom' | 'none'

/** `lava` is the box the blobs wander in, as fractions of the screen: [left, top, right, bottom]. */
export default function Scene({ seed = 7, lava = [0.08, 0.7, 0.92, 0.95], blobs = 6, sun = 'corner' }: { seed?: number; lava?: [number, number, number, number]; blobs?: number; sun?: SunSpot }) {
  // Drawn in real pixels, so blobs are the same size on a phone and a big monitor. Wider screens get more of them.
  const width = typeof window === 'undefined' ? 390 : innerWidth
  const height = typeof window === 'undefined' ? 844 : innerHeight
  const count = Math.round(blobs * Math.min(3, Math.max(1, width / 520)))
  const shapes = useMemo(() => {
    const rnd = random(seed)
    const [x0, y0, x1, y1] = lava
    return Array.from({ length: count }, () => {
      const r = 22 + Math.round(rnd() * 20)
      const points = Array.from({ length: 5 }, () => [Math.round((x0 + rnd() * (x1 - x0)) * width), Math.round((y0 + rnd() * (y1 - y0)) * height)] as [number, number])
      const dur = 26 + rnd() * 14
      return { r, path: loop(points), dur, delay: -rnd() * dur }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- compared by value, so new arrays don't restart the lava
  }, [seed, lava.join(), count, width, height])

  return (
    <div className="scene" aria-hidden="true">
      <div className="stars" />
      <div className="glow" />
      <svg className="lava" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="wax" cx=".35" cy=".3" r=".9">
            <stop offset="0" stopColor="#fff8dc" />
            <stop offset=".3" stopColor="#ffd166" />
            <stop offset=".65" stopColor="#ffa3c8" />
            <stop offset="1" stopColor="#ff6fb8" />
          </radialGradient>
          <filter id="goo" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="10" result="b" />
            <feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -11" result="g" />
            <feComposite in="SourceGraphic" in2="g" operator="atop" />
          </filter>
        </defs>
        <g filter="url(#goo)" opacity=".75">
          {shapes.map((s, i) => (
            <ellipse key={i} rx={s.r} ry={s.r} fill="url(#wax)">
              <animateMotion dur={`${s.dur.toFixed(1)}s`} begin={`${s.delay.toFixed(1)}s`} repeatCount="indefinite" path={s.path} />
              <animate attributeName="rx" values={`${s.r};${s.r * 1.3};${s.r * 0.8};${s.r * 1.1};${s.r}`} dur={`${(s.dur * 0.45).toFixed(1)}s`} repeatCount="indefinite" />
              <animate attributeName="ry" values={`${s.r};${s.r * 0.8};${s.r * 1.35};${s.r * 0.9};${s.r}`} dur={`${(s.dur * 0.45).toFixed(1)}s`} repeatCount="indefinite" />
            </ellipse>
          ))}
        </g>
      </svg>
      {sun !== 'none' && (
        <div className={`system system-${sun}`}>
          <span className="sun" />
          <span className="orbit-planet">
            <span className="planet-ring" />
          </span>
          <span className="orbit-moon" />
        </div>
      )}
      <div className="floor" />
    </div>
  )
}
