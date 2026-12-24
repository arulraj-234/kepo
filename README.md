# Kepo Music Player

Clean consumer music streaming platform built with FastAPI (`v2/api`), React + Vite (`v2/web`), a Mumbai-hosted JioSaavn catalog microservice (`jiosaavn-api`), and a pure consumer Android wrapper (`android/`).

## Structure

- `v2/api/` — FastAPI backend (`/v2/auth`, `/v2/catalog`, `/v2/library`, `/v2/playback`, and general `/api/admin/*` endpoints).
- `v2/web/` — Vite + React web app (`http://localhost:5173`) with listener experience and General Admin (`/admin`: Overview, Users, Songs, Issues, Roadmap).
- `android/` — Consumer Android project (`com.kepo.player`, core audio permissions only).
- `jiosaavn-api/` — Catalog resolver microservice deployed on Vercel (`bom1`).

## Local Development

```powershell
# API (port 8000)
cd v2\api
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000

# Web (port 5173)
cd v2\web
npm install
npm run dev
```

## Admin Console

- Live: `https://kepo-kappa.vercel.app/admin`
- Local: `http://localhost:5173/admin`
- Modules: **Overview**, **Users**, **Songs**, **Issues**, **Roadmap**
