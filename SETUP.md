# Setup for Google Antigravity

## 1. Create the project folder
Make an empty folder `diksha-fitness`, copy everything from this kit into it (keep the hidden `.agent` folder), then open the folder in Antigravity.

## 2. Install the Bang Motion skill (workspace skill)
In the project root terminal:
```bash
mkdir -p .agent/skills
git clone https://github.com/bangtutorial/bang-motion .agent/skills/bang-motion
```
This gives `.agent/skills/bang-motion/SKILL.md`, `references/`, `assets/` and `scripts/`. Install only one copy.
(Optional, for frame checks/MP4 export: Node + `npm i puppeteer`, ffmpeg.)

## 3. Accounts you need (all have free tiers)
- Supabase (database + auth + storage)
- Vercel (hosting + cron)
- Resend (email)
- Optional: Google Cloud OAuth (Google sign-in), a domain name

## 4. Start the build
Open the Antigravity agent panel and type:
```
/build-all
```
It will pause after each phase for your review. For the motion work it will pause again at `/build-motion-layer` step 3 to show you a style brief; approve or tweak it.

## 5. Things Diksha must provide
Photos (she can supply colour; they get converted to B&W), bio and certifications, program list and prices, WhatsApp number, Instagram handle, workout clips (even phone-recorded), and written consent from any client featured publicly.

## 6. Tips
- Start a fresh chat for the motion step (the skill recommends a new chat per video).
- Give Antigravity one phase at a time; don't paste the whole PRD into a single prompt.
- Rename the Marathi note into a requirement: "reminder daily with workout clip" is covered in `docs/04-reminders.md`.
