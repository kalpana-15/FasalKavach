# FasalKavach (फसलकवच)

**Hyperlocal Microclimate Frost (*Pala*) & Late Blight Early-Warning System for Smallholder Winter Farmers**

Built for **AWS Winter Hacks**, **FasalKavach** delivers pre-sunset (**4:00 PM IST**) risk warnings and next-morning (**7:00 AM IST**) calibration feedback in **Hindi, Bhojpuri, Maithili, and English** — combining realistic neural voice advisories, consolidated SMS digests, multimodal leaf triage, and a voice-first crop advisory chat inside an installable Progressive Web App (PWA).

- **Live Web App (AWS Amplify):** https://fasalkavach.amplify.app
- **Admin Console:** https://fasalkavach.amplify.app/?admin
- **Backend API (AWS API Gateway, `ap-south-1`):** `https://qkisf0b2x3.execute-api.ap-south-1.amazonaws.com`

---

## Why FasalKavach?

Smallholder farmers growing **Potato, Mustard, Tomato, and Peas** across North India (Bihar, UP, and surrounding belts) often lose crops overnight to **radiative frost (*pala*)** and **late blight**. Generic district-level weather apps arrive too late, assume English literacy, and ignore village-level microclimates.

**FasalKavach solves this with a closed-loop daily pipeline:**
1. **4:00 PM IST Automated Evaluation:** EventBridge wakes AWS Lambda to score every registered plot using hourly forecasts + the village cluster's calibrated temperature offset (`delta_local`).
2. **Pre-Sunset Actionable Alerts:** Farmers receive consolidated SMS digests and realistic voice notes in their chosen language **before dark**, so they can act in time (e.g., light evening irrigation before 7 PM).
3. **7:00 AM IST Ground-Truth Loop:** One tap (*Frost Seen* / *Crop Safe*) updates `delta_local` per village cluster to continuously sharpen tomorrow's forecast and reduce false-positive fatigue.

---

## Key Features

### Three Role-Based Dashboards (OTP + JWT RBAC)
- **Farmer Dashboard:** Live plot risk card, natural voice advisory player (**Listen** button via `/api/tts`), preparedness checklist, **Fasal Salah** voice/text chat, **Leaf Photo Check**, **Profile & Settings** with **Edit Plot** & **Delete Plot**, and offline-ready PWA caching.
- **Sarpanch (Community Leader) Dashboard:** Multi-farmer village oversight, quick farmer registration, 6-digit OTP verification, **Edit / Delete** on every farmer plot card, broadcast preview, and village summary alerts.
- **Admin Console (`/?admin`):** Interactive **Risk Map** with cluster offset controls, **4:00 PM Weather Simulator**, searchable/filterable/sortable **Farmers** directory (filter by District, Crop, Language, Risk), consolidated phone digest preview, and **Edit / Delete Plot** from both the map strip and directory table.

### Regional Voice, AI & Multimodal Capabilities
- **4 Languages:** Hindi (`हिंदी`), Bhojpuri (`भोजपुरी`), Maithili (`मैथिली`), and English.
- **On-Demand Neural Voice (`POST /api/tts`):** Realistic human-sounding speech generated via **Google Gemini TTS** (native regional accent prompts) → **Microsoft Edge Neural TTS** (`hi-IN-SwaraNeural` / `en-IN-NeerjaNeural`) → **gTTS** fallback, with in-memory & client-side caching.
- **Voice-Enabled Fasal Salah Chat (`POST /api/chat`, `POST /api/chat-audio`):** Accepts base64-encoded recorded audio from mobile/desktop browsers for regional voice Q&A without multipart corruption.
- **Multimodal Leaf Photo Check (`POST /api/leaf-triage`):** Client-side image compression (`<= 1024px` JPEG) analyzed by Gemini Vision to return real observed symptoms and regional audio guidance — safely returning `UNRECOGNIZED` for non-leaf images instead of false positives.
- **Real SMS OTP & Alerts:** Supports **TextBee** Android SIM SMS gateway (zero DLT setup on free tier) with automatic fallback to Twilio, Telegram, or Amazon SNS, and strict production OTP handling (`OTP_FALLBACK_ECHO=false`).

---

## Architecture & Tech Stack (`ap-south-1` Mumbai)

| Layer | Service / Technology | Purpose |
|---|---|---|
| **Frontend PWA** | React 18, Vite, Tailwind CSS, Leaflet, Lucide | Mobile-first shared-phone PWA hosted on **AWS Amplify** over HTTPS |
| **API Layer** | Amazon API Gateway (HTTP API v2) | REST routes for `/api/plots`, `/api/auth/*`, `/api/evaluate`, `/api/feedback`, `/api/tts`, `/api/chat*`, `/api/leaf-triage`, and `/a/{plot_id}` short audio links |
| **Compute** | AWS Lambda (Python 3.12) via AWS SAM | Microclimate risk engine, auth/RBAC, AI routing, TTS synthesis, alert dispatch |
| **Scheduler** | Amazon EventBridge (`cron(30 10 * * ? *)`) | Automated daily **4:00 PM IST** risk evaluation batch |
| **Database** | Amazon DynamoDB (6 tables) | `Plots` (with `phone-index`), `RiskLogs`, `ClusterOffsets`, `Users`, `Otps`, `Feedback` |
| **Object Storage** | Amazon S3 (`fasalkavach-voice-kalpana-2026`) | Caches generated advisory audio files (`advisories/cache-v2/`) for instant low-cost replay |
| **AI & Vision** | Google Gemini API (Flash auto-discovery) / Amazon Bedrock | Regional advisory generation, Fasal Salah chat, leaf image triage, voice transcription |
| **Voice TTS** | Gemini TTS / Edge Neural TTS / BHASHINI / Polly / gTTS | Natural-sounding regional voice playback & cached alert audio |
| **SMS Delivery** | TextBee Android SIM Gateway / Twilio / Telegram / Amazon SNS | Real OTP verification & consolidated household/village SMS digests |
| **Weather & Geo** | Open-Meteo API + Postal PIN + Nominatim + `blockCentroids.json` | Hourly temperature, dew point, humidity, wind, cloud cover & rural PIN fallback |

