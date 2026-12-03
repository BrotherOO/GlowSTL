<p align="center">
  <img src="./public/logo.svg" alt="GlowSTL 3D Logo" height="76" />
</p>

<h1 align="center">GlowSTL — Free 3D Printable LED Name Lamp &amp; Sign Generator</h1>

<p align="center">
  <a href="https://glowstl.de"><strong>glowstl.de</strong></a> ·
  <a href="./LICENSE">MIT License</a> ·
  <a href="https://paypal.me/DavidDubinskiy">Buy Me a Coffee (PayPal.Me)</a>
</p>

---

**GlowSTL** (`https://glowstl.de`) is a free, open-source, strictly client-side 3D CAD web application that generates watertight, support-free `.stl` and `.zip` files for two-part **3D-printed LED name lamps, channel letters, icons, and custom logos** directly in the browser.

Kostenloser, quelloffener Browser-Konfigurator für druckfertige **3D-LED-Namenslampen, Buchstabenlampen, Symbole & Logos** (`.stl` & `.zip`) — 100 % lokal im Browser ohne Server-Upload und ohne Anmeldung.

---

## Architecture & Engineering Highlights

- **Parametric 2D/3D CSG & Watertight 2-Manifold Mesher (`src/geometry/`):**
  - Exact integer-scaled polygon offsetting and boolean clipping (`clipperOps.ts`)
  - Multi-slab constrained Earcut triangulation with 4-micron cross-slab vertex welding & T-junction splitting (`mesher.ts`), verified against Euler/edge-manifold invariants in Vitest
  - Automated per-letter modular engine (`modularSign.ts`): scanline kerning, `0.15 mm`-clearance interlocking glue pockets, `1.5 mm`-elevated internal LED strip tunnels, spirit-level horizontally aligned keyhole wall mounts, and embossed floor sequence numbers (`1..N`)
- **Vectorization Pipeline (`src/vectorize/`):**
  - Local WOFF1 OpenType glyph extraction (`fontVector.ts`) with 20 bundled free fonts (SIL OFL 1.1 / Apache 2.0)
  - Custom SVG path/transform parser with adaptive de Casteljau Bézier & arc flattening (`svgVector.ts`, `bezierFlatten.ts`)
  - Raster image Marching Squares contour tracer with Ramer-Douglas-Peucker simplification & Chaikin corner smoothing (`imageVector.ts`)
- **100% Client-Side Privacy & Security (`src/security/`, `vercel.json`):**
  - Zero backend servers, zero cloud uploads, zero tracking cookies
  - Strict `Content-Security-Policy`, binary magic-byte file verification, SVG sanitization, and geometric C4/chirality symbol filtering

---

## Local Development

```bash
npm install
npm run dev      # Start local Vite dev server
npm test         # Run Vitest geometry & security test suites
npm run build    # Type-check (strict TS) & build production bundle
```

---

## Support the Project / Kaffeekasse

**GlowSTL** is free and open source without ads or paywalls. If this generator saved you hours of manual CAD modeling, feel free to leave a small voluntary tip / coffee:

- **PayPal.Me:** [https://paypal.me/DavidDubinskiy](https://paypal.me/DavidDubinskiy)

---

## License

- Source code: **MIT License** — see [LICENSE](./LICENSE) (`Copyright (c) 2026 David Dubinski`)
- Bundled fonts & third-party libraries: see [THIRD_PARTY_FONT_LICENSES.md](./THIRD_PARTY_FONT_LICENSES.md)
