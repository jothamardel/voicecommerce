# VoiceCommerce

**Farm to city by voice. No apps, no middlemen.**  
*Bridging rural infrastructure & digital literacy gaps — a voice-first agricultural marketplace where farmers list produce, buyers order with locked fixed delivery fees, and drivers get dispatched by phone call.*

Built for the **Twilio Voice AI Hackathon (Track 1: The Voice AI Agent)** with **NestJS**, **Twilio Conversation Relay**, **OpenAI tool calling**, **Prisma (SQLite)**, and **React + Vite + Tailwind CSS v4**.

---

## Hub-and-Spoke Architecture

VoiceCommerce connects smallholder farmers in Plateau State, Nigeria (Bokkos, Jos South, Barkin Ladi) to city buyers through a single operational hub — **VoiceCommerce Center, Jos** — with **pre-calculated fixed delivery rate cards**.

```mermaid
flowchart LR
    subgraph Voice["Voice Channels"]
        F["Rural Farmer<br/>(Feature Phone)"]
        B["City Buyer<br/>(Phone or Web)"]
        D["Route Driver<br/>(Feature Phone)"]
    end

    subgraph Telephony["Telephony Layer"]
        TW["Twilio US Number<br/>Conversation Relay<br/>(/twiml + wss /ws)"]
        SIP["Future Local Expansion<br/>Nigerian SIP-to-PSTN Gateway<br/>(MTN / Airtel / 9mobile Trunk)"]
    end

    subgraph Core["VoiceCommerce Backend (NestJS + Prisma SQLite)"]
        AG["Voice Agent (/ws)<br/>OpenAI gpt-4o-mini + 7 Tools"]
        API["REST API (/api/*)<br/>Atomic Stock + Fixed Fee Lock"]
        DB[("SQLite DB<br/>Routes · Drivers · Listings<br/>Orders · EventLog")]
    end

    subgraph Ops["Physical Hub & Mission Control"]
        HUB["VoiceCommerce Center, Jos<br/>Manual QA Gate → Auto-Dispatch"]
        UI["React Mission-Control UI<br/>Marketplace + Hub Ops + Voice Sim"]
    end

    F <-->|"Inbound list / Outbound prep & stock check"| TW
    B <-->|"Inbound voice order"| TW
    D <-->|"Outbound fixed-fee dispatch"| TW
    SIP -.->|"Drop-in SIP Trunking (Phase 2)"| TW

    TW <-->|"TwiML XML + WS JSON"| AG
    AG <--> API
    API <--> DB
    UI <-->|"1.5s poll + /ws simulator"| API
    UI <-->|"Pass QA & Dispatch"| HUB
    HUB -->|"Auto-fires outbound call"| TW
```

### Order State Machine

```text
1. PENDING_FARMER_PREP   (Order placed with locked subtotal + fixed hub-to-park fee)
          │
          ▼  [Outbound Call: mode=farmer_prep → confirm_farmer_prep()]
2. EN_ROUTE_TO_HUB       (Farmer verbally confirmed prep & Jos Hub drop-off window)
          │
          ▼  [Hub Ops clicks "Pass QA & Dispatch Driver" → auto-dials route driver]
3. QA_VERIFIED           (Quality approved; outbound mode=dispatch call in flight)
          │
          ▼  [Driver verbally accepts fixed fee → assign_driver()]
4. DRIVER_ASSIGNED       (Driver locked; simulated SMS sent to buyer & farmer)
```

---

## Features

- **Twilio Conversation Relay (`/twiml` + `/ws`)**: Raw `ws` WebSocket server attached directly to NestJS's HTTP server (no Socket.IO mismatch). Handles `setup`, `prompt`, `interrupt`, and `dtmf` events with optional `X-Twilio-Signature` validation when `TWILIO_AUTH_TOKEN` is set.
- **7 Prisma-Backed LLM Tools**: `create_listing`, `search_listings`, `get_delivery_routes`, `place_order`, `confirm_farmer_prep`, `assign_driver`, and `update_listing`.
- **Simulation Mode & In-Browser Voice Simulator**: Runs cleanly without Twilio or OpenAI keys. Outbound triggers log simulated calls and launch a docked **Voice Agent Simulator** that speaks the exact same ConversationRelay JSON protocol over `/ws` (backed by OpenAI when `OPENAI_API_KEY` is set, or a deterministic offline agent fallback when unset).
- **Two Views, Zero Reloads**:
  - **Marketplace View**: Live harvest listings with data-backed `Verified Hub Supplier` badges, native `<dialog>` Upfront Price Lock modal (`Produce Subtotal + Fixed Hub-to-Park Fee = Locked Total`), and a 4-node **Live Route Progress Rail** with amber pulse states during active calls.
  - **Hub Ops Console**: Shift telemetry strip, order queue cards with ticking SLA timers, **Call Farmer** + manual **Mark Farmer Confirmed** backup, **Pass QA & Dispatch Driver**, one-click **Check Stock**, and a sticky dark-canopy **Live Call & Tool Telemetry Feed**.

