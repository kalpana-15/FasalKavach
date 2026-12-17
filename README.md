# FasalKavach (फसलकवच)
**Hyperlocal Microclimate Frost (*Pala*) & Late Blight Early-Warning System for Smallholder Winter Farmers**

Built for **AWS Winter Hacks** — translating hyperlocal coordinate-level weather telemetry into pre-sunset (4:00 PM IST) vernacular voice notes (Amazon Polly `Kajal`) and low-bandwidth SMS alerts (Amazon SNS) for potato, mustard, tomato, and pea farmers across North India (Bihar & UP).

---

## Architecture & AWS Tech Stack (`ap-south-1` Mumbai)

| Layer | Service / Technology | Purpose |
|---|---|---|
| **Frontend Dashboard** | React 18 + Vite + Tailwind CSS + Lucide + Leaflet | High-contrast village risk map, telemetry split card, 4:00 PM Weather Simulator, Calibration Log, Leaf Triage |
| **Compute & API** | AWS Lambda (Python 3.12) + API Gateway / Function URLs | Microclimate scoring, Bedrock translation, Polly synthesis, ground-truth calibration |
| **Scheduler** | Amazon EventBridge | Daily automated evaluation at 4:00 PM IST (`10:30 UTC`) |
| **Weather & Geo** | Open-Meteo Forecast API + India Postal PIN + Nominatim + `blockCentroids.json` | Hourly `temperature_2m`, `dew_point_2m`, `relative_humidity_2m`, `wind_speed_10m`, `cloud_cover` |
| **Generative AI** | Amazon Bedrock (`apac.amazon.nova-lite-v1:0` / `global.anthropic.claude-haiku-4-5-20251001-v1:0`) | Dual-output Hindi/Bhojpuri/Maithili advisory (`display_text` + phonetic `polly_script`) & Bedrock Vision leaf triage |
| **Voice & Storage** | Amazon Polly (`Kajal`, Neural `hi-IN`) + Amazon S3 (`fasalkavach-voice-advisories`) | 22.05kHz MP3 voice advisories with `<break time="400ms"/>` SSML pacing |
| **Database & Alerts** | Amazon DynamoDB + Amazon SNS | `FasalKavach_Plots`, `FasalKavach_RiskLogs`, `FasalKavach_ClusterOffsets` + Transactional SMS (`FASALKAVACH` / `फसलकवच`) |

---

## Monorepo Structure

```text
FasalKavach/
├── README.md
├── .gitignore
├── frontend/
│   ├── package.json
│   ├── .env.example
│   ├── index.html
│   └── src/
│       ├── App.jsx
│       ├── services/api.js
│       ├── data/
│       │   ├── mockPlots.js
│       │   └── blockCentroids.json
│       └── components/
│           ├── RiskMap.jsx
│           ├── PlotTelemetryCard.jsx
│           ├── OnboardingForm.jsx
│           ├── WeatherSimulator.jsx
│           ├── CalibrationLog.jsx
│           └── LeafTriageModal.jsx
└── backend/
    ├── requirements.txt
    ├── dynamodb_schemas.json
    ├── seed_data.py
    ├── evaluate_frost_risk.py
    ├── send_voice_alert.py
    ├── log_farmer_feedback.py
    ├── analyze_leaf_photo.py
    └── local_server.py
```

---

## Agronomic Risk Engine & Edge Cases Implemented

1. **Radiative Frost (*Pala*) Model**: Evaluates peak cooling hours (`12:00 AM – 5:00 AM IST`), applying the village cluster calibration offset (`delta_local`) and checking Dew-Point Depression ($\Delta T = T_{min} - T_d \le 2.5^\circ\text{C}$), adjusted $T_{min} \le 4^\circ\text{C}$, wind $< 5\text{ km/h}$, and cloud cover $< 30\%$.
2. **Late Blight Model**: Tracks consecutive overnight/morning hours with $\text{RH} \ge 90\%$ and $8^\circ\text{C} \le T \le 18^\circ\text{C}$.
3. **Frost + Blight Same-Night Conflict**: Prioritizes `CRITICAL_FROST` first (evening light irrigation before 7 PM) while appending a morning caution against urea/excess spraying.
4. **Shared Household / Village Phone Grouping**: Groups 4:00 PM IST alerts by `phone_number` into one consolidated digest SMS per household plus a 1-tap `wa.me` WhatsApp volunteer broadcast link.
5. **Unmapped Rural PIN Fallback**: Falls back to `blockCentroids.json` when Postal PIN / Nominatim lookups fail and allows interactive map pin adjustment.
6. **False-Positive Alert Fatigue**: `log_farmer_feedback.py` adjusts `delta_local` per village cluster after repeated `"Crop Safe"` reports.
7. **Dialect Readability vs. Polly Pronunciation**: Bedrock generates both natural `display_text` (Hindi / Bhojpuri / Maithili) and phonetic Devanagari `polly_script` with `<break time="400ms"/>` SSML pauses.

---

## Running Locally (`MOCK_AWS=true`)

### 1. Test the Backend Engine & Optional Local API Bridge
```bash
cd FasalKavach/backend
pip install -r requirements.txt
python evaluate_frost_risk.py
```

To run the local HTTP API server (optional — frontend also works standalone with built-in mock fallback):
```bash
python local_server.py
```

### 2. Run the Frontend Dashboard
```bash
cd FasalKavach/frontend
npm install
npm run dev
```
Open the Vite URL (default `http://localhost:5173`).

---

## Switching to Live AWS (`ap-south-1`)

Set the environment variables below before deploying to AWS Lambda or running locally with AWS credentials configured:

```bash
export MOCK_AWS=false
export AWS_REGION=ap-south-1
export S3_VOICE_BUCKET=fasalkavach-voice-advisories
export BEDROCK_MODEL_ID=apac.amazon.nova-lite-v1:0
```

Create the DynamoDB tables from `backend/dynamodb_schemas.json` and run `python backend/seed_data.py` with `MOCK_AWS=false` to populate sample plots.
