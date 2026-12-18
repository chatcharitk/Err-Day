/**
 * BrandLogo — renders the err·day logo.
 *
 * Props:
 *   light  — white transparent artwork for dark/red backgrounds; the default
 *            is the red logo, whose file has a white background.
 *   size   — "sm" | "md" | "lg" | "xl"  (default "md")
 *   className — extra tailwind / style classes
 */

import Image from "next/image";

interface BrandLogoProps {
  light?:     boolean;
  size?:      "sm" | "md" | "lg" | "xl";
  className?: string;
}

// Height in pixels for each size — width auto-scales to preserve aspect ratio
const HEIGHT_MAP = {
  sm: 22,
  md: 32,
  lg: 48,
  xl: 64,
};

// The white artwork is cropped tight (1000×279), so it reads larger at the same height
const WHITE_HEIGHT_MAP = {
  sm: 18,
  md: 26,
  lg: 34,
  xl: 46,
};

export default function BrandLogo({ light = false, size = "md", className = "" }: BrandLogoProps) {
  const h = HEIGHT_MAP[size];

  if (light) {
    const height = WHITE_HEIGHT_MAP[size];
    const width = Math.round(height * 1000 / 279);
    return (
      <Image
        src="/brand/logo-white.png"
        alt="err.day"
        width={width}
        height={height}
        className={`inline-block max-w-none select-none ${className}`}
        style={{ width, height }}
        unoptimized
        priority
      />
    );
  }

  // On white/cream backgrounds use the actual logo image.
  // mix-blend-multiply hides the JPEG's baked-in white box: white × page
  // color = page color, so only the dark logotype shows on cream pages.
  return (
    <Image
      src="/logo.jpg"
      alt="err.day"
      height={h}
      width={h * 4.2}        // logo aspect ratio ≈ 4.2 : 1
      className={`object-contain select-none ${className}`}
      style={{ mixBlendMode: "multiply" }}
      priority
    />
  );
}
