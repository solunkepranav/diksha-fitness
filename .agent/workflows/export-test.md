---
description: Generate a fixture client and verify the Excel export end to end
---
1. Seed a fixture client with medical history, 10 measurements, 12 sessions, 30 days of checklist logs, XP and badges.
2. Call the export function, re-open the `.xlsx` with ExcelJS, assert the 8 sheet names from `docs/05-excel-export.md` and non-zero row counts.
3. Confirm numbers are numeric cells and dates are date cells.
4. Confirm a non-admin request returns 403.
