"use client";

// A small SVG outline of an area (boundary, forbidden zones, assembly point)
// for library lists and share previews — no map tiles, no network.

import type { AreaGeo } from "@/lib/client/api";

import { cx } from "./ui/classes";

export function AreaThumb({ area, size = 64, className }: { area: AreaGeo; size?: number; className?: string }) {
  const ring = area.boundary.coordinates[0];
  const lat0 = (ring.reduce((s, p) => s + p[1], 0) / ring.length) * (Math.PI / 180);
  const xy = (p: number[]) => [p[0] * Math.cos(lat0), -p[1]] as const;
  const pts = ring.map(xy);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const span = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) || 1;
  const pad = size * 0.1;
  const k = (size - 2 * pad) / span;
  const to = (p: number[]) => {
    const [x, y] = xy(p);
    return `${(pad + (x - minX) * k).toFixed(1)},${(pad + (y - minY) * k).toFixed(1)}`;
  };
  const a = to([area.assembly.lng, area.assembly.lat]).split(",").map(Number);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cx("flex-none", className ?? "rounded-xl border-2 border-txt")} aria-hidden>
      <image href="/img/turkart.svg" x={-size} y={-size * 1.4} width={size * 4} height={(size * 16) / 3} opacity={0.75} />
      <polygon points={ring.map(to).join(" ")} fill="none" stroke="#fff" strokeWidth={size / 14} strokeLinejoin="round" />
      <polygon points={ring.map(to).join(" ")} fill="#ff7a1a22" stroke="#ff7a1a" strokeWidth={size / 26} strokeLinejoin="round" />
      {area.forbidden?.coordinates.map((poly, i) => (
        <polygon key={i} points={poly[0].map(to).join(" ")} fill="#c81e1e66" stroke="#c81e1e" strokeWidth={1} />
      ))}
      <circle cx={a[0]} cy={a[1]} r={size / 15} fill="#fff" stroke="#10251d" strokeWidth={size / 45} />
      <circle cx={a[0]} cy={a[1]} r={size / 32} fill="none" stroke="#10251d" strokeWidth={size / 60} />
    </svg>
  );
}
