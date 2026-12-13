# Liquid Glass UI by OneMoreThink (Vendored Verbatim)

- **Repository**: https://github.com/bilalgursen/liquid-glass
- **Documentation**: https://liquidglass.onemorethink.dev/docs
- **Pinned Commit**: `ce60ac1563d41a28db965233eeb793e6608b7774`
- **License**: MIT License (Copyright (c) 2026 Bilal Abdullah Gürşen — see [vendor/LICENSE](./vendor/LICENSE))
- **Integration Boundary**:
  - Core zero-dependency WebGL2 optical engine (`engine.ts`), DOM backdrop sampler (`dom-snapshot.ts`), and optical primitives (`glass-layer.tsx`, `glass-lens.tsx`, `glass-popup.tsx`, `glass-card.tsx`) are vendored verbatim under `vendor/` without altering shader constants or spring physics.
  - All T3 Code style-mode gating (`T3 Flat` zero-init, `Liquid Glass` opt-in, `Reduce transparency` & `Reduce motion` degradation) lives in [T3LiquidGlassAdapter.tsx](./T3LiquidGlassAdapter.tsx).
