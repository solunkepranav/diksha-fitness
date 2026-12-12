# Intake form (digitised from Diksha's paper "Medical History Review Form")

Render as a multi-step form. Fields marked (cond.) appear only when the parent answer is Yes.

## Step 1: About you
Name · Date (auto, today) · Telephone · Date of birth · Age (**calculate from DOB, don't ask**) · Height (cm) · Weight (kg) · Address

## Step 2: Emergency contact & doctor
In case of emergency: contact name · relationship · phone · address
Physician: name · specialty · address · phone

## Step 3: Medical history
| # | Question | Type |
|---|----------|------|
| 1 | Are you currently under a doctor's care? | Yes/No |
| 1a | If yes, explain | text (cond.) |
| 2 | When was your last physical examination? | date / "don't remember" |
| 3 | Have you ever had an exercise stress test? | Yes / No / Don't know |
| 3a | If yes, were the results | Normal / Abnormal (cond.) |
| 4 | Do you take any medications on a regular basis? | Yes/No |
| 4a | If yes, list medications and reasons for taking | repeatable rows: medicine + reason (cond.) |
| 5 | Have you been recently hospitalized? | Yes/No |
| 5a | If yes, explain | text (cond.) |

## Step 4: Lifestyle
6. Do you smoke? Y/N
7. Are you pregnant? Y/N (ask only if the person self-identifies as female or leaves it open; allow "prefer not to say")
8. Do you drink alcohol more than three times/week? Y/N
9. Is your stress level high? Y/N
10. Are you moderately active on most days of the week? Y/N

## Step 5: Conditions & family history
Do you have: High blood pressure? · High cholesterol? · Diabetes? (each Y/N)
Have parents or siblings who, **prior to age 55**, had: A heart attack? · A stroke? · High blood pressure? (each Y/N)

## Additions (personalisation, per Diksha's note "it can be more personalized too")
Injuries/pain areas · Past surgeries · Food preference (veg / non-veg / egg / jain) · Allergies · Sleep hours · Daily water intake · Occupation / activity level · Training experience · Equipment access (gym / home / none) · Why now? (free text) · Biggest obstacle · Preferred workout time · Preferred language (English / Hindi / Marathi) · Optional photos (private).

## Behaviour
- Autosave each step. Show progress "Step 3 of 6".
- Every medical answer editable later; keep history rows with `created_at` so Diksha sees changes over time.
- Apply `needs_clearance` rules from `.agent/rules/health-data-privacy.md`.
