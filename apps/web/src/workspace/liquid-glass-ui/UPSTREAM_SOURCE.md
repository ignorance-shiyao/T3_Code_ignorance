# Liquid Glass UI by OneMoreThink

- **Repository**: https://github.com/bilalgursen/liquid-glass
- **Documentation**: https://liquidglass.onemorethink.dev/docs
- **Pinned Commit**: `ce60ac1563d41a28db965233eeb793e6608b7774`
- **License**: MIT License (Copyright (c) 2026 Bilal Abdullah Gürşen — see [vendor/LICENSE](./vendor/LICENSE))
- **Integration Boundary**:
  - Core zero-dependency WebGL2 optical engine (`engine.ts`), DOM backdrop sampler (`dom-snapshot.ts`), and optical primitives (`glass-layer.tsx`, `glass-lens.tsx`, `glass-popup.tsx`, `glass-card.tsx`) are vendored under `vendor/`; T3 does not change the shader constants or spring physics.
  - Local lifecycle integration in `engine.ts` `glass-layer.tsx`, and `glass-lens.tsx`: release interrupted pointer, pull and activation lighting on window blur or while the document is hidden, without reinitializing the backdrop or changing normal clicks. An interrupted segmented drag returns to the existing selection and does not commit the hovered option.
  - All T3 Code style-mode gating (`T3 Flat` zero-init, `Liquid Glass` opt-in, `Reduce transparency` & `Reduce motion` degradation) lives in [T3LiquidGlassAdapter.tsx](./T3LiquidGlassAdapter.tsx).
