(function () {
  const GH_PROXY_URL = 'https://sekiflex-collections.vercel.app/api/github';
  const EMAIL_PROXY_URL = 'https://sekiflex-collections.vercel.app/api/send-email';
  const STORE_ADMIN_PASS = '1465884925Ab!';
  const STORE_ADMIN_EMAIL = 'Sekiflexcollections@gmail.com';
  const ORDERS_FILE = 'data/orders.json';
  const LOCAL_ORDERS_KEY = 'sekiflex_customer_orders_v1';

  function encodeUtf8Base64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function decodeUtf8Base64(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function getLocalOrders() {
    try {
      const arr = JSON.parse(localStorage.getItem(LOCAL_ORDERS_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveLocalOrders(list) {
    try {
      localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(list));
    } catch {}
  }

  async function readGithubOrdersFile() {
    const res = await fetch(GH_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adminPass: STORE_ADMIN_PASS,
        path: `contents/${ORDERS_FILE}?ref=main&t=${Date.now()}`,
        method: 'GET',
        body: null
      })
    });
    const data = await res.json().catch(() => ({}));
    let orders = [];
    if (data && data.content) {
      try {
        const parsed = JSON.parse(decodeUtf8Base64(data.content));
        if (Array.isArray(parsed)) orders = parsed;
      } catch {}
    }
    return { orders, sha: data?.sha || null };
  }

  async function writeGithubOrdersFile(orders, sha, commitMessage) {
    const putBody = {
      message: commitMessage || 'Update Sekiflex orders',
      content: encodeUtf8Base64(JSON.stringify(orders, null, 2)),
      branch: 'main'
    };
    if (sha) putBody.sha = sha;
    const res = await fetch(GH_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adminPass: STORE_ADMIN_PASS,
        path: `contents/${ORDERS_FILE}`,
        method: 'PUT',
        body: putBody
      })
    });
    return res.json().catch(() => ({}));
  }

  async function triggerOrderEmail(payload) {
    const res = await fetch(EMAIL_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        adminEmail: STORE_ADMIN_EMAIL,
        ...payload
      })
    });
    return res.json().catch(() => ({}));
  }

  window.SekiflexStore = window.SekiflexStore || {};

  window.SekiflexStore.getProducts = async function () {
    try {
      const res = await fetch(`./data/products.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.products)) return data.products;
      }
    } catch {}
    return JSON.parse(localStorage.getItem('sekiflex_products_cache') || '[]');
  };

  window.SekiflexStore.getConfig = async function () {
    try {
      const res = await fetch(`./data/store-config.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) return await res.json();
    } catch {}
    return null;
  };

  window.SekiflexStore.getOrders = async function () {
    let remote = [];
    try {
      const { orders } = await readGithubOrdersFile();
      remote = orders;
    } catch {
      try {
        const res = await fetch(`./${ORDERS_FILE}?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) remote = await res.json();
      } catch {}
    }
    const local = getLocalOrders();
    const merged = [...(Array.isArray(remote) ? remote : []), ...local];
    const seen = new Set();
    const unique = merged.filter(o => {
      const code = String(o?.tracking_number || '').trim().toUpperCase();
      if (!code || seen.has(code)) return false;
      seen.add(code);
      return true;
    });
    saveLocalOrders(unique);
    return unique;
  };

  window.SekiflexStore.createOrder = async function (orderRecord) {
    const links = Array.isArray(orderRecord.product_links)
      ? orderRecord.product_links
      : (Array.isArray(orderRecord.productLinks) ? orderRecord.productLinks : []);
    const normalized = { ...orderRecord, product_links: links };

    const local = getLocalOrders().filter(o => o.tracking_number !== normalized.tracking_number);
    local.unshift(normalized);
    saveLocalOrders(local);

    try {
      const { orders, sha } = await readGithubOrdersFile();
      const filtered = orders.filter(o => o.tracking_number !== normalized.tracking_number);
      filtered.unshift(normalized);
      await writeGithubOrdersFile(filtered, sha, `New order ${normalized.tracking_number}`);
    } catch (e) {
      console.warn('GitHub order write error:', e);
    }

    await triggerOrderEmail({
      type: 'new_order',
      customerEmail: normalized.customer_email || '',
      customerName: normalized.customer_name || 'Valued Customer',
      customerPhone: normalized.customer_phone || '',
      trackingNumber: normalized.tracking_number,
      items: normalized.package_description || '',
      productLinks: links,
      totalAmount: Number(normalized.total_amount || 0) || (Number(normalized.order_amount || 0) + Number(normalized.delivery_amount || 0)),
      status: normalized.status || 'Order processing',
      paymentStatus: normalized.payment_status || 'Awaiting payment',
      destination: normalized.destination || ''
    });

    return normalized;
  };

  window.SekiflexStore.updateOrder = async function (trackingNumber, updates) {
    const code = String(trackingNumber || '').trim().toUpperCase();
    const { orders, sha } = await readGithubOrdersFile();
    let target = orders.find(o => String(o.tracking_number || '').toUpperCase() === code)
      || getLocalOrders().find(o => String(o.tracking_number || '').toUpperCase() === code)
      || { tracking_number: code };

    target = { ...target, ...updates, updated_at: new Date().toISOString() };
    const links = Array.isArray(target.product_links)
      ? target.product_links
      : (Array.isArray(target.productLinks) ? target.productLinks : []);

    const nextRemote = orders.some(o => String(o.tracking_number || '').toUpperCase() === code)
      ? orders.map(o => String(o.tracking_number || '').toUpperCase() === code ? target : o)
      : [target, ...orders];
    await writeGithubOrdersFile(nextRemote, sha, `Update order ${code} -> ${target.status || 'updated'}`);

    const nextLocal = getLocalOrders().some(o => String(o.tracking_number || '').toUpperCase() === code)
      ? getLocalOrders().map(o => String(o.tracking_number || '').toUpperCase() === code ? target : o)
      : [target, ...getLocalOrders()];
    saveLocalOrders(nextLocal);

    await triggerOrderEmail({
      type: 'status_update',
      customerEmail: target.customer_email || '',
      customerName: target.customer_name || 'Valued Customer',
      customerPhone: target.customer_phone || '',
      trackingNumber: code,
      items: target.package_description || '',
      productLinks: links,
      totalAmount: Number(target.total_amount || 0) || (Number(target.order_amount || 0) + Number(target.delivery_amount || 0)),
      status: target.status || 'Order processing',
      paymentStatus: target.payment_status || '',
      destination: target.destination || '',
      customNote: target.custom_note || ''
    });

    return target;
  };
})();
