export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({
      ok: false,
      message: 'Method not allowed'
    });
  }

  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const body = req.body || {};

  // Email pauses must NOT stop OneSignal push notifications.
  const emailPaused =
    body.pauseReceiveEmail === true ||
    body.pauseVendorEmails === true;

  const {
    type = 'new_order',
    notifyCustomer = true,
    notifyAdmin,
    customerEmail = '',
    email = '',
    to = '',
    vendorEmail = '',
    vendor_email = '',
    customerName = 'Valued Customer',
    owner_name = '',
    applicantName = '',
    applicant_name = '',
    customerPhone = '',
    phone = '',
    phone_number = '',
    whatsapp = '',
    whatsapp_phone = '',
    trackingNumber = '',
    items = '',
    orderItems = [],
    vendorNames = [],
    vendorStoreName = '',
    vendor_store_name = '',
    productLinks = [],
    totalAmount = 0,
    status = 'Order processing',
    paymentStatus = '',
    destination = '',
    uyoPickupAddress = '',
    uyo_pickup_address = '',
    uyoPickup = '',
    categories = '',
    allowed_categories = '',
    howHeardAboutUs = '',
    productName = '',
    price = 0,
    customNote = '',
    note = '',
    verificationCode = '',
    otp = '',
    otpCode = '',
    storeName = '',
    store_name = '',
    action = '',
    subject: incomingSubject = '',
    headline = '',
    message: incomingMessage = '',
    productLink = 'https://sekiflexcollections.com'
  } = body;

  const normalizedType = String(type || '').trim();

  const allowedTypes = [
    'new_order',
    'status_update',
    'order_status_update',
    'verification_code',
    'vendor_email_verification',
    'signup_verification_code',
    'password_reset_code',
    'vendor_login_code',
    'vendor_login_otp',
    'vendor_signin_code',
    'vendor_registered',
    'vendor_registration_confirmation',
    'product_submitted',
    'vendor_product_approved',
    'vendor_product_rejected',
    'vendor_product_status_update',
    'vendor_status_update',
    'vendor_application_approved',
    'vendor_application_declined',
    'store_alert'
  ];

  if (!allowedTypes.includes(normalizedType)) {
    return res.status(400).json({
      ok: false,
      sent: false,
      message: 'Invalid notification type'
    });
  }

  // Do NOT send login OTP/verification emails.
  if ([
    'vendor_login_code',
    'vendor_login_otp',
    'vendor_signin_code'
  ].includes(normalizedType)) {
    return res.status(200).json({
      ok: true,
      sent: false,
      skipped: true,
      message: 'Login verification code disabled; password-only login is active'
    });
  }

  const resolvedRecipientEmail = String(
    customerEmail || email || to || vendorEmail || vendor_email || ''
  ).trim();

  const resolvedPersonName = String(
    (customerName && customerName !== 'Valued Customer' ? customerName : '') ||
    owner_name ||
    applicantName ||
    applicant_name ||
    customerName ||
    'Valued Customer'
  ).trim();

  const resolvedPhone = String(
    customerPhone || phone || phone_number || whatsapp || whatsapp_phone || ''
  ).trim();

  const resolvedStoreName = String(
    storeName || store_name || vendorStoreName || vendor_store_name || ''
  ).trim();

  const resolvedPickup = String(
    uyoPickupAddress || uyo_pickup_address || uyoPickup || ''
  ).trim();

  const resolvedCategories = Array.isArray(allowed_categories)
    ? allowed_categories.join(', ')
    : String(categories || allowed_categories || '').trim();

  const fromAddress =
    'Sekiflex Collections <orders@send.sekiflexcollections.com>';

  const safeAdminEmail = String(
    process.env.ADMIN_EMAIL || ''
  ).trim().toLowerCase();

  const isStatusUpdate =
    normalizedType === 'status_update' ||
    normalizedType === 'order_status_update';

  const isNewOrder = normalizedType === 'new_order';

  const shouldSendAdmin = typeof notifyAdmin === 'boolean'
    ? notifyAdmin
    : isNewOrder;

  const shouldSendCustomer = Boolean(notifyCustomer);

  // Send email through Resend.
  // A paused email or missing email key does not stop push notifications.
  const sendViaResend = async ({ to: recipient, subject, html }) => {
    if (emailPaused) {
      return {
        ok: false,
        skipped: true,
        paused: true
      };
    }

    if (!apiKey) {
      return {
        ok: false,
        status: 500,
        data: {
          message: 'Missing RESEND_API_KEY in Vercel environment'
        }
      };
    }

    const resp = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [recipient],
        subject,
        html
      })
    });

    const data = await resp.json().catch(() => ({}));

    return {
      ok: resp.ok,
      status: resp.status,
      data
    };
  };

  // Send a push notification to subscribed OneSignal customers.
  const sendOneSignalPush = async ({ title, message, url }) => {
    const appId = (process.env.ONESIGNAL_APP_ID || '').trim();
    const restKey = (process.env.ONESIGNAL_REST_API_KEY || '').trim();

    if (!appId || !restKey) {
      return {
        ok: false,
        skipped: true,
        message: 'Missing ONESIGNAL_APP_ID or ONESIGNAL_REST_API_KEY'
      };
    }

    try {
      const response = await fetch(
        'https://api.onesignal.com/notifications',
        {
          method: 'POST',
          headers: {
            'Authorization': `Key ${restKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            app_id: appId,
            included_segments: ['Total Subscriptions'],
            headings: {
              en: String(title || 'Sekiflex Collections')
            },
            contents: {
              en: String(message || 'There is a new update in our store.')
            },
            url: sanitizeHttpUrl(
              url,
              'https://sekiflexcollections.com'
            )
          })
        }
      );

      const data = await response.json().catch(() => ({}));

      const hasErrors = Array.isArray(data.errors)
        ? data.errors.length > 0
        : Boolean(data.errors);

      const actuallySent =
        response.ok &&
        Boolean(data.id) &&
        !hasErrors;

      return {
        ok: actuallySent,
        status: response.status,
        data
      };
    } catch (error) {
      return {
        ok: false,
        message: error.message || 'OneSignal notification failed'
      };
    }
  };

  // 1. SIX-DIGIT VERIFICATION CODE
  // Used for sign-up and password reset only.
  const isOtpRequest = [
    'verification_code',
    'vendor_email_verification',
    'signup_verification_code',
    'password_reset_code'
  ].includes(normalizedType);

  if (isOtpRequest) {
    const verifyEmail = resolvedRecipientEmail;
    const verifyCode = String(
      verificationCode || otp || otpCode || ''
    ).trim();

    const verifyName = String(
      resolvedPersonName || 'Valued Member'
    ).trim();

    const purposeLabel = normalizedType === 'password_reset_code'
      ? 'Account Password Reset Verification'
      : 'Account Email Verification';

    if (!verifyEmail || !verifyCode) {
      return res.status(400).json({
        ok: false,
        message: 'Missing customerEmail or verificationCode'
      });
    }

    const verifyHtml = `
      <div style="background:#0d0c0a;padding:22px;font-family:'Segoe UI',Arial,sans-serif;color:#f5f5f4;">
        <div style="max-width:480px;margin:0 auto;background:#16120c;border:1px solid rgba(251,191,36,0.45);border-radius:18px;overflow:hidden;">
          <div style="background:linear-gradient(135deg,#2b1d09 0%,#14100a 100%);padding:18px 20px;border-bottom:1px solid rgba(251,191,36,0.3);text-align:center;">
            <div style="font-size:19px;font-weight:800;color:#fbbf24;">Sekiflex Collections</div>
            <div style="font-size:12px;color:#d6d3d1;margin-top:4px;">${escapeHtml(purposeLabel)}</div>
          </div>
          <div style="padding:22px;text-align:center;">
            <p style="margin:0 0 12px;font-size:14px;color:#f5f5f4;">
              Hello <strong>${escapeHtml(verifyName)}</strong>, enter this 6-digit verification code to continue with Sekiflex Collections:
            </p>
            <div style="display:inline-block;margin:10px 0 14px;padding:12px 26px;background:#0f0c08;border:1px solid #f59e0b;border-radius:14px;font-family:monospace;font-size:28px;font-weight:800;letter-spacing:0.22em;color:#fbbf24;">
              ${escapeHtml(verifyCode)}
            </div>
            <p style="margin:0;font-size:12px;color:#a8a29e;">
              This code expires in 15 minutes. If you did not request this code, you can ignore this email.
            </p>
          </div>
        </div>
      </div>
    `;

    try {
      const result = await sendViaResend({
        to: verifyEmail,
        subject: `${verifyCode} is your Sekiflex Collections verification code`,
        html: verifyHtml
      });

      return res.status(result.ok ? 200 : 500).json({
        ok: result.ok,
        sent: result.ok,
        message: result.ok
          ? 'Verification code sent'
          : (result.data?.message || 'Resend rejected verification email'),
        data: result.data
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        sent: false,
        message: err.message || 'Verification email failed'
      });
    }
  }


  // 1B. NEW VENDOR REGISTERED ALERT TO ADMIN
  // Optional confirmation email to the vendor.
  if (
    normalizedType === 'vendor_registered' ||
    normalizedType === 'vendor_registration_confirmation'
  ) {
    const vEmail = resolvedRecipientEmail;
    const vOwner = String(resolvedPersonName || 'Vendor Applicant').trim();
    const vStore = String(resolvedStoreName || 'New Vendor Store').trim();
    const vPhone = String(resolvedPhone || 'Not provided').trim();
    const vPickup = String(resolvedPickup || destination || 'Not provided').trim();
    const vCats = String(resolvedCategories || 'Non-fashion').trim();
    const vHeard = String(
      howHeardAboutUs || body.how_heard_about_us || 'Not provided'
    ).trim();

    const adminPortalUrl =
      'https://sekiflexcollections.com/vendors-admin.html';

    try {
      const results = {};

      if (normalizedType === 'vendor_registered' && safeAdminEmail) {
        const adminRegHtml = `
          <div style="background:#0d0c0a;padding:20px;font-family:'Segoe UI',Arial,sans-serif;color:#f5f5f4;">
            <div style="max-width:560px;margin:0 auto;background:#16120c;border:1px solid rgba(251,191,36,0.45);border-radius:18px;overflow:hidden;">
              <div style="background:#261a08;padding:18px 22px;border-bottom:1px solid rgba(251,191,36,0.3);">
                <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#fbbf24;">Sekiflex Admin Alert</div>
                <div style="font-size:18px;font-weight:800;color:#ffffff;margin-top:4px;">New Vendor Application Pending Approval</div>
              </div>
              <div style="padding:20px 22px;font-size:13px;line-height:1.7;">
                <p style="margin:0 0 12px;color:#e7e5e4;">
                  A new vendor has registered on Sekiflex Collections and is waiting for your review and approval.
                </p>
                <div style="background:#0f0c08;border:1px solid rgba(251,191,36,0.25);border-radius:14px;padding:14px 16px;">
                  <div><strong style="color:#fbbf24;">Store Name:</strong> ${escapeHtml(vStore)}</div>
                  <div><strong style="color:#fbbf24;">Owner / Applicant:</strong> ${escapeHtml(vOwner)}</div>
                  <div><strong style="color:#fbbf24;">Email:</strong> ${escapeHtml(vEmail || 'Not provided')}</div>
                  <div><strong style="color:#fbbf24;">Phone / WhatsApp:</strong> ${escapeHtml(vPhone)}</div>
                  <div><strong style="color:#fbbf24;">Uyo Pickup Address:</strong> ${escapeHtml(vPickup)}</div>
                  <div><strong style="color:#fbbf24;">Non-Fashion Categories:</strong> ${escapeHtml(vCats)}</div>
                  <div><strong style="color:#fbbf24;">How Heard About Us:</strong> ${escapeHtml(vHeard)}</div>
                </div>
                <div style="margin-top:18px;text-align:center;">
                  <a href="${escapeHtml(adminPortalUrl)}" target="_blank" rel="noopener" style="display:inline-block;background:#f59e0b;color:#0d0c0a;font-weight:800;font-size:13px;text-decoration:none;padding:11px 22px;border-radius:12px;">
                    Review &amp; Approve in Vendor Admin →
                  </a>
                </div>
              </div>
            </div>
          </div>
        `;

        results.admin = await sendViaResend({
          to: safeAdminEmail,
          subject: `[NEW VENDOR] ${vStore} (${vOwner}) — Pending Approval`,
          html: adminRegHtml
        });
      }

      if (
        normalizedType === 'vendor_registration_confirmation' &&
        vEmail
      ) {
        const vendorConfirmHtml = `
          <div style="background:#0d0c0a;padding:20px;font-family:'Segoe UI',Arial,sans-serif;color:#f5f5f4;">
            <div style="max-width:520px;margin:0 auto;background:#16120c;border:1px solid rgba(251,191,36,0.45);border-radius:18px;overflow:hidden;">
              <div style="background:linear-gradient(135deg,#2b1d09 0%,#14100a 100%);padding:18px 22px;border-bottom:1px solid rgba(251,191,36,0.3);text-align:center;">
                <div style="font-size:19px;font-weight:800;color:#fbbf24;">Sekiflex Collections</div>
                <div style="font-size:12px;color:#d6d3d1;margin-top:4px;">Vendor Application Received</div>
              </div>
              <div style="padding:20px 22px;font-size:13.5px;line-height:1.65;">
                <p style="margin:0 0 12px;">Hello <strong>${escapeHtml(vOwner)}</strong>,</p>
                <p style="margin:0 0 12px;">We have received your vendor application for <strong>${escapeHtml(vStore)}</strong>. Your account is currently <strong>Pending Approval</strong> while our team reviews your details and Uyo pickup address.</p>
                <div style="background:#0f0c08;border:1px solid rgba(251,191,36,0.25);border-radius:14px;padding:12px 14px;font-size:12.5px;">
                  <div><strong style="color:#fbbf24;">Store Name:</strong> ${escapeHtml(vStore)}</div>
                  <div><strong style="color:#fbbf24;">Uyo Pickup:</strong> ${escapeHtml(vPickup)}</div>
                </div>
              </div>
            </div>
          </div>
        `;

        results.customer = await sendViaResend({
          to: vEmail,
          subject: `Sekiflex Collections Vendor Application Received — ${vStore}`,
          html: vendorConfirmHtml
        });
      }

      const anyOk = Boolean(
        results.admin?.ok || results.customer?.ok
      );

      return res.status(anyOk ? 200 : 500).json({
        ok: anyOk,
        sent: anyOk,
        results
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        sent: false,
        message: err.message || 'Vendor registration email failed'
      });
    }
  }

  // 1C. NEW VENDOR PRODUCT SUBMITTED FOR APPROVAL ALERT TO ADMIN
  if (normalizedType === 'product_submitted') {
    const vStore = String(resolvedStoreName || 'Vendor').trim();
    const pName = String(productName || items || 'Vendor Product').trim();
    const pPrice = `₦${Number(price || totalAmount || 0).toLocaleString()}`;

    const adminPortalUrl =
      'https://sekiflexcollections.com/vendors-admin.html';

    if (!safeAdminEmail) {
      return res.status(400).json({
        ok: false,
        sent: false,
        message: 'Missing adminEmail'
      });
    }

    const prodAlertHtml = `
      <div style="background:#0d0c0a;padding:20px;font-family:'Segoe UI',Arial,sans-serif;color:#f5f5f4;">
        <div style="max-width:560px;margin:0 auto;background:#16120c;border:1px solid rgba(251,191,36,0.45);border-radius:18px;overflow:hidden;">
          <div style="background:#261a08;padding:18px 22px;border-bottom:1px solid rgba(251,191,36,0.3);">
            <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#fbbf24;">Sekiflex Admin Alert</div>
            <div style="font-size:18px;font-weight:800;color:#ffffff;margin-top:4px;">New Vendor Product Pending Approval</div>
          </div>
          <div style="padding:20px 22px;font-size:13px;line-height:1.7;">
            <p style="margin:0 0 12px;color:#e7e5e4;">
              Vendor <strong>${escapeHtml(vStore)}</strong> uploaded a new product that needs your approval before going live.
            </p>
            <div style="background:#0f0c08;border:1px solid rgba(251,191,36,0.25);border-radius:14px;padding:14px 16px;">
              <div><strong style="color:#fbbf24;">Vendor Store:</strong> ${escapeHtml(vStore)}</div>
              <div><strong style="color:#fbbf24;">Product Name:</strong> ${escapeHtml(pName)}</div>
              <div><strong style="color:#fbbf24;">Price:</strong> <strong style="color:#fbbf24;">${escapeHtml(pPrice)}</strong></div>
            </div>
            <div style="margin-top:18px;text-align:center;">
              <a href="${escapeHtml(adminPortalUrl)}" target="_blank" rel="noopener" style="display:inline-block;background:#f59e0b;color:#0d0c0a;font-weight:800;font-size:13px;text-decoration:none;padding:11px 22px;border-radius:12px;">
                Review Product in Vendor Admin →
              </a>
            </div>
          </div>
        </div>
      </div>
    `;

    try {
      const result = await sendViaResend({
        to: safeAdminEmail,
        subject: `[NEW VENDOR ITEM] ${pName} — ${vStore} (Pending Approval)`,
        html: prodAlertHtml
      });

      return res.status(result.ok ? 200 : 500).json({
        ok: result.ok,
        sent: result.ok,
        data: result.data,
        paused: result.paused || false
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        sent: false,
        message: err.message || 'Product alert email failed'
      });
    }
  }

  // 1D. PUBLIC PUSH AFTER A VENDOR PRODUCT IS APPROVED.
  // Rejected products are never broadcast to customers.
  if (normalizedType === 'vendor_product_approved') {
    const pName = String(productName || 'A new product').trim();

    const pushResult = await sendOneSignalPush({
      title: 'New Products at Sekiflex Collections',
      message: `${pName} is now available in our store!`,
      url: 'https://sekiflexcollections.com'
    });

    return res.status(pushResult.ok ? 200 : 500).json({
      ok: pushResult.ok,
      sent: pushResult.ok,
      push: pushResult
    });
  }

  if (
    normalizedType === 'vendor_product_rejected' ||
    normalizedType === 'vendor_product_status_update'
  ) {
    return res.status(200).json({
      ok: true,
      sent: false,
      skipped: true,
      message: 'No public notification sent for this product status'
    });
  }

  // 2. VENDOR STATUS UPDATE
  // Approval, decline, block, unblock, removal and category update.
  if (
    normalizedType === 'vendor_status_update' ||
    normalizedType === 'vendor_application_approved' ||
    normalizedType === 'vendor_application_declined'
  ) {
    const vEmail = resolvedRecipientEmail;
    const vOwner = String(resolvedPersonName || 'Vendor').trim();
    const vStore = String(resolvedStoreName || 'Your Store').trim();

    let inferredAction = String(
      action || status || ''
    ).trim().toLowerCase();

    if (!inferredAction) {
      if (normalizedType === 'vendor_application_approved') {
        inferredAction = 'approved';
      } else if (normalizedType === 'vendor_application_declined') {
        inferredAction = 'declined';
      } else {
        inferredAction = 'updated';
      }
    }

    const vNote = String(note || customNote || '').trim();
    const isApproved = inferredAction === 'approved';
    const isDeclined =
      inferredAction === 'declined' ||
      inferredAction === 'rejected';

    const isPositive =
      isApproved || inferredAction === 'unblocked';

    const isNegative =
      isDeclined ||
      inferredAction === 'blocked' ||
      inferredAction === 'suspended' ||
      inferredAction === 'deleted';

    const defaultSubject = isApproved
      ? `Your Sekiflex Collections Vendor Application Is Approved — ${vStore}`
      : isDeclined
      ? `Sekiflex Collections Vendor Application Declined — ${vStore}`
      : `Vendor Account Update (${inferredAction.toUpperCase()}) — ${vStore}`;

    const defaultBodyText = isApproved
      ? `Hello ${vOwner}, congratulations! Your vendor application for "${vStore}" on Sekiflex Collections has been approved. You can now sign in to your vendor portal, submit eligible non-fashion products for review, and follow our Vendor Terms & Conditions and Seller Agreement.`
      : isDeclined
      ? `Hello ${vOwner}, thank you for applying to become a vendor on Sekiflex Collections with "${vStore}". After reviewing your application, we regret to inform you that your vendor application has been declined at this time.`
      : `Hello ${vOwner}, your vendor store "${vStore}" status has been updated to ${inferredAction.toUpperCase()}.`;

    const vSubject =
      String(incomingSubject || '').trim() || defaultSubject;

    const vBodyText =
      String(incomingMessage || '').trim() || defaultBodyText;

    if (!vEmail) {
      return res.status(400).json({
        ok: false,
        message: 'Missing vendor email address'
      });
    }

    const badgeBg = isPositive
      ? '#064e3b'
      : (isNegative ? '#450a0a' : '#422006');

    const badgeText = isPositive
      ? '#6ee7b7'
      : (isNegative ? '#fca5a5' : '#fde047');

    const badgeBorder = isPositive
      ? '#10b981'
      : (isNegative ? '#ef4444' : '#facc15');

    const vendorHubUrl =
      'https://sekiflexcollections.com/vendor.html';

    const vendorHtml = `
      <div style="background:#0d0c0a;padding:22px;font-family:'Segoe UI',Arial,sans-serif;color:#f5f5f4;">
        <div style="max-width:540px;margin:0 auto;background:#16120c;border:1px solid rgba(251,191,36,0.45);border-radius:18px;overflow:hidden;">
          <div style="background:linear-gradient(135deg,#2b1d09 0%,#14100a 100%);padding:20px 22px;border-bottom:1px solid rgba(251,191,36,0.3);text-align:center;">
            <div style="font-size:20px;font-weight:800;color:#fbbf24;">Sekiflex Collections</div>
            <div style="font-size:12px;color:#d6d3d1;margin-top:4px;">Marketplace Vendor Notification</div>
          </div>
          <div style="padding:22px;">
            <div style="margin-bottom:14px;">
              <span style="display:inline-block;padding:5px 12px;border-radius:999px;font-size:11px;font-weight:800;text-transform:uppercase;background:${badgeBg};color:${badgeText};border:1px solid ${badgeBorder};">
                Application ${escapeHtml(inferredAction)}
              </span>
            </div>
            <p style="margin:0 0 12px;font-size:14px;line-height:1.65;color:#f5f5f4;">
              ${escapeHtml(vBodyText)}
            </p>
            <div style="background:#0f0c08;border:1px solid rgba(251,191,36,0.25);border-radius:14px;padding:14px 16px;font-size:13px;line-height:1.7;">
              <div><strong style="color:#fbbf24;">Store Name:</strong> ${escapeHtml(vStore)}</div>
              <div><strong style="color:#fbbf24;">Applicant:</strong> ${escapeHtml(vOwner)}</div>
              <div><strong style="color:#fbbf24;">Application Status:</strong> ${escapeHtml(inferredAction.toUpperCase())}</div>
              ${resolvedPickup ? `<div><strong style="color:#fbbf24;">Uyo Pickup Address:</strong> ${escapeHtml(resolvedPickup)}</div>` : ''}
              ${vNote ? `<div><strong style="color:#fbbf24;">Admin Note:</strong> <span style="color:#fde68a;">${escapeHtml(vNote)}</span></div>` : ''}
            </div>
            ${isApproved ? `
              <p style="margin:14px 0 0;font-size:12.5px;line-height:1.6;color:#d6d3d1;">
                Remember that fashion and apparel items remain exclusive to Sekiflex Collections, and all submitted products require approval before going live. Please continue to follow our Vendor Terms &amp; Conditions and Seller Agreement.
              </p>
            ` : ''}
            ${isPositive ? `
              <div style="margin-top:18px;text-align:center;">
                <a href="${escapeHtml(vendorHubUrl)}" target="_blank" rel="noopener" style="display:inline-block;background:#f59e0b;color:#0d0c0a;font-weight:800;font-size:13px;text-decoration:none;padding:11px 22px;border-radius:12px;">
                  Log In to Vendor Hub →
                </a>
              </div>
            ` : ''}
          </div>
        </div>
      </div>
    `;

    try {
      const result = await sendViaResend({
        to: vEmail,
        subject: vSubject,
        html: vendorHtml
      });

      return res.status(result.ok ? 200 : 500).json({
        ok: result.ok,
        sent: result.ok,
        data: result.data,
        paused: result.paused || false
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        sent: false,
        message: err.message || 'Vendor notification email failed'
      });
    }
  }

  // 3. STORE / PRODUCT / BANNER ANNOUNCEMENT ALERT
  if (normalizedType === 'store_alert') {
    const alertEmail = resolvedRecipientEmail;

    const alertSubject = String(
      incomingSubject || 'New Arrival at Sekiflex Collections'
    ).trim();

    const alertHeadline = String(
      headline || 'New Store Update'
    ).trim();

    const alertBody = String(
      incomingMessage || 'Check out the latest arrivals on Sekiflex Collections.'
    ).trim();

    const alertUrl = sanitizeHttpUrl(
      productLink,
      'https://sekiflexcollections.com'
    );

    // Send push to all subscribed customers.
    // This works even when there is no logged-in customer email.
    const pushResult = await sendOneSignalPush({
      title: alertHeadline,
      message: alertBody,
      url: alertUrl
    });

    let emailResult = null;

    // Send email only when a recipient exists and email is not paused.
    if (alertEmail && !emailPaused && apiKey) {
      const alertHtml = `
        <div style="background:#0d0c0a;padding:22px;font-family:'Segoe UI',Arial,sans-serif;color:#f5f5f4;">
          <div style="max-width:520px;margin:0 auto;background:#16120c;border:1px solid rgba(251,191,36,0.45);border-radius:18px;overflow:hidden;">
            <div style="background:linear-gradient(135deg,#2b1d09 0%,#14100a 100%);padding:18px 22px;border-bottom:1px solid rgba(251,191,36,0.3);text-align:center;">
              <div style="font-size:19px;font-weight:800;color:#fbbf24;">Sekiflex Collections</div>
              <div style="font-size:12px;color:#d6d3d1;margin-top:4px;">${escapeHtml(alertHeadline)}</div>
            </div>
            <div style="padding:22px;text-align:center;">
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#f5f5f4;">
                ${escapeHtml(alertBody)}
              </p>
              <a href="${escapeHtml(alertUrl)}" target="_blank" rel="noopener" style="display:inline-block;background:#f59e0b;color:#0d0c0a;font-weight:800;font-size:13px;text-decoration:none;padding:11px 22px;border-radius:12px;">
                View on Sekiflex Collections →
              </a>
            </div>
          </div>
        </div>
      `;

      try {
        emailResult = await sendViaResend({
          to: alertEmail,
          subject: alertSubject,
          html: alertHtml
        });
      } catch (emailError) {
        emailResult = {
          ok: false,
          message: emailError.message || 'Store alert email failed'
        };
      }
    }

    const pushSent = Boolean(pushResult?.ok);
    const emailSent = Boolean(emailResult?.ok);

    return res.status(pushSent || emailSent ? 200 : 500).json({
      ok: pushSent || emailSent,
      sent: pushSent || emailSent,
      push: pushResult,
      email: emailResult,
      message: pushSent
        ? 'Customer push notification sent'
        : emailSent
        ? 'Email sent; push notification was not successful'
        : 'Neither push notification nor email was sent'
    });
  }

  
  // 4. ORDER CONFIRMATION & ORDER STATUS UPDATE

  const safeTracking =
    String(trackingNumber || '').trim() || 'SC-2026-ORDER';

  const safeCustomerName =
    String(resolvedPersonName || 'Valued Customer').trim();

  const safeCustomerPhone =
    String(resolvedPhone || 'Not provided').trim();

  const safeCustomerEmail = resolvedRecipientEmail;

  const safeItems =
    String(items || 'Sekiflex Collections Order').trim();

  const safeDestination =
    String(destination || 'Sekiflex Collections Fulfillment').trim();

  const safeNote =
    String(note || customNote || '').trim();

  const formattedAmount =
    `₦${Number(totalAmount || 0).toLocaleString()}`;

  const itemVendorNames = Array.isArray(orderItems)
    ? orderItems
        .map((it) => String(
          it?.vendor_store_name || it?.vendorName || ''
        ).trim())
        .filter(Boolean)
    : [];

  const explicitVendorNames = Array.isArray(vendorNames)
    ? vendorNames
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    : [];

  const singleVendorName =
    String(resolvedStoreName || '').trim();

  const uniqueVendorNames = Array.from(new Set([
    ...explicitVendorNames,
    ...(singleVendorName ? [singleVendorName] : []),
    ...itemVendorNames
  ]));

  const adminVendorAttribution = uniqueVendorNames.length
    ? uniqueVendorNames.join(', ')
    : 'Sekiflex Collections (Direct)';

  const getBadgeTheme = (labelText) => {
    const low = String(labelText || '').toLowerCase();

    if (
      low.includes('cancel') ||
      low.includes('delay') ||
      low.includes('fail') ||
      low.includes('return')
    ) {
      return {
        bg: '#450a0a',
        text: '#fca5a5',
        border: '#ef4444'
      };
    }

    if (
      (low.includes('deliver') && !low.includes('out for')) ||
      low.includes('payment confirmed') ||
      low.includes('paid') ||
      low.includes('packed') ||
      low.includes('ready for collection') ||
      low.includes('confirm')
    ) {
      return {
        bg: '#064e3b',
        text: '#6ee7b7',
        border: '#10b981'
      };
    }

    if (
      low.includes('transit') ||
      low.includes('out for delivery')
    ) {
      return {
        bg: '#0c4a6e',
        text: '#7dd3fc',
        border: '#38bdf8'
      };
    }

    return {
      bg: '#422006',
      text: '#fde047',
      border: '#facc15'
    };
  };

  const orderBadge = getBadgeTheme(status);
  const payBadge = getBadgeTheme(paymentStatus || 'Pending');

  const buildProductLinksHtml = () => {
    const list = Array.isArray(productLinks)
      ? productLinks
      : [];

    if (!list.length) {
      return `
        <p style="margin:6px 0 0;font-size:13px;color:#e7e5e4;">
          <strong>Items Bought:</strong> ${escapeHtml(safeItems)}
        </p>
      `;
    }

    const rows = list.map((item) => {
      const name = escapeHtml(item?.name || 'Sekiflex Item');

      const safeUrl = escapeHtml(
        sanitizeHttpUrl(
          item?.url,
          'https://sekiflexcollections.com'
        )
      );

      return `
        <li style="margin:6px 0;padding:8px 10px;background:#1c1710;border:1px solid rgba(251,191,36,0.22);border-radius:10px;">
          <div style="font-size:13px;font-weight:700;color:#fef3c7;">
            ${name}
          </div>
          <a href="${safeUrl}" target="_blank" rel="noopener" style="font-size:12px;color:#fbbf24;text-decoration:underline;word-break:break-all;">
            View Product on Sekiflex Collections →
          </a>
        </li>
      `;
    }).join('');

    return `
      <div style="margin-top:12px;">
        <div style="font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:0.06em;color:#fbbf24;margin-bottom:6px;">
          Ordered Items &amp; Product Links
        </div>
        <ul style="list-style:none;padding:0;margin:0;">
          ${rows}
        </ul>
      </div>
    `;
  };

  const trackUrl =
    `https://sekiflexcollections.com/track.html?tracking=${encodeURIComponent(safeTracking)}`;

  const adminUrl =
    'https://sekiflexcollections.com/store-admin.html';

  const customerSubject = isStatusUpdate
    ? `Sekiflex Order Update (${status}) — ${safeTracking}`
    : `Sekiflex Collections Order Confirmation — ${safeTracking}`;

  const customerHeadline = isStatusUpdate
    ? 'Order Status Update'
    : 'Order Confirmation & Receipt';

  const customerIntro = isStatusUpdate
    ? `Hello <strong>${escapeHtml(safeCustomerName)}</strong>, your order status is now <strong>${escapeHtml(status)}</strong>.`
    : `Hello <strong>${escapeHtml(safeCustomerName)}</strong>, thank you for shopping with <strong>Sekiflex Collections</strong>! Your order has been received.`;

  const customerHtml = `
    <div style="background:#0d0c0a;padding:20px;font-family:'Segoe UI',Arial,sans-serif;color:#f5f5f4;">
      <div style="max-width:560px;margin:0 auto;background:#16120c;border:1px solid rgba(251,191,36,0.4);border-radius:18px;overflow:hidden;">
        <div style="background:linear-gradient(135deg,#2b1d09 0%,#14100a 100%);padding:20px 22px;border-bottom:1px solid rgba(251,191,36,0.3);text-align:center;">
          <div style="font-size:20px;font-weight:800;color:#fbbf24;letter-spacing:0.02em;">
            Sekiflex Collections
          </div>
          <div style="font-size:12px;color:#d6d3d1;margin-top:4px;">
            ${escapeHtml(customerHeadline)}
          </div>
        </div>

        <div style="padding:20px 22px;">
          <p style="margin:0 0 14px;font-size:14px;line-height:1.55;color:#f5f5f4;">
            ${customerIntro}
          </p>

          <div style="margin-bottom:14px;">
            <span style="display:inline-block;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:800;background:${orderBadge.bg};color:${orderBadge.text};border:1px solid ${orderBadge.border};margin-right:6px;">
              Order: ${escapeHtml(status)}
            </span>

            ${paymentStatus ? `
              <span style="display:inline-block;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:800;background:${payBadge.bg};color:${payBadge.text};border:1px solid ${payBadge.border};">
                Payment: ${escapeHtml(paymentStatus)}
              </span>
            ` : ''}
          </div>

          <div style="background:#0f0c08;border:1px solid rgba(251,191,36,0.25);border-radius:14px;padding:14px 16px;font-size:13px;line-height:1.65;">
            <div>
              <strong style="color:#fbbf24;">Tracking Code:</strong>
              <span style="font-family:monospace;font-weight:800;color:#ffffff;">
                ${escapeHtml(safeTracking)}
              </span>
            </div>

            <div>
              <strong style="color:#fbbf24;">Items:</strong>
              <span style="color:#e7e5e4;">${escapeHtml(safeItems)}</span>
            </div>

            <div>
              <strong style="color:#fbbf24;">Total Amount:</strong>
              <span style="font-weight:800;color:#fbbf24;">${escapeHtml(formattedAmount)}</span>
            </div>

            <div>
              <strong style="color:#fbbf24;">Delivery / Pickup:</strong>
              <span style="color:#e7e5e4;">${escapeHtml(safeDestination)}</span>
            </div>

            ${safeNote ? `
              <div>
                <strong style="color:#fbbf24;">Dispatch Note:</strong>
                <span style="color:#fde68a;">${escapeHtml(safeNote)}</span>
              </div>
            ` : ''}
          </div>

          ${buildProductLinksHtml()}

          <div style="margin-top:18px;text-align:center;">
            <a href="${escapeHtml(trackUrl)}" target="_blank" rel="noopener" style="display:inline-block;background:#f59e0b;color:#0d0c0a;font-weight:800;font-size:13px;text-decoration:none;padding:11px 22px;border-radius:12px;">
              Track Your Order Live →
            </a>
          </div>
        </div>
      </div>
    </div>
  `;

  const adminSubject = isStatusUpdate
    ? `[ADMIN STATUS: ${status}] ${safeCustomerName} • ${safeTracking} (${adminVendorAttribution})`
    : `[ADMIN ALERT] New Order from ${safeCustomerName} • ${safeTracking} (${adminVendorAttribution})`;

  const adminHeadline = isStatusUpdate
    ? `Order Status Updated: ${status}`
    : 'Customer Just Placed an Order';

  const adminIntro = isStatusUpdate
    ? `Order <strong>${escapeHtml(safeTracking)}</strong> for <strong>${escapeHtml(safeCustomerName)}</strong> is now <strong>${escapeHtml(status)}</strong>. Vendor settlement details are recorded below.`
    : `<strong>${escapeHtml(safeCustomerName)}</strong> just placed a new order. Review the customer, vendor payout source, and order details below, then visit Dispatch Admin to update the order status.`;

  const adminHtml = `
    <div style="background:#0d0c0a;padding:20px;font-family:'Segoe UI',Arial,sans-serif;color:#f5f5f4;">
      <div style="max-width:560px;margin:0 auto;background:#16120c;border:1px solid rgba(251,191,36,0.45);border-radius:18px;overflow:hidden;">
        <div style="background:#261a08;padding:18px 22px;border-bottom:1px solid rgba(251,191,36,0.3);">
          <div style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.08em;color:#fbbf24;">
            Sekiflex Admin Alert
          </div>
          <div style="font-size:18px;font-weight:800;color:#ffffff;margin-top:4px;">
            ${escapeHtml(adminHeadline)}
          </div>
        </div>

        <div style="padding:20px 22px;">
          <p style="margin:0 0 14px;font-size:13.5px;line-height:1.55;color:#e7e5e4;">
            ${adminIntro}
          </p>

          <div style="margin-bottom:14px;">
            <span style="display:inline-block;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:800;background:${orderBadge.bg};color:${orderBadge.text};border:1px solid ${orderBadge.border};margin-right:6px;">
              Status: ${escapeHtml(status)}
            </span>

            <span style="display:inline-block;padding:5px 12px;border-radius:999px;font-size:12px;font-weight:800;background:${payBadge.bg};color:${payBadge.text};border:1px solid ${payBadge.border};">
              Payment Status: ${escapeHtml(paymentStatus || 'Pending')}
            </span>
          </div>

          <div style="background:#0f0c08;border:1px solid rgba(251,191,36,0.25);border-radius:14px;padding:14px 16px;font-size:13px;line-height:1.7;">
            <div>
              <strong style="color:#fbbf24;">Vendor / Payout Source (Admin Only):</strong>
              <span style="font-weight:800;color:#fde68a;">${escapeHtml(adminVendorAttribution)}</span>
            </div>

            <div>
              <strong style="color:#fbbf24;">Customer Name:</strong>
              ${escapeHtml(safeCustomerName)}
            </div>

            <div>
              <strong style="color:#fbbf24;">Phone Number:</strong>
              ${escapeHtml(safeCustomerPhone)}
            </div>

            ${safeCustomerEmail ? `
              <div>
                <strong style="color:#fbbf24;">Customer Email:</strong>
                ${escapeHtml(safeCustomerEmail)}
              </div>
            ` : ''}

            <div>
              <strong style="color:#fbbf24;">Tracking Number:</strong>
              <span style="font-family:monospace;font-weight:800;color:#ffffff;">
                ${escapeHtml(safeTracking)}
              </span>
            </div>

            <div>
              <strong style="color:#fbbf24;">Items:</strong>
              ${escapeHtml(safeItems)}
            </div>

            <div>
              <strong style="color:#fbbf24;">Total Amount:</strong>
              <strong style="color:#fbbf24;">${escapeHtml(formattedAmount)}</strong>
            </div>

            <div>
              <strong style="color:#fbbf24;">Payment Status:</strong>
              ${escapeHtml(paymentStatus || 'Pending')}
            </div>

            <div>
              <strong style="color:#fbbf24;">Destination:</strong>
              ${escapeHtml(safeDestination)}
            </div>

            ${safeNote ? `
              <div>
                <strong style="color:#fbbf24;">Dispatch Note:</strong>
                <span style="color:#fde68a;">${escapeHtml(safeNote)}</span>
              </div>
            ` : ''}
          </div>

          <div style="margin-top:18px;text-align:center;">
            <a href="${escapeHtml(adminUrl)}" target="_blank" rel="noopener" style="display:inline-block;background:#f59e0b;color:#0d0c0a;font-weight:800;font-size:13px;text-decoration:none;padding:12px 22px;border-radius:12px;">
              Visit Dispatch Admin to Update Status →
            </a>
          </div>
        </div>
      </div>
    </div>
  `;

  try {
    const results = {};

    if (shouldSendAdmin && safeAdminEmail) {
      results.admin = await sendViaResend({
        to: safeAdminEmail,
        subject: adminSubject,
        html: adminHtml
      });
    }

    if (
      shouldSendCustomer &&
      safeCustomerEmail &&
      safeCustomerEmail.toLowerCase() !== safeAdminEmail.toLowerCase()
    ) {
      results.customer = await sendViaResend({
        to: safeCustomerEmail,
        subject: customerSubject,
        html: customerHtml
      });
    }

    const attempted = Object.values(results);

    const anySucceeded = attempted.some((r) => r?.ok);

    const allSucceeded =
      attempted.length > 0 &&
      attempted.every((r) => r?.ok);

    const statusCode = attempted.length === 0
      ? 200
      : (anySucceeded ? 200 : 500);

    return res.status(statusCode).json({
      ok: anySucceeded,
      sent: anySucceeded,
      skipped: attempted.length === 0,
      partial: anySucceeded && !allSucceeded,
      paused: emailPaused,
      message: attempted.length === 0
        ? 'No eligible email recipients; no email was sent'
        : anySucceeded
          ? 'Email notification processed successfully'
          : 'Email notification failed',
      results
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      sent: false,
      message: err.message || 'Email delivery failed'
    });
  }
}

// Escape HTML values safely.
function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Accept only HTTP and HTTPS links.
function sanitizeHttpUrl(rawUrl, fallbackUrl) {
  const candidate = String(rawUrl || '').trim();

  if (!candidate) return fallbackUrl;

  try {
    const parsed = new URL(candidate);

    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:'
    ) {
      return parsed.toString();
    }
  } catch {}

  return fallbackUrl;
}
