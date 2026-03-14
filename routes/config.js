const express = require('express');
const supabase = require('../utils/supabase');
const { requireAuth, requireRole } = require('../middleware/auth');
const { sanitizeSecurityConfig } = require('../utils/securityConfig');

const router = express.Router();

function sizeLimitExceeded(req, limitBytes) {
  const length = Number(req.headers['content-length'] || 0);
  return length > limitBytes;
}

// ── GET /api/config/security ───────────────────────────────────────
router.get('/security', requireAuth, requireRole('owner', 'admin'), async (req, res) => {
  // Disabled: security config is now managed only in the SecurityConfig ModuleScript.
  return res.status(410).json({ error: 'Disabled: security config managed in SecurityConfig ModuleScript.' });
});

// ── PUT /api/config/security ───────────────────────────────────────
router.put('/security', requireAuth, requireRole('owner', 'admin'), async (req, res) => {
  // Disabled: security config is now managed only in the SecurityConfig ModuleScript.
  return res.status(410).json({ error: 'Disabled: security config managed in SecurityConfig ModuleScript.' });
});

module.exports = router;
