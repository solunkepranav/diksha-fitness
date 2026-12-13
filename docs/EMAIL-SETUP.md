# Transactional Email Setup (Verification, Password Reset & Lead Alerts)

Diksha Studio sends verification links (`/verify-email`), password-reset links (`/reset-password`), instant callback lead alerts, and opt-in email reminders through a single mail configuration.

> **Important:** Without a verified sending domain, Resend's free/sandbox mode only delivers to the Resend account owner's own email address — clients will **not** receive verification or password-reset emails until you verify a domain and set `MAIL_FROM` on that domain. When mail is not configured, Admin Settings displays `"Verification and password-reset emails are NOT being sent."`

---

## Option 1: Free Gmail SMTP (Recommended to start)

1. Create a dedicated Gmail account for the studio (e.g., `dikshafitness161@gmail.com`).
2. Turn on **2-Step Verification** in **Google Account → Security**.
3. Under **2-Step Verification → App passwords**, generate a 16-character App Password.
4. Set these environment variables in Vercel (**Production** & **Preview**):
   ```bash
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_USER=dikshafitness161@gmail.com
   SMTP_PASS=<16-char-app-password-without-spaces>
   MAIL_FROM=Diksha Studio <dikshafitness161@gmail.com>
   ```
   > **Note:** Gmail caps free-account sending around 500 emails/day, and emails show the Gmail address as the sender. Keep the App Password only in Vercel environment settings.

---

## Option 2: Resend (Custom Domain)

1. **Create a Resend account** at [resend.com](https://resend.com).
2. **Add your domain** (e.g., `dikshafit.com` or `mail.dikshafit.com`) under **Domains → Add Domain**.
3. **Add the DNS records** shown by Resend at your domain registrar (Cloudflare, GoDaddy, Namecheap, etc.):
   - **DKIM (`TXT` record):** e.g., `resend._domainkey.dikshafit.com` → value provided by Resend (cryptographic signing so Gmail/Outlook trust your mail).
   - **SPF (`TXT` record on `send` subdomain):** e.g., `send.dikshafit.com` → `v=spf1 include:amazonses.com ~all` (exact host/value from Resend).
   - **MX (`MX` record on `send` subdomain):** bounce handling record provided by Resend.
   - **DMARC (`TXT` record, recommended):** `_dmarc.dikshafit.com` → `v=DMARC1; p=none;`.
4. Click **Verify DNS Records** in Resend and wait until status turns **Verified**.
5. **Create an API Key** under **API Keys → Create API Key** with **Sending access** on your verified domain (`RESEND_API_KEY=re_...`).
6. Set `MAIL_FROM` to an address on that verified domain, e.g.:
   ```bash
   MAIL_FROM=Diksha Studio <hello@dikshafit.com>
   ```

## Option B: SMTP

If you prefer an existing SMTP provider (e.g., Zoho Mail, Google Workspace, Postmark SMTP, Brevo):
```bash
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=hello@dikshafit.com
SMTP_PASS=your-app-password
MAIL_FROM=Diksha Studio <hello@dikshafit.com>
```

---

## Required Vercel Environment Variables

In **Vercel Project Settings → Environment Variables** (**Production** & **Preview**):
```bash
RESEND_API_KEY=re_...
MAIL_FROM=Diksha Studio <hello@dikshafit.com>
SITE_URL=https://diksha-fitness.vercel.app
ADMIN_EMAIL=dikshajadhav0019@gmail.com
```
Redeploy after saving. In local development (`NODE_ENV !== 'production'`), if mail env vars are unset, verification and password-reset URLs are printed to the server console (`[DEV MAIL]`) so you can test locally without sending real emails.
