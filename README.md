# BoloKhata – voice-first bookkeeping for Indian shopkeepers

One app for **Android and iOS** (Expo / React Native) plus a Node.js server. The shopkeeper speaks a purchase. **OpenAI GPT-Transcribe** turns the speech into text (the previous Wispr Flow provider is also supported). AI pulls out the items, and a deterministic billing engine works out the bill. Then BoloKhata saves it, sends the receipt, tracks credit, sends a reminder on day 7 and records the payment.

```
bolokhata/
├── backend/   Node 20+ · Express · SQLite · node-cron  (API, billing engine, reminders, payments, receipts)
└── mobile/    Expo SDK 58 · expo-router · expo-audio   (Android + iOS app)
```

## Quick start (about 5 minutes)
### For Android apk download use the below link
https://expo.dev/accounts/ankithac20/projects/bolokhata/builds/8a73b934-996d-41ec-8a11-a41bb10a6ca8

username: 9999999999

password: demo123

use there credentials for review purpose or create a new account 

### Hackathon reviewer: one command, no keys

From the repository root, run:

```bash
docker compose up --build -d
```

Open **http://localhost:3000**. This serves the actual Expo web app and its API on the same port. The sample shop dashboard opens automatically. No `.env` file, OpenAI key, cloud account or mobile SDK is required. First build needs internet to download dependencies. Docker Desktop or Docker Engine with Compose is required.

The reviewer database is seeded only when empty and persists in a Docker volume. The sample login is `9999999999` / `demo123`. `DEMO_MODE=true` enables a public sample-shop login and forces payments/messaging to simulated mode; use only fictional data in this reviewer deployment. It is not a production configuration.

**Try without keys:** open **Bolo**, choose **Type instead**, enter `1 kg rice 50 rupees and 1 packet Maggi 40 rupees`, review the two lines and total of Rs 90, then confirm. Explore Customers, Pending and the dashboard. Typed input uses a limited rule parser without an AI key; it is not the multilingual AI experience. The microphone shows a key-not-configured message when no key is set.

**Optional AI:** copy root `.env.example` to `.env`, set `OPENAI_API_KEY`, then run `docker compose up -d`. OpenAI handles both transcription and multilingual understanding. Use HTTPS for microphone access on phones; localhost is suitable for desktop testing. For hosting, set `PUBLIC_BASE_URL` to the hosted URL. `APP_PORT` can override port 3000.

```bash
docker compose ps
docker compose logs --tail=50 app
docker compose down             # keeps saved sample data
```

The Android/iOS source is in `mobile/`; the Compose demo uses its web export without changing the screen design. A native store release is outside this prototype's scope. Real Razorpay/Twilio delivery is not demonstrated by the simulated reviewer deployment.

### Local mobile development

**1. Server**

```bash
cd backend
cp .env.example .env          # add OPENAI_API_KEY (and optionally ANTHROPIC_API_KEY)
npm install
npm run seed                  # optional demo shop: 9999999999 / demo123
npm start                     # → http://<your-computer-ip>:4000
npm test                      # billing and transcription integration tests
```

Set `PUBLIC_BASE_URL` to an address customers' phones can open, such as your LAN IP for testing or an https domain in production. Payment links and receipts use it.

**2. App**

```bash
cd mobile
npm install
EXPO_PUBLIC_API_URL=http://<your-computer-ip>:4000 npx expo start
```

Scan the QR code with **Expo Go** on Android or iPhone. Every native module the app uses (expo-audio, secure-store, speech, haptics, svg) ships inside Expo Go. You can also change the server address on the login screen.

**3. Installable builds** (EAS, no Android Studio or Xcode needed)

```bash
npx eas-cli@latest build -p android --profile preview    # .apk to sideload
npx eas-cli@latest build -p ios --profile preview        # internal iOS build (Apple developer account)
```

Before building, set `EXPO_PUBLIC_API_URL` in `mobile/eas.json`.

## Build the Android APK

The app is already set up to build an installable `.apk`. It's signed for sideloading, and it can talk to a server over plain `http://` on your Wi-Fi.

**Option A – Expo cloud build (easiest, free Expo account)**
```bash
cd mobile
npm install
npx eas-cli@latest login           # create a free account at expo.dev if needed
npx eas-cli@latest build -p android --profile preview
```
- The first time, answer **Yes** to "create a project" and "generate a new Android keystore".
- After about 10–20 minutes you get a link and a QR code. Open it on the phone to download and install the APK.
- You may need to allow "Install unknown apps" for your browser.

