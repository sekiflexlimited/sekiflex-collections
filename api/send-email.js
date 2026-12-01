export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });

  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(500).json({ message: 'RESEND_API_KEY is missing in Vercel Environment Variables' });
  }

  const {
    type = 'new_order',
    adminEmail = 'Sekiflexcollections@gmail.com',
    customerEmail = '',
    customerName = 'Valued Customer',
    customerPhone = '',
    trackingNumber = '',
    items = '',
    totalAmount = 0,
    status = 'Order processing',
    paymentStatus = '',
    destination = '',
    customNote = ''
  } = req.body || {};

  const safeTotal = Number(totalAmount || 0).toLocaleString();
  const isStatusUpdate = type === 'status_update';
  const subject = isStatusUpdate
    ? `Sekiflex Collections Order ${trackingNumber} — ${status}`
    : `Sekiflex Collections Order Confirmation — ${trackingNumber}`;

  const htmlBody = `
    <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;background:#12100c;color:#faf6ee;border:1px solid #f59e0b;border-radius:16px;overflow:hidden;">
      <div style="background:#1c160d;padding:20px;text-align:center;border-bottom:1px solid rgba(245,158,11,0.3);">
        <h2 style="margin:0;color:#fbbf24;font-size:20px;">Sekiflex Collections</h2>
        <p style="margin:4px 0 0;color:#d6d3d1;font-size:12px;">${isStatusUpdate ? 'Live Order Status Update' : 'Order Confirmation & Receipt'}</p>
      </div>
      <div style="padding:20px;font-size:14px;line-height:1.6;">
        <p>Hello <strong>${customerName}</strong>,</p>
        <p>${isStatusUpdate
          ? `Your Sekiflex Collections order status has been updated to <strong style="color:#fbbf24;">${status}</strong>.`
          : `Thank you for shopping with <strong>Sekiflex Collections</strong>! We have received your order and it is currently <strong style="color:#fbbf24;">${status}</strong>.`}</p>
        <div style="background:#1b1711;border:1px solid rgba(245,158,11,0.35);border-radius:12px;padding:14px;margin:14px 0;">
          <p style="margin:4px 0;"><strong>Tracking Code:</strong> <span style="color:#fbbf24;font-family:monospace;">${trackingNumber}</span></p>
          <p style="margin:4px 0;"><strong>Status:</strong> ${status}${paymentStatus ? ` (${paymentStatus})` : ''}</p>
          <p style="margin:4px 0;"><strong>Items:</strong> ${items}</p>
          <p style="margin:4px 0;"><strong>Total Amount:</strong> ₦${safeTotal}</p>
          <p style="margin:4px 0;"><strong>Customer Phone:</strong> ${customerPhone}</p>
          <p style="margin:4px 0;"><strong>Delivery / Pickup:</strong> ${destination}</p>
          ${customNote ? `<p style="margin:8px 0 0;color:#fde68a;"><strong>Dispatch Note:</strong> ${customNote}</p>` : ''}
        </div>
        <p style="text-align:center;margin:20px 0;">
          <a href="https://sekiflexcollections.com/track.html?tracking=${encodeURIComponent(trackingNumber)}"
             style="display:inline-block;background:#f59e0b;color:#0d0c0a;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px;">
            Track Your Order →
          </a>
        </p>
      </div>
    </div>
  `;

  const sendOne = async (toAddr, customSubj) => {
    if (!toAddr || !String(toAddr).includes('@')) return null;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: 'Sekiflex Collections <orders@send.sekiflexcollections.com>',
        to: [String(toAddr).trim()],
        subject: customSubj,
        html: htmlBody
      })
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  };

  try {
    const results = {};
    if (adminEmail) {
      results.admin = await sendOne(adminEmail, `[ADMIN ALERT] ${subject}`);
    }
    if (customerEmail && customerEmail.toLowerCase() !== String(adminEmail).toLowerCase()) {
      results.customer = await sendOne(customerEmail, subject);
    }
    return res.status(200).json({ ok: true, results });
  } catch (err) {
    return res.status(500).json({ message: err.message || 'Failed to send email' });
  }
}
