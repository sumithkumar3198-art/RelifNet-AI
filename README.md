# ReliefNet AI

**Every Second Matters. Every Request Counts.**

ReliefNet AI is a decision-support disaster response and intelligent resource coordination platform built for Smart India Hackathon demonstration. It connects citizens, emergency responders, NGOs, and government authorities across natural disasters including floods, cyclones, earthquakes, landslides, and wildfires.

> **Decision-Support Notice:** AI classifications, priority recommendations, duplicate flags, and resource suggestions never automatically dispatch emergency services or replace authorised human responders.

## Architecture

- **Frontend:** React 19, Vite, TypeScript, Tailwind CSS v4, Framer Motion, Lucide React, Recharts, Leaflet + OpenStreetMap
- **Backend:** Express.js (`server.ts`), WebSockets (`ws` on `/ws`), Zod input validation, scrypt password hashing, HS256 JWT authentication with RBAC, sliding-window rate limiting, audit logging
- **AI Engine:** Server-side `@google/genai` Interactions API (`gemini-helium`) with transparent local multilingual NLP fallback (`English`, `Hindi`, `Telugu`) when `GEMINI_API_KEY` is absent or Demonstration Mode is active
- **Data Store:** Persistent relational-structured store (`data/reliefnet-store.json`) with atomic writes containing `users`, `incidents`, `resources`, `assignments`, `incidentHistory`, `duplicateReports`, `reliefCenters`, `affectedZones`, `disasterAlerts`, and `auditLogs`

## Local Setup

```bash
npm install
cp .env.example .env
# Optionally set GEMINI_API_KEY on the server; DEMO_MODE runs without external keys
npm run dev
```

Open `http://localhost:3000`.

## Demonstration Role Accounts

All pre-seeded demo accounts are fictional and use the demo passcode `ReliefDemo@2026`:

- **Citizen:** `ananya.citizen@reliefnet.demo`
- **Emergency Responder:** `ravi.responder@reliefnet.demo`
- **NGO / Relief Org:** `meera.ngo@reliefnet.demo`
- **Administrator:** `vikram.admin@reliefnet.demo`

## Key Scripts

- `npm run dev` — Starts Express + WebSocket + Vite dev server on port 3000
- `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`)
- `npm run build` — Produces the production client bundle in `dist/`
