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
      // Convert sekiflexcollections.com paths to direct GitHub raw URL so Vercel always gets the real image bytes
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
Identify the exact item visible in the photo (type of garment/bag/shoe/beauty/jewelry item, exact colors, pattern, cut/style, fabric or finish).
Return ONLY valid JSON with exact keys: "name", "description", "category".
Rules:
- "name": Real, descriptive storefront product name starting with "Sekiflex " (for example: "Sekiflex Wide-Leg Blue Denim Jeans", "Sekiflex Yellow & White Striped Knit Top", "Sekiflex Purple & White Striped Maxi Dress"). NEVER include numbers, timestamps, SKUs, or codes.
- "description": 2 crisp, appealing sentences describing the exact item in the photo, its color/pattern/fit, and how to style or use it.
- "category": Pick ONE exact category from: "Fashion & Apparel", "Bags & Handbags", "Footwear & Shoes", "Skincare & Masks", "Makeup & Beauty", "Jewelry & Watches", "Hair & Wigs", "Perfumes & Scents", "Fashion Accessories".`
    });

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.3
          }
        })
      }
    );

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({
        message: data.error?.message || `Gemini API error (${response.status})`
      });
    }

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    let parsed = {};
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const match = rawText.match(/\{[\s\S]*\}/);
      if (match) parsed = JSON.parse(match[0]);
    }

    const cleanName = String(parsed.name || '').replace(/\b\d{4,}\b/g, '').replace(/\s+/g, ' ').trim();
    const cleanDesc = String(parsed.description || '').trim();

    if (!cleanName || /^sekiflex$/i.test(cleanName)) {
      return res.status(502).json({ message: 'AI returned an empty product name. Please try again or check GEMINI_API_KEY.' });
    }

    return res.status(200).json({
      name: cleanName,
      description: cleanDesc,
      category: String(parsed.category || 'Fashion & Apparel').trim()
    });
  } catch (err) {
    return res.status(500).json({ message: err.message || 'Vision generation failed' });
  }
}
