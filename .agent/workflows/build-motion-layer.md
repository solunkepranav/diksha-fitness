---
description: Use the Bang Motion skill to create the hero opener and scroll interlude scenes
---
1. Read `.agent/skills/bang-motion/SKILL.md` and the relevant files in its `references/` (opener-konsep.md, anti-ppt.md, techniques.md, architecture.md).
2. Using `docs/06-motion-brief.md`, write the **style brief** exactly as the skill requires: three concept candidates, one recommendation, structure fingerprint, monochrome palette with sources, display font, background surface/motion, render family, transitions, one special moment.
3. **Stop and show me the style brief. Wait for my approval.**
4. Build scenes (hero 16:9 + 9:16, interludes A/B/C) as self-contained `index.html` files in `public/motion/<scene>/`.
5. Verify with `scripts/snap.mjs` (or `?debug=1`) and fix any slide-like patterns.
6. Add the scroll-scrub bridge (`postMessage {progress}`) and integrate with GSAP ScrollTrigger + Lenis on the home page. Add reduced-motion and low-bandwidth fallbacks.
7. Report file sizes against the performance budget.
