export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const { adminPass, path, method = 'GET', body } = req.body || {};
  if (adminPass !== String(process.env.ADMIN_PASSWORD || '').trim()) {
  return res.status(401).json({ message: 'Invalid admin password' });
}
  const token = String(process.env.GITHUB_TOKEN || '').trim();
  if (!token) {
    return res.status(500).json({ message: 'GITHUB_TOKEN is not set in Vercel Environment Variables' });
  }

  const cleanPath = String(path || '').replace(/^\/+/, '');
  if (!cleanPath) {
    return res.status(400).json({ message: 'Missing GitHub path' });
  }

  try {
    const ghUrl = `https://api.github.com/repos/sekiflexlimited/sekiflex-collections/${cleanPath}`;
    const ghRes = await fetch(ghUrl, {
      method,
      headers: {
        'Accept': 'application/vnd.github+json',
        'Authorization': `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json'
      },
      body: body && method !== 'GET' ? JSON.stringify(body) : undefined
    });

    const data = await ghRes.json().catch(() => ({}));
    if (!ghRes.ok) {
      return res.status(ghRes.status).json({
        message: data.message || `GitHub API error (${ghRes.status})`,
        path: cleanPath,
        ghStatus: ghRes.status
      });
    }

    return res.status(ghRes.status).json(data);
  } catch (err) {
    return res.status(500).json({ message: err.message || 'Server error' });
  }
}
