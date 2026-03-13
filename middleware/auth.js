const jwt      = require('jsonwebtoken');
const supabase = require('../utils/supabase');

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized. Please log in.' });
  }
  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    // Verify admin still exists and is verified
    const { data: admin, error } = await supabase
      .from('admins')
      .select('id, username, email, role, is_verified')
      .eq('id', payload.id)
      .single();
    if (error || !admin || !admin.is_verified) {
      return res.status(401).json({ error: 'Session invalid or account not verified.' });
    }
    req.admin = admin;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token invalid or expired.' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.admin) return res.status(401).json({ error: 'Unauthorized.' });
    if (!roles.includes(req.admin.role)) {
      return res.status(403).json({ error: 'Insufficient permissions.' });
    }
    next();
  };
}

function requireRobloxSecret(req, res, next) {
  const secret = req.headers['x-api-secret'];
  if (!secret || secret !== process.env.WEB_API_SECRET) {
    return res.status(401).json({ error: 'Invalid API secret.' });
  }
  next();
}

module.exports = { requireAuth, requireRole, requireRobloxSecret };