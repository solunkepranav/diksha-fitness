# Motion brief (for the Bang Motion skill)

Skill: `.agent/skills/bang-motion/SKILL.md`. Follow its workflow: **style brief first, approval, then build.**
Note: Bang Motion produces a single `index.html` that plays like a video. Use it to produce the **hero opener** and a few **scroll interlude scenes**. Integrate them into Next.js (see "Integration"). Real app UI is NOT made with it.

## Brand input (replace the placeholders)
- Brand: Diksha Fitness. Audience: Indian women and men 20-45 starting or restarting fitness; premium, motivating.
- Palette: **black #000, white #FFF, greys only.** Every colour must cite its source as "brand: monochrome".
- Ratio: 16:9 for desktop hero; also produce a 9:16 variant for mobile.

## Requested style direction
Primary: **Brutalist mono** crossed with **Luxury dark** (black ground, white type, hairlines, slow sweeping light). No gold, no colour.
Alternative to propose in the three candidates: **Cinematic dark** (monochrome) and **Poster color-block** (black/white blocks only).

## Scenes needed
1. **Hero opener (15-20 s loop)**: giant wordmark "DIKSHA" kinetic typography; tagline ("Strong is a decision"); silhouette/photo-grain barbell or kettlebell motif in B&W; camera push-through into the site.
2. **Scroll interlude A: "Show up"**: kinetic type, the word SESSION x4 stacking (4 sessions a week), counts up.
3. **Scroll interlude B: "Numbers don't lie"**: living number counting a transformation (85 → 69 kg), progress bar drawing itself. Consent-based.
4. **Scroll interlude C: "Your move"**: CTA scene, ends on a button.
5. **Quote reveal**: reusable text-reveal component for the quote of the day.

Concepts to shortlist from the skill's opener menu: #2 Pure typography, #8 Living number, #1 One continuous shot, #12 Logo as stage.

## Integration into the site
- Export each scene as a self-contained HTML, place in `public/motion/<scene>/index.html`.
- Home page uses **GSAP ScrollTrigger + Lenis**: sections are pinned full-screen; as the user scrolls, the next "page" slides/clips over (mask reveal), and the motion scene's timeline is **scrubbed by scroll progress** (iframe `postMessage` with `{progress: 0..1}`; add a listener to the scene's master timeline). Fallback: autoplay loop when scroll-linking is not possible.
- Background video layer behind sections: muted, looped, grayscale, `poster` + lazy loading; disable on `prefers-reduced-motion` and on low-end/Save-Data connections.
- Keep text readable on phones (the skill's 30 px rule on a 1080-wide stage).
- Verify frames with the skill's `scripts/snap.mjs`; fix anything that reads as "slides".

## Performance budget
Hero scene < 1.5 MB, each interlude < 800 KB, total video < 6 MB. Pause scenes when offscreen (IntersectionObserver).
