export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const { adminPass, imageBase64, mimeType = 'image/jpeg', imageUrl = '', hintName = '' } = req.body || {};
  if (adminPass !== '1465884925Ab!') {
    return res.status(401).json({ message: 'Invalid admin password' });
  }

  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(500).json({ message: 'GEMINI_API_KEY is not set in Vercel Environment Variables' });
  }

  try {
    const parts = [];

    if (imageBase64) {
      parts.push({
        inlineData: {
          mimeType: mimeType || 'image/jpeg',
          data: imageBase64
        }
      });
    } else if (imageUrl) {
      const imgRes = await fetch(imageUrl);
      if (imgRes.ok) {
        const fetchedMime = imgRes.headers.get('content-type') || 'image/jpeg';
        const arrayBuf = await imgRes.arrayBuffer();
        const b64 = Buffer.from(arrayBuf).toString('base64');
        parts.push({
          inlineData: {
            mimeType: fetchedMime.split(';')[0],
            data: b64
          }
        });
      }
    }

    if (!parts.length) {
      return res.status(400).json({ message: 'Please upload or select a product image first.' });
    }

    parts.push({
      text: `You are writing catalog copy for Sekiflex Collections. Look closely at this product photo${hintName ? ` (hint: ${hintName})` : ''}. Identify what the product actually is (style, cut/type, color, material/finish if visible) and return ONLY valid JSON with keys: "name", "description", and "category".
- "name": Clear, realistic storefront product title starting with "Sekiflex " (e.g. "Sekiflex Navy Polo & Chino Set", "Sekiflex Quilted Shoulder Bag", "Sekiflex Hydrating Rose Sheet Mask"). Do not include prices or product numbers.
- "description": 1-2 crisp, appealing sentences describing what the item looks like, how it fits/wears, and when to wear/use it.
- "category": Choose the best single category from: "Fashion & Apparel", "Bags & Handbags", "Footwear & Shoes", "Skincare & Masks", "Makeup & Beauty", "Jewelry & Watches", "Hair & Wigs", "Perfumes & Scents", "Fashion Accessories".`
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
            temperature: 0.4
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

    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawText);

    return res.status(200).json({
      name: String(parsed.name || '').trim(),
      description: String(parsed.description || '').trim(),
      category: String(parsed.category || 'Fashion & Apparel').trim()
    });
  } catch (err) {
    return res.status(500).json({ message: err.message || 'Vision generation failed' });
  }
}
