# Excel export (one file per client)

Diksha wants each client's data **as its own Excel file**, not one giant sheet of all clients.

## Endpoint
`GET /api/admin/export/client/[userId]` → `.xlsx` (admin only, `no-store`).
`GET /api/admin/export/all` → `.zip` containing one `.xlsx` per client.
Library: **ExcelJS**. Generate server-side. Filename: `FirstName_LastName_YYYY-MM-DD.xlsx`.

## Workbook sheets
1. **Summary**: name, age (from DOB), contact, height, start/current/target weight, % to goal, sessions completed (total, this month), current streak, level/XP, badges count, flags (needs clearance, review pace), export date.
2. **Medical History**: every question from `docs/08-intake-form.md` as Question | Answer | Updated on. Include emergency contact, physician and medications table. Highlight nothing in colour; use **bold** for Yes on risk items.
3. **Goals**: goal type, start/target, dates, sessions per week.
4. **Measurements**: date, weight, waist, hips, chest, arm, thigh, body fat, note. Plus a **line chart** of weight (ExcelJS charts are limited; if unsupported, embed a PNG rendered server-side with `chartjs-node-canvas` in grayscale).
5. **Sessions**: date, time, title, mode, status, completed at, trainer note.
6. **Checklist**: date × item matrix with ✓ marks and a completion % column.
7. **Gamification**: XP events log, badges with earned dates.
8. **Trainer Notes**: private notes by Diksha.

## Format
Black header row with white bold text, thin grey borders, frozen header row, auto-fit columns, dates as real Excel dates, numbers as numbers (so Diksha can sort/filter).

## UI
- Client detail page: "Export to Excel" button (shows spinner, then downloads).
- Client list: checkbox selection → "Export selected (zip)".
- Optional: auto-email Diksha a weekly zip every Sunday 8 pm (toggle in admin settings).

## Test
Unit test creates a fixture client, runs the exporter, re-opens the file with ExcelJS and asserts sheet names and row counts.
