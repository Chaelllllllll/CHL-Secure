require('dotenv').config();
const express    = require('express');
const cors       = require('cors');
const path       = require('path');
const rateLimit  = require('express-rate-limit');

const authRoutes       = require('./routes/auth');
const logsRoutes       = require('./routes/logs');
const moderationRoutes = require('./routes/moderation');
const robloxRoutes     = require('./routes/roblox');
const paymentsRoutes   = require('./routes/payments');
const configRoutes     = require('./routes/config');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── CORS ───────────────────────────────────────────────────────────
const allowedOrigins = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim())
  : true;

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
}));

// ── BODY PARSING ───────────────────────────────────────────────────
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

// ── STATIC FILES ───────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ── RATE LIMITING ──────────────────────────────────────────────────
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20,
  message: { error: 'Too many requests. Please try again later.' },
});
const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 120,
  message: { error: 'Rate limit exceeded.' },
});
const robloxLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 300, // Roblox servers can be chatty
  message: { error: 'Rate limit exceeded.' },
});

// ── ROUTES ─────────────────────────────────────────────────────────
app.use('/api/auth',       authLimiter,   authRoutes);
app.use('/api/logs',       apiLimiter,    logsRoutes);
app.use('/api/moderation', apiLimiter,    moderationRoutes);
app.use('/api/roblox',     robloxLimiter, robloxRoutes);
app.use('/api/payments',   apiLimiter,    paymentsRoutes);
app.use('/api/config',     apiLimiter,    configRoutes);

// ── HEALTH CHECK ───────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', version: '2.0.0', timestamp: new Date().toISOString() });
});

// ── SPA FALLBACK ───────────────────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ── ERROR HANDLER ──────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[Server Error]', err.stack);
  res.status(500).json({ error: 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`[CHL Secure Dashboard] Running on port ${PORT}`);
  console.log(`[CHL Secure Dashboard] NODE_ENV: ${process.env.NODE_ENV}`);
});