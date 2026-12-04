import crypto from 'crypto';

const ALLOWED_ORIGINS = [
  'https://sekiflexcollections.com',
  'https://www.sekiflexcollections.com'
];

function signToken(payload, secret) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');

  const signature = crypto
    .createHmac('sha256', secret)
    .update(data)
    .digest('base64url');

  return `${data}.${signature}`;
}

function secureCompare(a, b) {
  const first = Buffer.from(String(a));
  const second = Buffer.from(String(b));

  return first.length === second.length &&
    crypto.timingSafeEqual(first, second);
}

export default async function handler(req, res) {
  const origin = req.headers.origin || '';

  if (ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }

  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, message: 'Method not allowed' });
  }

  if (!ALLOWED_ORIGINS.includes(origin)) {
    return res.status(403).json({ ok: false, message: 'Origin not allowed' });
  }

  const password = String(req.body?.password || '');
  const expectedPassword = String(process.env.ADMIN_PASSWORD || '');
  const secret = String(process.env.SESSION_SECRET || '');

  if (!expectedPassword || !secret) {
    return res.status(500).json({
      ok: false,
      message: 'Server authentication is not configured'
    });
  }

  if (!secureCompare(password, expectedPassword)) {
    return res.status(401).json({
      ok: false,
      message: 'Invalid admin password'
    });
  }

  const now = Math.floor(Date.now() / 1000);

  const token = signToken({
    role: 'admin',
    iat: now,
    exp: now + 15 * 60
  }, secret);

  return res.status(200).json({
    ok: true,
    token,
    expiresAt: (now + 15 * 60) * 1000
  });
}