**Option B – GitHub Actions (free, no Expo account)**
1. Push this folder to a GitHub repository. The workflow is already in `.github/workflows/android-apk.yml`.
2. Open **Actions → Build Android APK → Run workflow**. You can type your server address there.
3. When it finishes (~15 min), download the **bolokhata-apk** artifact, unzip it and copy `app-release.apk` to the phone.

**Server address:** the APK needs your BoloKhata server, which is the `backend` folder running with your `OPENAI_API_KEY`. On the login screen, tap **Server: … · change** and enter `http://<computer-IP>:4000`, for example `http://192.168.1.10:4000`, with the phone on the same Wi-Fi. To use the app anywhere, host the backend online (any Node host with a disk, e.g. Render, Railway or a small VPS) and enter its `https://` address instead.

## How the voice transcription integration works

1. The app records AAC/m4a with `expo-audio` and stops by itself when the speaker goes quiet (silence detection from input metering), so the shopkeeper's hands stay free.
2. The clip goes to `POST /api/voice/transcribe`. The **OpenAI API key stays on the server** and is never shipped in the app.
3. With `VOICE_PROVIDER=openai`, the server forwards the original m4a/webm recording to `POST https://api.openai.com/v1/audio/transcriptions` using `gpt-transcribe`. It sends the shop's selected languages as `languages[]`, and customer/item names as sanitized `keywords[]`. Customer phone numbers are not included in these hints. Empty language selection enables automatic detection.
4. The transcript goes into the conversation turn (`/api/voice/turn`). OpenAI interprets English, Hindi and Hinglish using a strict function schema, the current draft and pending questions. The billing engine computes totals; the model extracts instructions only.

Set these in `backend/.env`, then restart the backend:

```dotenv
VOICE_PROVIDER=openai
AI_PROVIDER=openai
OPENAI_API_KEY=your-api-key
OPENAI_BILLING_MODEL=gpt-6.2-sol
```

Never set the key in `EXPO_PUBLIC_*`, mobile configuration, or source code. The existing `backend/.gitignore` excludes `.env`. An OpenAI key selects OpenAI understanding by default. Explicit `AI_PROVIDER=claude` or `AI_PROVIDER=rules` retains the older interpreters. OpenAI understanding errors leave the draft unchanged and do not silently switch to the limited rule parser. The browser-only `demo/` retains its browser dictation bridge.

For compatibility, `VOICE_PROVIDER=wispr` uses the original Wispr integration and `WISPR_API_KEY`. If no provider is explicitly set, an OpenAI key selects OpenAI; otherwise the old Wispr behavior is preserved. OpenAI errors do not silently fall back to Wispr.

`backend/test/openai-transcription.test.js` verifies mobile/browser uploads, multilingual hints, billing handoff, key errors, size/format checks and timeouts against a local mock. `backend/test/wispr.test.js` retains coverage of the old provider. Mock tests do not measure real speech-recognition accuracy; evaluate actual shop recordings after configuring the key.

