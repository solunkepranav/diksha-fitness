# WhatsApp Business Cloud API Setup (Utility Session Reminders)

This guide covers setting up official **WhatsApp Business Cloud API** (Meta Graph API) utility reminders for Diksha Studio.

> **Cost Note (India):** Delivered **Utility** messages in India are billed per delivered conversation/message (roughly **₹0.12–₹0.15** at the time of writing, excluding GST and any BSP/provider fees). **Marketing** messages cost several times more (~7×). Keep templates short, plain, factual, and strictly utility-only — never add promotional wording, quotes, or streak nudges to WhatsApp templates.

---

## 1. Create & Verify a Meta Business Account
1. Go to [business.facebook.com](https://business.facebook.com) and create a Meta Business portfolio for Diksha Studio.
2. Complete Business Verification under **Business Settings → Security Center** (required for higher messaging limits and full production access).

## 2. Create a WhatsApp Business Account (WABA) & Add a Phone Number
1. Open [developers.facebook.com](https://developers.facebook.com), create an App (**Other → Business**), and add the **WhatsApp** product.
2. Link or create a **WhatsApp Business Account** (`WHATSAPP_BUSINESS_ACCOUNT_ID`).
3. Under **WhatsApp → API Setup → Add phone number**, register a dedicated phone number.
   - **Important:** The phone number must **not** be actively registered on the regular WhatsApp or WhatsApp Business mobile app. Delete the account inside the mobile app first if migrating an existing number.
4. Copy the **Phone Number ID** (`WHATSAPP_PHONE_NUMBER_ID`).

## 3. Create a System User & Permanent Token
1. In **Business Settings → Users → System Users**, add an **Admin** system user.
2. Click **Assign Assets → Apps** (give full control of your Meta App) and **WhatsApp Accounts** (full control of your WABA).
3. Click **Generate New Token**, select your App, set expiration to **Never**, and grant:
   - `whatsapp_business_messaging`
   - `whatsapp_business_management`
4. Save the generated token as `WHATSAPP_TOKEN`.
5. Copy **App Secret** from **Meta App Dashboard → Settings → Basic** as `WHATSAPP_APP_SECRET`.

## 4. Submit Utility Templates (English, Hindi & Marathi)
Submit the following **3 Utility templates** in **WhatsApp Manager → Account tools → Message templates**:

### Template 1: `session_reminder_v1` (Category: Utility)
- **English (`en`):**
  > Hi {{1}}, a reminder from Diksha Studio: your {{2}} session is today at {{3}}. Tap below to see today's plan and warm-up clip.
- **Hindi (`hi`):**
  > नमस्ते {{1}}, दीक्षा स्टूडियो से रिमाइंडर: आपका {{2}} सेशन आज {{3}} बजे है। आज का प्लान और वॉर्म-अप क्लिप देखने के लिए नीचे टैप करें।
- **Marathi (`mr`):**
  > नमस्कार {{1}}, दीक्षा स्टुडिओकडून आठवण: तुमचे {{2}} सेशन आज {{3}} वाजता आहे. आजचा प्लॅन आणि वॉर्म-अप क्लिप पाहण्यासाठी खाली टॅप करा.
- **Buttons:**
  1. URL button: `View today's plan` → `https://<SITE_URL>/app/{{1}}`
  2. Quick reply: `I'll be there`
  3. Quick reply: `Need to reschedule`

### Template 2: `session_pre_v1` (Category: Utility)
- **English (`en`):**
  > Hi {{1}}, your {{2}} session starts in {{3}}. See you soon.
- **Hindi (`hi`):**
  > नमस्ते {{1}}, आपका {{2}} सेशन {{3}} में शुरू होगा। जल्द मिलते हैं।
- **Marathi (`mr`):**
  > नमस्कार {{1}}, तुमचे {{2}} सेशन {{3}} मध्ये सुरू होईल. लवकरच भेटूया.

### Template 3: `session_missed_v1` (Category: Utility)
- **English (`en`):**
  > Hi {{1}}, we missed you at today's {{2}} session. Would you like to pick a new time?
- **Hindi (`hi`):**
  > नमस्ते {{1}}, आज के {{2}} सेशन में आप नहीं जुड़ पाए। क्या आप नया समय चुनना चाहेंगे?
- **Marathi (`mr`):**
  > नमस्कार {{1}}, आजच्या {{2}} सेशनला तुम्ही उपस्थित नव्हता. नवीन वेळ निवडायची आहे का?
- **Buttons:**
  1. Quick reply: `Reschedule`
  2. Quick reply: `Not now`

## 5. Configure Webhook
1. Choose a random string for `WHATSAPP_VERIFY_TOKEN`.
2. In **Meta App Dashboard → WhatsApp → Configuration → Webhook**:
   - **Callback URL:** `https://diksha-fitness.vercel.app/api/webhooks/whatsapp`
   - **Verify token:** `<WHATSAPP_VERIFY_TOKEN>`
3. Subscribe to webhook fields: **`messages`** (covers delivery statuses `sent/delivered/read/failed`, quick-reply button taps, and `STOP` opt-out replies).

## 6. Set Environment Variables on Vercel & Test
Add these environment variables in Vercel Project Settings (**Production** & **Preview**):
```bash
WHATSAPP_TOKEN=EAA...
WHATSAPP_PHONE_NUMBER_ID=123456789012345
WHATSAPP_BUSINESS_ACCOUNT_ID=987654321098765
WHATSAPP_VERIFY_TOKEN=your-random-verify-token
WHATSAPP_APP_SECRET=your-meta-app-secret
WHATSAPP_API_VERSION=v21.0
SITE_URL=https://diksha-fitness.vercel.app
```
Redeploy, then:
1. Have a test client opt in to WhatsApp reminders in **Me → Reminders** (or Onboarding Step 5).
2. Open **Admin → Clients → select client → Reminders** and click **Send test reminder to this client**.
3. Check the delivery status updates (`sent` → `delivered` → `read`) in the client's last-10 reminder log and **Admin → Settings → Reminder Delivery Health**.
