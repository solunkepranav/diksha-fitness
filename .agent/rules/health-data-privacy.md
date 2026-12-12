# Health data & privacy rules
The medical-history form contains sensitive personal data. Treat it accordingly.
1. **Explicit consent** checkbox before the medical form (what is collected, who sees it: client + Diksha only, how to delete). Store `consent_at` and consent text version.
2. RLS: a client can read/write only their own rows. Admin can read all. No public access, ever.
3. Public portfolio shows **only** transformations/testimonials with a recorded `consent_public = true` and the client's approved name/photo.
4. Never log health fields in console, analytics or error trackers.
5. Provide "Download my data" and "Delete my account" in client settings (aligns with India's DPDP Act, 2023 principles of consent and erasure).
6. Pregnancy = yes, heart-attack/stroke family history, high BP, diabetes, "under a doctor's care" = yes, or abnormal stress test → set `needs_clearance = true`. Show Diksha a flag in admin and show the client a neutral note: "Diksha may ask for your doctor's clearance before intense training." This is a flag for the trainer, not a medical diagnosis.
7. Add a footer disclaimer: training guidance is not medical advice.
8. Excel exports contain health data: admin-only endpoint, authenticated, `Cache-Control: no-store`, filename `ClientName_YYYY-MM-DD.xlsx`.