API contract: [OpenAI file transcription guide](https://developers.openai.com/api/docs/guides/speech-to-text).

`npm test` includes mocked structured-understanding tests for separate items, corrections, clarification and provider failures. `npm run test:voice-live` optionally checks actual OpenAI understanding of Hindi, English and Hinglish, including the reported rice/Maggi example. It uses API credits and an in-memory ledger; it never saves bills or changes shop data. Text evaluation does not measure microphone or speech-recognition accuracy.

## Speech → action pipeline

| Step | Where | Notes |
|---|---|---|
| Speech-to-text | OpenAI GPT-Transcribe (or Wispr Flow) | Shop language and keyword hints for mixed-language speech |
| Intent and entity extraction | OpenAI (`OPENAI_API_KEY`) via strict forced function call; optional Claude or limited built-in rules | Draft and pending-question context supports multilingual corrections; prices and quantities must come from the instruction |
| Billing | `services/billing.js` (deterministic, integer paise) | A missing price or quantity becomes a question. So does a single price for quantity > 1 with no "each" or "total" ("₹280 per kg or total for 2 kg?"). Totals that don't match also become a question |
| Confirm / correct | Voice ("dal hatao", "rice 3 kilo karo", "haan") or buttons | Nothing is saved without confirmation |
| Persist + notify | `ledger.js`, `messaging.js`, `payments.js` | Receipt, payment link and reminders |

What the voice turn understands:

- **Bills**: create and correct bills.
- **Payments**: "Ramesh ne 500 diye".
- **Expenses**: "bijli bill 1200 diya", sorted into a category automatically.
- **Questions**: "How much does Ramesh owe?", "aaj ki bikri", "is mahine ka kharcha", "kaun late hai".
- **Customers**: open a profile ("Ramesh ka khata dikhao") or add one ("naya customer Mahesh 98…").

## Accounting rules (no double counting)

- **Sales** are counted once, on the bill date. Walk-in and credit bills both count.
- **Collections** are the money received, counted on the payment date. Collecting an old credit bill raises collections but **never sales**. The dashboard shows this as "Old credit recovered".
- **Outstanding** is the sum of (total − paid) over credit bills.
- A customer-level payment is applied to the oldest bill that is due first. Payments can be partial. Status goes UNPAID → PARTIALLY_PAID → PAID.

## Credit, reminders and payments

- Every credit bill is due **7 days** after it is created (`CREDIT_DAYS`).
- A background job (`node-cron`, every 15 minutes) picks up bills on their 7th day, from 10 AM to 8 PM IST. It sends the customer the amount, the itemised bill and a payment link, and alerts the shopkeeper. While the bill is unpaid it repeats every `REMINDER_REPEAT_HOURS`. Settled bills are never reminded again.
- **Payment gateway**:
  - With Razorpay keys set, BoloKhata creates real Razorpay Payment Links (UPI, cards). It verifies the `payment_link.paid` webhook with an HMAC-SHA256 signature check, and duplicate webhooks are ignored.
  - Without keys, a clearly labelled **SIMULATED** gateway page is used. The simulator signs its callback with the webhook secret and sends it through the **same verification and settlement code**.
- After a payment is verified, both sides are notified and the customer gets an updated receipt (PAID or PARTIALLY PAID).
- **SMS / WhatsApp**:
  - With `TWILIO_*` set, messages go out through Twilio.
  - Without it, they go to a SIMULATED outbox, which you can see under More → Notifications.
  - Customers get messages **only with consent**: a toggle on the customer profile, or a checkbox for walk-in receipts.
- Walk-in UPI: the saved bill shows a **UPI QR** for the shop's UPI ID, with the amount filled in.

## Screens

The app has these screens:

- Login / Register (language picker)
- Dashboard (voice questions, today/week/month, 14-day chart, who owes you)
- **Bolo** (voice billing conversation, hands-free mode, type-instead fallback)
- Customers (voice search) and Customer profile
- Bill detail
- Pending payments
- Transactions
- Expenses (voice entry)
- Notifications (outbox and run reminders)
- Settings

The interface comes in English, Hindi, Kannada and Tamil, and spoken replies use the phone's text-to-speech in the same language.

## Security and privacy

- Passwords are hashed with bcrypt and sessions use JWT. The token is kept in the device keychain or keystore (`expo-secure-store`). Login is rate-limited.
- Every query is scoped by shop. Public receipt and payment pages use unguessable tokens and mask phone numbers.
- OpenAI, Wispr, Claude, Razorpay and Twilio keys live only on the server.
- In production, set `JWT_SECRET` and serve over https.

## API summary

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET/PATCH /api/me` |
| Voice | `POST /api/voice/transcribe` (multipart `audio`), `POST /api/voice/turn` `{transcript, session}`, `POST /api/voice/turn-audio` |
| Bills | `POST /api/bills/preview`, `POST /api/bills`, `GET /api/bills`, `GET /api/bills/:id`, `POST /api/bills/:id/payments`, `POST /api/bills/:id/remind`, `POST /api/bills/:id/resend` |
| Customers | `GET/POST /api/customers`, `GET/PATCH /api/customers/:id`, `POST /api/customers/:id/payments`, `POST /api/customers/:id/payment-link` |
| Money | `GET/POST /api/expenses`, `GET /api/dashboard`, `GET /api/stats?period=`, `GET /api/transactions`, `GET /api/pending` |
| Notifications | `GET /api/notifications`, `POST /api/reminders/run` |
| Public | `GET /r/:token` (receipt), `GET /pay/:token`, `POST /webhooks/razorpay` |
