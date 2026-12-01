export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, message: 'Method not allowed' });
  }

  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    return res.status(500).json({ ok: false, message: 'PAYSTACK_SECRET_KEY is not set in Vercel.' });
  }

  try {
    const { reference, expectedAmountNgn } = req.body || {};
    if (!reference) {
      return res.status(400).json({ ok: false, message: 'Missing Paystack reference.' });
    }

    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json'
        }
      }
    );

    const payload = await verifyRes.json();
    const tx = payload?.data;

    if (!verifyRes.ok || !payload?.status || !tx || tx.status !== 'success') {
      return res.status(400).json({
        ok: false,
        message: payload?.message || 'Payment not verified yet.'
      });
    }

    const paidAmountNgn = Number(tx.amount || 0) / 100;
    if (expectedAmountNgn && paidAmountNgn < Number(expectedAmountNgn)) {
      return res.status(400).json({
        ok: false,
        message: 'Paid amount is less than order total.'
      });
    }

    return res.status(200).json({
      ok: true,
      reference: tx.reference,
      amountNgn: paidAmountNgn,
      channel: tx.channel || 'Paystack',
      paidAt: tx.paid_at || new Date().toISOString()
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      message: err?.message || 'Server verification error.'
    });
  }
}
