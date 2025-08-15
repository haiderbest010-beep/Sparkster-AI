# Sparkster AI — Online Hosted

Self-hosted assistant + builder. Deploy to Render/Railway in minutes, then point your GoDaddy domain.

## 1) Deploy
### Render
- Create new **Web Service** from this folder.
- Build Command: `npm install`
- Start Command: `node server.js`
- Add Environment Variables:
  - `API_BASE=https://api.openai.com/v1`
  - `OPENAI_API_KEY=sk-...`
  - `MODEL=gpt-4o-mini` (or another compatible)
- Deploy → you’ll get a URL like `https://sparkster-ai.onrender.com`.

### Railway
- Create **New Project** → **Deploy from repo/zip**.
- Add env vars same as above.
- Deploy → get a URL like `https://sparkster-ai.up.railway.app`.

## 2) Connect GoDaddy Domain
1. In GoDaddy DNS, create a **CNAME** record for `www` → your Render/Railway hostname (e.g., `sparkster-ai.onrender.com`).
2. For the root (`@`), either:
   - Use **ALIAS/ANAME** to the same hostname (if your DNS supports it), **or**
   - Forward root to `https://www.yourdomain.com` using GoDaddy’s forwarding.
3. Enable HTTPS on your host (Render/Railway auto-provisions certificates once DNS is pointed).

## 3) Run locally (optional)
```bash
npm install
# copy .env.example to .env and fill values
node server.js
# open http://localhost:3000
```

Features:
- Streaming chat, image generation, file upload analysis
- Built-in app scaffolder
- Answers “who created you?” as: Haider Nadeem
- Basic rate limiting + safety policy