---

## Agronomic Risk Engine & Edge Cases

1. **Radiative Frost (*Pala*) Scoring:** Evaluates overnight cooling windows (`12:00 AM – 5:00 AM IST`), applying the cluster's calibrated `delta_local` offset against dew-point depression, adjusted minimum temperature, wind speed, and cloud cover.
2. **Late Blight Watch:** Tracks consecutive high-humidity (`RH >= 90%`) hours in the fungal-friendly temperature band (`8°C – 18°C`).
3. **Frost + Blight Conflict Resolution:** Prioritizes `CRITICAL_FROST` mitigation (evening light irrigation before 7 PM) while adding a morning caution against urea/excess spraying.
4. **Shared-Phone Alert Grouping:** Consolidates multiple plots registered under one household or village phone number into a single SMS digest plus a 1-tap WhatsApp broadcast link.
5. **Unmapped Rural PIN Fallback:** Falls back to `blockCentroids.json` with an interactive drag-and-drop map pin during plot registration.
6. **Alert-Fatigue Calibration:** Updates `delta_local` after repeated `"Crop Safe"` ground-truth reports from farmers.
7. **Full Plot CRUD with RBAC:** Supports **Create, Read, Update (`PUT`/`PATCH`), and Delete (`DELETE /api/plots/{plot_id}`)** across Farmer, Sarpanch, and Admin roles with proper authorization checks.

---

## Monorepo Structure

```text
FasalKavach/
├── README.md
├── backend/
│   ├── template.yaml               # AWS SAM infrastructure (Lambda, API Gateway, DynamoDB, S3, EventBridge)
│   ├── api_handler.py              # Unified HTTP API Lambda router
│   ├── local_server.py             # Local HTTP API bridge for offline/dev testing
│   ├── evaluate_frost_risk.py      # Risk engine, 4 PM batch, plot CRUD (create/update/delete)
│   ├── send_voice_alert.py         # Advisory generation, S3 caching, SMS & voice dispatch
│   ├── ai_providers.py             # Gemini AI/Vision/TTS, Edge Neural TTS, gTTS, TextBee/Twilio/Telegram
│   ├── chat_advisor.py             # Fasal Salah text & audio chat
│   ├── analyze_leaf_photo.py       # Multimodal leaf disease triage
│   ├── log_farmer_feedback.py      # 7 AM ground-truth calibration loop (delta_local)
│   ├── auth.py                     # 3-role OTP authentication, JWT, RBAC scoping
│   ├── seed_data.py                # Seeds sample plots and accounts
│   ├── requirements.txt
│   └── tests/
│       └── test_backend.py         # Pytest suite (10 passing tests)
└── frontend/
    ├── index.html
    ├── package.json
    ├── vite.config.js
    ├── public/
    │   └── sw.js                   # Service worker (offline shell & tile caching)
    └── src/
        ├── App.jsx                 # App state, routing & ChunkErrorBoundary
        ├── services/api.js         # API client with offline local fallback
        ├── utils/
        │   ├── audioPlayer.js      # Pre-generated URL -> /api/tts neural audio -> Web Speech fallback
        │   ├── routing.js          # Clean paths + /?admin, /?login, /?register shortcuts
        │   └── plotScope.js        # Role-based plot scoping helpers
        ├── data/
        │   ├── mockPlots.js
        │   └── blockCentroids.json
        └── components/
            ├── EditPlotModal.jsx           # Shared Edit & 2-step Delete modal
            ├── LeafTriageModal.jsx         # Camera/upload leaf check + audio output
            ├── RiskMap.jsx                 # Interactive Leaflet village risk map
            ├── WeatherSimulator.jsx        # 4:00 PM evaluation simulator
            ├── admin/AdminConsole.jsx      # Admin dashboard + searchable Farmers directory
            ├── sarpanch/SarpanchDashboard.jsx
            ├── farmer/FarmerDashboard.jsx
            ├── farmer/FasalSalahChat.jsx
            └── onboarding/
                ├── SplashScreen.jsx
                ├── FarmerAccessScreen.jsx
                ├── FarmerRegisterFlow.jsx
                ├── SarpanchRegisterFlow.jsx
                └── PhoneLoginScreen.jsx
```

---

## Local Development & Testing

### 1. Backend Tests & Local Server
```powershell
cd backend
pip install -r requirements.txt
python -m pytest -v
python local_server.py
```

### 2. Frontend PWA
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` (or `/?admin`, `/?login`, `/?register`).

Production build check:
```powershell
cd frontend
npm run build
```

---

## Deployment

### Backend (AWS SAM — `ap-south-1`)
```powershell
cd backend
sam build
sam deploy
```
Configure secrets/keys via SAM parameters (never commit keys to Git): `GeminiApiKey`, `TextbeeApiKey`, `TextbeeDeviceId`, `JwtSecret`, `VoiceBucketName`, `PublicAudioBaseUrl`, `SendSafeDailySms`, and `OtpFallbackEcho="false"`.

### Frontend (AWS Amplify Hosting)
Connected directly to the repository with root directory `frontend`. Configure these environment variables in Amplify:
- `VITE_API_BASE_URL` = your API Gateway endpoint
- `VITE_MOCK_AWS` = `false`
- `VITE_APP_NAME` = `FasalKavach`
