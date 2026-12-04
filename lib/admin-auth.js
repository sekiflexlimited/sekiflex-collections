import crypto from 'crypto';

export function verifyAdminToken(req) {
  const secret = String(process.env.SESSION_SECRET || '');
  if (!secret) return false;

  const authorization = String(req.headers.authorization || '');
  const token = authorization.startsWith('Bearer ')
    ? authorization.slice(7)
    : '';

  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [payload, signature] = parts;

  const expected = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url');

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return false;
  }

  try {
    const data = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    );

    return data.role === 'admin' &&
      Number(data.exp) > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}
