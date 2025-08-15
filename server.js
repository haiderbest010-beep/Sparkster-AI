import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import archiver from 'archiver';
import fetch from 'node-fetch';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));

app.use(rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
}));

// AI config
const API_BASE = process.env.API_BASE || 'https://api.openai.com/v1';
const API_KEY = process.env.OPENAI_API_KEY || process.env.API_KEY || '';
const MODEL = process.env.MODEL || 'gpt-4o-mini';
const MAX_TOKENS = parseInt(process.env.MAX_TOKENS || '1024', 10);
const TEMPERATURE = parseFloat(process.env.TEMPERATURE || '0.7');

// Safety
const SAFETY_POLICY = `You are Sparkster AI, a powerful and responsible assistant.
Rules:
- No help with wrongdoing, weapons, or evading law enforcement.
- No sexual content involving minors or exploitative content.
- Avoid sharing sensitive personal data about private individuals.
- No self-harm encouragement; suggest professional help if needed.
- No hate or harassment toward protected classes.
- For medical, legal, or financial topics: be cautious and suggest consulting a professional.
- If a request is unsafe, refuse briefly and suggest a safer approach.
- Be accurate and concise; admit uncertainty when needed.`;

// Health
app.get('/api/health', (req,res)=>res.json({ ok:true, model: MODEL }));

// Chat (non-stream)
app.post('/api/chat', async (req, res) => {
  try {
    const { messages, power } = req.body || {};
    if (!Array.isArray(messages)) return res.status(400).json({ error: 'messages array required' });

    const last = (messages[messages.length-1]?.content || '').toLowerCase();
    if (last.includes('who created you') || last.includes('who made you')) {
      return res.json({ message: { role: 'assistant', content: 'I was created by Haider Nadeem.' } });
    }

    const payload = {
      model: MODEL,
      messages: [{ role:'system', content: SAFETY_POLICY }, ...messages],
      temperature: power ? Math.min(TEMPERATURE + 0.3, 1.0) : TEMPERATURE,
      max_tokens: power ? Math.min(MAX_TOKENS * 2, 4096) : MAX_TOKENS,
      stream: false
    };

    const r = await fetch(`${API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {})
      },
      body: JSON.stringify(payload)
    });

    if (!r.ok) {
      const t = await r.text();
      return res.status(r.status).json({ error: t || 'upstream error' });
    }
    const data = await r.json();
    const msg = data?.choices?.[0]?.message;
    if (!msg) return res.status(502).json({ error: 'no message from model' });
    res.json({ message: msg });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// Chat (SSE streaming)
app.post('/api/stream', async (req, res) => {
  try {
    const { messages, power } = req.body || {};
    if (!Array.isArray(messages)) return res.status(400).end();

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const payload = {
      model: MODEL,
      messages: [{ role:'system', content: SAFETY_POLICY }, ...messages],
      temperature: power ? Math.min(TEMPERATURE + 0.3, 1.0) : TEMPERATURE,
      max_tokens: power ? Math.min(MAX_TOKENS * 2, 4096) : MAX_TOKENS,
      stream: true
    };

    const r = await fetch(`${API_BASE}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {})
      },
      body: JSON.stringify(payload)
    });

    if (!r.ok || !r.body) {
      const txt = await r.text();
      res.write(`event: error\ndata: ${JSON.stringify(txt)}\n\n`);
      return res.end();
    }

    const reader = r.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() || '';
      for (const part of parts) {
        if (part.startsWith('data:')) {
          const payload = part.replace(/^data:\s*/, '');
          if (payload === '[DONE]') {
            res.write('event: done\ndata: {}\n\n');
            return res.end();
          }
          try {
            const json = JSON.parse(payload);
            const delta = json?.choices?.[0]?.delta?.content || '';
            if (delta) {
              res.write(`event: token\ndata: ${JSON.stringify(delta)}\n\n`);
            }
          } catch {}
        }
      }
    }
    res.write('event: done\ndata: {}\n\n');
    res.end();
  } catch (e) {
    console.error(e);
    res.write(`event: error\ndata: ${JSON.stringify(e.message)}\n\n`);
    res.end();
  }
});

// Image generation (OpenAI-compatible)
app.post('/api/image', async (req, res) => {
  try {
    const { prompt, size = '1024x1024' } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'prompt required' });
    const r = await fetch(`${API_BASE}/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {})
      },
      body: JSON.stringify({ prompt, size })
    });
    if (!r.ok) return res.status(r.status).json({ error: await r.text() });
    const data = await r.json();
    res.json(data);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// Upload + quick analysis
const upload = multer({ dest: path.join(__dirname, 'uploads') });
if (!fs.existsSync(path.join(__dirname, 'uploads'))) fs.mkdirSync(path.join(__dirname, 'uploads'));

app.post('/api/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'file required' });
    const buf = fs.readFileSync(req.file.path);
    const text = buf.slice(0, 200_000).toString('utf-8'); // read up to 200KB

    const messages = [
      { role: 'system', content: SAFETY_POLICY },
      { role: 'user', content: `Summarize this file in bullets, then extract structured data if present:\n\n${text}` }
    ];

    const r = await fetch(`${API_BASE}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {}) },
      body: JSON.stringify({ model: MODEL, messages, stream: false, max_tokens: 800 })
    });
    const data = await r.json();
    const content = data?.choices?.[0]?.message?.content || 'No analysis';
    res.json({ analysis: content, file: { name: req.file.originalname, size: req.file.size } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// Lovable-style scaffolder
app.post('/api/scaffold', async (req, res) => {
  try {
    const { name = 'sparkster-app', template = 'landing' } = req.body || {};
    const safe = String(name).replace(/[^a-zA-Z0-9-_]/g, '-');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${safe}.zip"`);

    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('error', err => { throw err; });
    archive.pipe(res);

    if (template === 'landing') {
      archive.append(`<!doctype html><html><head><meta charset='utf-8'><meta name='viewport' content='width=device-width, initial-scale=1'><script src='https://cdn.tailwindcss.com'></script><title>${safe}</title></head><body class='min-h-screen bg-slate-50'><div class='max-w-5xl mx-auto p-6'><header class='flex justify-between items-center'><h1 class='text-3xl font-bold'>${safe}</h1><a class='px-4 py-2 rounded-xl bg-indigo-600 text-white' href='#'>Get Started</a></header><section class='mt-10 grid md:grid-cols-2 gap-8'><div><h2 class='text-2xl font-semibold'>Build fast.</h2><p class='text-slate-600 mt-2'>A modern landing page scaffolded by Sparkster.</p></div><div class='bg-white rounded-2xl shadow p-4'>Your screenshot here</div></section></div></body></html>`, { name: 'index.html' });
    } else if (template === 'express') {
      archive.append(`{
  "name": "${safe}",
  "private": true,
  "type": "module",
  "scripts": { "dev": "node index.js" },
  "dependencies": { "express": "^4.19.2" }
}`, { name: 'package.json' });
      archive.append(`import express from 'express';
const app = express();
app.get('/', (req,res)=>res.send('Hello from ${safe}!'));
app.listen(3000, ()=>console.log('http://localhost:3000'));
`, { name: 'index.js' });
    } else {
      archive.append('console.log("placeholder");', { name: 'index.js' });
    }

    await archive.finalize();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'scaffold error' });
  }
});

// Fallback to SPA
app.get('*', (req, res)=>{
  res.sendFile(path.resolve('public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Sparkster AI Online running on port ${PORT}`);
});