---

## Local Setup

### Prerequisites

- Node.js `>= 20.9`
- npm `>= 10`

### 1. Install & Configure

```bash
cp .env.example .env
npm install
```

Set `DATABASE_URL="file:./dev.db"` (default in `.env.example`). Add `OPENAI_API_KEY` and your Twilio credentials when ready for live calls, or leave them blank to run in **Simulation Mode**.

### 2. Initialize & Seed SQLite

```bash
npm run db:setup
```

This pushes `prisma/schema.prisma` and seeds:
- 4 fixed-fee routes from **VoiceCommerce Center, Jos** (Terminus Park `₦2,500`, Rayfield `₦3,000`, Bukuru Park `₦3,500`, Abuja Utako Park `₦18,000`)
- 4 route drivers
- 3 Plateau State listings (Maize in Bokkos, Tomatoes in Jos South, Irish Potatoes in Barkin Ladi)
- 2 sample orders showing `DRIVER_ASSIGNED` and `EN_ROUTE_TO_HUB`

### 3. Run in Development

```bash
npm run dev
```

- Backend (NestJS + `/twiml` + `/ws`): `http://localhost:3000`
- Frontend (Vite dev server proxying `/api`, `/twiml`, `/ws`): `http://localhost:5173`

### 4. Production Build (Single-Port Deployment)

```bash
npm run build
npm start
```

NestJS serves the compiled React frontend from `dist/public` on `$PORT` (default `3000`).

---

## Testing with Twilio Conversation Relay

### 1. Expose Localhost over HTTPS

```bash
ngrok http 3000
```

Set `PUBLIC_BASE_URL=https://<your-ngrok-domain>.ngrok-free.app` in `.env`, plus:

```env
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
TWILIO_PHONE_NUMBER=+1XXXXXXXXXX
DEMO_TARGET_PHONE=+1XXXXXXXXXX   # Your handset for outbound demo calls
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-4o-mini
```

Re-seed if you changed `DEMO_TARGET_PHONE` so seeded farmers and drivers use your test phone:

```bash
npm run db:seed
```

### 2. Configure Your Twilio Phone Number

In the **Twilio Console → Phone Numbers → Manage → Active Numbers → [Your Number]**:
- **Voice Configuration → A call comes in**: Webhook
- **URL**: `https://<your-public-host>/twiml?mode=inbound`
- **HTTP Method**: `POST` (both `GET` and `POST` are supported)

> **Security Note:** When `TWILIO_AUTH_TOKEN` is set, `/twiml` and `/twiml/status` enforce `X-Twilio-Signature` validation automatically. Set `TWILIO_VALIDATE_SIGNATURE=false` only for local curl debugging.

### 3. End-to-End Demo Script

1. **Inbound Farmer or Buyer Call**: Dial your Twilio number (or click **Call Voice Agent (Simulator)** in the UI) to list produce or place an order by voice.
2. **Web Order with Locked Price**: On **Marketplace View**, click **Order & Lock Fee** on any listing, choose a fixed route (e.g. `Rayfield, Jos · ₦3,000`), and lock the order (`PENDING_FARMER_PREP`).
3. **Farmer Prep Call**: Switch to **Hub Ops Console** and click **Call Farmer**. Confirm a drop-off window (e.g. *"Today by 3pm"*). Status flips to `EN_ROUTE_TO_HUB` and the Route Progress Rail advances.
4. **Pass QA & Auto-Dispatch**: Click **Pass QA & Dispatch Driver**. Status flips to `QA_VERIFIED` and immediately dials the route driver stating the fixed delivery fee. Accept the trip to lock `DRIVER_ASSIGNED` and emit simulated buyer + farmer SMS confirmations.
5. **Stock Check**: Click **Check Stock** on any inventory row to verify stock and price by phone.

---

## Deploying to Railway (Single Service)

1. Push this repository to GitHub and create a **New Project → Deploy from GitHub Repo** on Railway.
2. Add a **Persistent Volume** mounted at `/data` and set:
   ```env
   DATABASE_URL=file:/data/voicecommerce.db
   ```
   *(Without a volume, SQLite resets on redeploy — which is fine for stateless hackathon demos since the server auto-seeds an empty database on boot.)*
3. Configure Railway build & start commands:
   - **Build Command**: `npm install && npm run build`
   - **Start Command**: `npm start`
4. Set environment variables in Railway (`PUBLIC_BASE_URL=https://<your-app>.up.railway.app`, `TWILIO_*`, `OPENAI_API_KEY`, `DEMO_TARGET_PHONE`).
5. Point your Twilio phone number's inbound Voice webhook to `https://<your-app>.up.railway.app/twiml?mode=inbound`.

---

## License

[MIT](./LICENSE)

