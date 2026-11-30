export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });

  const { adminPass, imageBase64, mimeType = 'image/jpeg', imageUrl = '', hintName = '' } = req.body || {};
  if (adminPass !== '1465884925Ab!') {
    return res.status(401).json({ message: 'Invalid admin password' });
  }

  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(500).json({ message: 'GEMINI_API_KEY is missing in Vercel Environment Variables' });
  }

  try {
    const parts = [];

    if (imageBase64) {
      parts.push({
        inlineData: { mimeType: mimeType || 'image/jpeg', data: imageBase64 }
      });
    } else if (imageUrl) {
      const directUrl = String(imageUrl).replace(
        /^https?:\/\/(www\.)?sekiflexcollections\.com\//i,
        'https://raw.githubusercontent.com/sekiflexlimited/sekiflex-collections/main/'
      );
      const imgRes = await fetch(directUrl);
      if (!imgRes.ok) {
        return res.status(400).json({ message: `Could not fetch image (${imgRes.status}) from ${directUrl}` });
      }
      const fetchedMime = (imgRes.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
      if (!fetchedMime.startsWith('image/')) {
        return res.status(400).json({ message: `URL did not return an image (got ${fetchedMime})` });
      }
      const arrayBuf = await imgRes.arrayBuffer();
      parts.push({
        inlineData: {
          mimeType: fetchedMime,
          data: Buffer.from(arrayBuf).toString('base64')
        }
      });
    }

    if (!parts.length) {
      return res.status(400).json({ message: 'No product picture found to analyze.' });
    }

    const cleanHint = String(hintName || '')
      .replace(/sekiflex/gi, '')
      .replace(/\d+/g, '')
      .replace(/[-_]+/g, ' ')
      .trim();

    parts.push({
      text: `You are a fashion & beauty catalog copywriter for Sekiflex Collections. Look closely at the actual product shown in this image${cleanHint ? ` (user note: ${cleanHint})` : ''}.
