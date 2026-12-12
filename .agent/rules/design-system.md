# Design system: strictly black and white

## Palette (CSS variables, nothing else allowed)
--ink: #000000;  --paper: #FFFFFF;
--g-900: #0A0A0A; --g-800: #171717; --g-600: #525252; --g-400: #A3A3A3; --g-200: #E5E5E5; --g-100: #F5F5F5;
- No colour for success/error/warning. Use **weight, underline, inversion, icons, and text** instead (e.g. error = inverted block + "!" icon + message).
- Charts: black, white and greys only; distinguish series with line style (solid/dashed/dotted), markers and direct labels.
- Photos: convert to grayscale (CSS `filter: grayscale(1) contrast(1.05)`) or supply B&W assets.

## Typography
- Display: a high-contrast editorial serif or ultra-condensed grotesk (e.g. "Playfair Display", "Bodoni Moda" or "Anton"), huge, tight tracking.
- Body/UI: a clean grotesk (e.g. "Inter", "Space Grotesk"). Quotes: italic serif.
- Min body size 16px; nothing under 12px.

## Layout & feel
- Generous whitespace, hairline borders (1px), hard edges (radius 0–2px), large type, strong grid.
- Sections alternate full-black and full-white fields. Cards are outlined, not shadowed.
- Buttons: solid black / solid white / outlined. Hover = invert.
- Respect `prefers-reduced-motion`: disable scroll-jacking and heavy transforms, keep fades.
- Accessibility: contrast is naturally high; still keep focus rings (2px inverted), alt text, keyboard nav, ARIA labels on charts.

## Tone of copy
Motivational, direct, warm. Short sentences. Never body-shame. Never promise specific weight-loss numbers on the public site.
