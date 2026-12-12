# Sitemap & content

## Public
`/` Home (hero, quote of the day, programs teaser, transformations, testimonials, CTA)
`/about` · `/programs` · `/transformations` · `/contact` · `/privacy` · `/terms`

## Auth
`/signup` · `/login` · `/forgot-password` · `/onboarding/[step]`

## Client (protected)
`/dashboard` · `/today` · `/sessions` · `/progress` (charts + measurements) · `/checklist` · `/badges` · `/profile` · `/settings`

## Admin (protected, role = admin)
`/admin` (overview: active clients, sessions today, at-risk clients, flags)
`/admin/clients` · `/admin/clients/[id]` · `/admin/sessions` (calendar) · `/admin/clips` · `/admin/quotes` · `/admin/badges` · `/admin/testimonials` · `/admin/leads` · `/admin/settings`

## Quote of the day
- Table `quotes`; pick deterministically per local date: `index = hash(date) % count`, skipping any shown in the last 60 days.
- Seed **at least 120 quotes**, original or widely public-domain motivational lines; no copyrighted passages. Short (under 140 chars). Admin can add/disable quotes.
- Display as large italic serif, with a text-reveal animation on load.

## Placeholder content (Diksha replaces later; clearly marked TODO)
Name, tagline, bio, certifications, program names/prices, photos (B&W), Instagram/WhatsApp, and her real transformation stories with written consent. Example story to use as a *structure* only until she confirms details: "Client: 85 kg → 69 kg in about 5 months, target 65 kg."
