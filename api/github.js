export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  const { adminPass, path, method = 'GET', body } = req.body || {};
  if (adminPass !== '1465884925Ab!') {
    return res.status(401).json({ message: 'Invalid admin password' });
  }

  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    return res.status(500).json({ message: 'GITHUB_TOKEN is not set in Vercel Environment Variables' });
  }

  try {
    const ghRes = await fetch(`https://api.github.com/repos/sekiflexlimited/sekiflex-collections/${path}`, {
      method,
      headers: {
        'Accept': 'application/vnd.github+json',
        'Authorization': `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json'
      },
      body: body ? JSON.stringify(body) : undefined
    });

    const data = await ghRes.json().catch(() => ({}));
    return res.status(ghRes.status).json(data);
  } catch (err) {
    return res.status(500).json({ message: err.message || 'Server error' });
  }
}
