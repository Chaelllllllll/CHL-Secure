const express = require('express');
const router = express.Router();

// Simple status endpoint to verify the payments router is mounted
router.get('/_status', (req, res) => {
  res.json({ ok: true, route: '/api/payments', message: 'payments route reachable' });
});

// PayPal integration
const PAYPAL_BASE = process.env.PAYPAL_BASE_URL || 'https://api-m.sandbox.paypal.com';
const PAYPAL_CLIENT_ID = process.env.PAYPAL_CLIENT_ID;
const PAYPAL_SECRET = process.env.PAYPAL_SECRET;

let _paypalToken = null;
let _paypalTokenExpiry = 0;

async function getPayPalAccessToken() {
  const now = Date.now();
  if (_paypalToken && now < _paypalTokenExpiry - 60000) return _paypalToken;
  if (!PAYPAL_CLIENT_ID || !PAYPAL_SECRET) throw new Error('PayPal credentials not configured');
  const auth = Buffer.from(`${PAYPAL_CLIENT_ID}:${PAYPAL_SECRET}`).toString('base64');
  const resp = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      'Authorization': `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    const err = new Error('Failed to obtain PayPal access token');
    err.data = data;
    throw err;
  }
  _paypalToken = data.access_token;
  _paypalTokenExpiry = Date.now() + (data.expires_in || 3600) * 1000;
  return _paypalToken;
}

// POST /api/payments/create-order
// Expects JSON: { amount, currency, email?, name?, reference_number?, redirect_url? }
router.post('/create-order', async (req, res) => {
  console.log('[payments] incoming POST /create-order', { amount: req.body?.amount, currency: req.body?.currency });
  try {
    const { amount, currency, email, name, reference_number, redirect_url } = req.body || {};
    if (!amount || !currency) return res.status(400).json({ error: 'amount and currency are required' });
    if (!PAYPAL_CLIENT_ID || !PAYPAL_SECRET) return res.status(500).json({ error: 'PayPal credentials not configured on server' });

    const accessToken = await getPayPalAccessToken();

    const orderPayload = {
      intent: 'CAPTURE',
      purchase_units: [{
        amount: { currency_code: String(currency), value: String(amount) },
        description: name || undefined,
      }],
      application_context: {
        return_url: redirect_url || undefined,
        cancel_url: redirect_url || undefined,
      }
    };

    const createResp = await fetch(`${PAYPAL_BASE}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(orderPayload),
    });

    const data = await createResp.json().catch(() => null);
    if (!createResp.ok) {
      console.error('[payments] PayPal create-order error', data);
      return res.status(createResp.status || 500).json({ error: data || 'PayPal create order error' });
    }

    const approveLink = Array.isArray(data.links)
      ? data.links.find(l => l.rel === 'approve')?.href
      : null;

    return res.json({ id: data.id, url: approveLink });
  } catch (err) {
    console.error('payments.create-order error', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

// Optional: capture an order after approval (POST /api/payments/capture-order)
// Expects JSON: { orderID }
router.post('/capture-order', async (req, res) => {
  try {
    const { orderID } = req.body || {};
    if (!orderID) return res.status(400).json({ error: 'orderID is required' });
    const accessToken = await getPayPalAccessToken();
    const resp = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${encodeURIComponent(orderID)}/capture`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) return res.status(resp.status || 500).json({ error: data || 'PayPal capture error' });
    return res.json(data);
  } catch (err) {
    console.error('payments.capture-order error', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
