(function () {
  const GH_PROXY_URL = 'https://sekiflex-collections.vercel.app/api/github';
  const EMAIL_PROXY_URL = 'https://sekiflex-collections.vercel.app/api/send-email';
  const STORE_ADMIN_PASS = '1465884925Ab!';
  const STORE_ADMIN_EMAIL = 'sekiflexcollections@gmail.com';
  const ORDERS_FILE = 'data/orders.json';
  const CUSTOMERS_FILE = 'data/customers.json';
  const VISITORS_FILE = 'data/visitors.json';
  const VENDORS_FILE = 'data/vendors.json';
  const VENDOR_PRODUCTS_FILE = 'data/vendor-products.json';
  const LOCAL_ORDERS_KEY = 'sekiflex_customer_orders_v1';
  const LOCAL_CUSTOMERS_KEY = 'sekiflex_customers_v1';
  const LOCAL_VISITORS_KEY = 'sekiflex_shared_visitors_v1';
  const LOCAL_VENDORS_KEY = 'sekiflex_vendors_v1';
  const LOCAL_VENDOR_PRODUCTS_KEY = 'sekiflex_vendor_products_v1';
  const LEGACY_LOCAL_VENDORS_KEY = 'sekiflex_local_vendors_v1';
  const LEGACY_LOCAL_VENDOR_PRODUCTS_KEY = 'sekiflex_local_vendor_products_v1';
  const ADMIN_PRODUCTS_CACHE_KEY = 'sekiflex_admin_vendor_products_cache_v1';
  const LOCAL_OTP_KEY = 'sekiflex_pending_otps_v1';
  const LOCAL_PRODUCTS_CACHE_KEY = 'sekiflex_products_cache';
  const DELETED_PRODUCTS_KEY = 'sekiflex_deleted_product_ids_v1';
  const SKF_IDB_NAME = 'sekiflex_admin_idb_v1';
  const SKF_IDB_STORE = 'products';
  const MAX_STORED_VISITORS = 500;
  const MAX_INLINE_DOC_CHARS = 650000; // ~485 KB base64 safe budget

  function withTimeout(promise, ms = 3500, fallbackValue = null) {
    return Promise.race([
      Promise.resolve().then(() => promise).catch(() => fallbackValue),
      new Promise(resolve => setTimeout(() => resolve(fallbackValue), ms))
    ]);
  }

  function readStoreProductsFromIdb() {
    return new Promise((resolve) => {
      if (!('indexedDB' in window)) return resolve([]);
      try {
        const req = indexedDB.open(SKF_IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(SKF_IDB_STORE)) {
            db.createObjectStore(SKF_IDB_STORE, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => {
          try {
            const db = req.result;
            const tx = db.transaction(SKF_IDB_STORE, 'readonly');
            const store = tx.objectStore(SKF_IDB_STORE);
            const getAllReq = store.getAll();
            getAllReq.onsuccess = () => resolve(Array.isArray(getAllReq.result) ? getAllReq.result : []);
            getAllReq.onerror = () => resolve([]);
          } catch {
            resolve([]);
          }
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  function getDeletedStoreProductIds() {
    try {
      const raw = JSON.parse(localStorage.getItem(DELETED_PRODUCTS_KEY) || '[]');
      return new Set(Array.isArray(raw) ? raw.map(String) : []);
    } catch {
      return new Set();
    }
  }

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

  function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
  }

  function normalizePhone(phone) {
    const digits = String(phone || '').replace(/\D+/g, '');
    if (digits.startsWith('234') && digits.length >= 13) {
      return '0' + digits.slice(3);
    }
    if (digits.length === 10 && !digits.startsWith('0')) {
      return '0' + digits;
    }
    return digits;
  }

  function simpleHash(str) {
    let h = 2166136261;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'h_' + (h >>> 0).toString(16);
  }

  function sanitizeDocField(val) {
    const s = String(val || '');
    if (!s) return '';
    if (s.startsWith('data:') && s.length > MAX_INLINE_DOC_CHARS) return '';
    return s;
  }

  function sanitizeVendorForStorage(v, stripHeavyDocs = false) {
    if (!v || typeof v !== 'object') return v;
    const cleanDocObj = (doc) => {
      if (!doc || typeof doc !== 'object') return doc;
      const url = stripHeavyDocs ? '' : sanitizeDocField(doc.url);
      const previewUrl = stripHeavyDocs ? '' : sanitizeDocField(doc.previewUrl);
      return {
        ...doc,
        url,
        previewUrl
      };
    };

    const uploaded = v.uploaded_documents && typeof v.uploaded_documents === 'object'
      ? {
          idDoc: cleanDocObj(v.uploaded_documents.idDoc),
          proofOfAddressDoc: cleanDocObj(v.uploaded_documents.proofOfAddressDoc),
          storeOrCacDoc: cleanDocObj(v.uploaded_documents.storeOrCacDoc)
        }
      : v.uploaded_documents;

    return {
      ...v,
      id_document_url: stripHeavyDocs ? '' : sanitizeDocField(v.id_document_url),
      proof_of_address_url: stripHeavyDocs ? '' : sanitizeDocField(v.proof_of_address_url),
      logo_url: stripHeavyDocs ? '' : sanitizeDocField(v.logo_url),
      uploaded_documents: uploaded
    };
  }

  function readArrayStorage(key) {
    try {
      const arr = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function writeArrayStorage(key, list) {
    const arr = Array.isArray(list) ? list : [];
    try {
      localStorage.setItem(key, JSON.stringify(arr));
      return true;
    } catch {
      if (key === LOCAL_VENDORS_KEY || key === LEGACY_LOCAL_VENDORS_KEY) {
        try {
          const slim = arr.map(v => sanitizeVendorForStorage(v, true));
          localStorage.setItem(key, JSON.stringify(slim));
          return true;
        } catch {}
      }
      return false;
    }
  }

  function dedupeByKey(items, keyFn) {
    const map = new Map();
    (Array.isArray(items) ? items : []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const key = String(keyFn(item) || '').trim().toLowerCase();
      if (!key) return;
      const prev = map.get(key) || {};
      map.set(key, { ...prev, ...item });
    });
    return Array.from(map.values());
  }

  function getLocalOrders() {
    return readArrayStorage(LOCAL_ORDERS_KEY);
  }

  function saveLocalOrders(list) {
    writeArrayStorage(LOCAL_ORDERS_KEY, list);
  }

  function getLocalCustomers() {
    return readArrayStorage(LOCAL_CUSTOMERS_KEY);
  }

  function saveLocalCustomers(list) {
    writeArrayStorage(LOCAL_CUSTOMERS_KEY, list);
  }

  function getLocalVisitors() {
    return readArrayStorage(LOCAL_VISITORS_KEY);
  }

  function saveLocalVisitors(list) {
    writeArrayStorage(LOCAL_VISITORS_KEY, (Array.isArray(list) ? list : []).slice(0, MAX_STORED_VISITORS));
  }

  function getLocalVendors() {
    const combined = [
      ...readArrayStorage(LEGACY_LOCAL_VENDORS_KEY),
      ...readArrayStorage(LOCAL_VENDORS_KEY)
    ];
    return dedupeByKey(combined, v => normalizeEmail(v.email) || v.id || v.store_name);
  }

  function saveLocalVendors(list) {
    const arr = Array.isArray(list) ? list : [];
    writeArrayStorage(LOCAL_VENDORS_KEY, arr);
    writeArrayStorage(LEGACY_LOCAL_VENDORS_KEY, arr);
  }

  function normalizeVendorProductRecord(p) {
    if (!p || typeof p !== 'object') return p;
    const rawStatus = String(p.status || p.approval_status || 'pending').trim().toLowerCase();
    const mappedStatus = rawStatus === 'pending_approval'
      ? 'pending'
      : (rawStatus === 'declined' ? 'rejected' : rawStatus);

    const explicitlyRejected =
      mappedStatus === 'rejected' ||
      mappedStatus === 'declined' ||
      p.is_approved === false ||
      p.approved === false ||
      p.is_active === false ||
      p.published === false;

    const isApproved = !explicitlyRejected && (
      p.is_approved === true ||
      p.approved === true ||
      mappedStatus === 'approved'
    );

    const finalStatus = isApproved
      ? 'approved'
      : (explicitlyRejected ? (mappedStatus === 'declined' ? 'rejected' : mappedStatus) : (mappedStatus || 'pending'));

    const vendorId = String(p.vendor_id || p.vendorId || '').trim();
    const vendorEmail = normalizeEmail(p.vendor_email || p.vendorEmail || '');
    const numericPrice = Number(p.base_price ?? p.price ?? 0) || 0;
    const categoryLabel = String(p.category || p.category_name || '').trim();
    const slugCat = categoryLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'vendor-items';
    const images = Array.isArray(p.images)
      ? p.images.filter(Boolean)
      : (p.image ? [p.image] : (p.image_url ? [p.image_url] : []));

    return {
      ...p,
      id: String(p.id || ('vprod_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6))),
      vendor_id: vendorId,
      vendorId: vendorId,
      vendor_email: vendorEmail,
      status: finalStatus,
      approval_status: finalStatus === 'pending' ? 'pending_approval' : finalStatus,
      is_approved: isApproved,
      approved: isApproved,
      is_active: isApproved,
      published: isApproved,
      base_price: numericPrice,
      category: categoryLabel || 'Vendor Marketplace',
      category_id: String(p.category_id || slugCat).trim(),
      images,
      image: images[0] || p.image || '',
      source: 'vendor'
    };
  }

  function isApprovedLiveVendorProduct(p) {
    if (!p || typeof p !== 'object' || p._deleted) return false;
    const norm = normalizeVendorProductRecord(p);
    return (
      norm.is_approved === true &&
      norm.approved === true &&
      norm.is_active === true &&
      norm.published === true &&
      String(norm.status || '').toLowerCase() === 'approved'
    );
  }

  function productMatchesVendorScope(prod, vendorId, vendorEmail) {
    if (!prod || typeof prod !== 'object') return false;
    const targetId = String(vendorId || '').trim();
    const targetEmail = normalizeEmail(vendorEmail || '');
    if (!targetId && !targetEmail) return true;

    const prodId = String(prod.vendor_id || prod.vendorId || '').trim();
    const prodEmail = normalizeEmail(prod.vendor_email || prod.vendorEmail || '');

    if (targetId && targetEmail) {
      return (Boolean(prodId) && prodId === targetId) || (Boolean(prodEmail) && prodEmail === targetEmail);
    }
    if (targetId) {
      return Boolean(prodId) && prodId === targetId;
    }
    return Boolean(prodEmail) && prodEmail === targetEmail;
  }

  function getLocalVendorProducts() {
    const combined = [
      ...readArrayStorage(LEGACY_LOCAL_VENDOR_PRODUCTS_KEY),
      ...readArrayStorage(LOCAL_VENDOR_PRODUCTS_KEY)
    ]
      .filter(p => p && typeof p === 'object' && p.id && !p._deleted)
      .map(normalizeVendorProductRecord);
    return dedupeByKey(combined, p => p.id);
  }

  function saveLocalVendorProducts(list) {
    const arr = (Array.isArray(list) ? list : [])
      .filter(p => p && typeof p === 'object' && p.id && !p._deleted)
      .map(normalizeVendorProductRecord);
    writeArrayStorage(LOCAL_VENDOR_PRODUCTS_KEY, arr);
    writeArrayStorage(LEGACY_LOCAL_VENDOR_PRODUCTS_KEY, arr);
    try {
      sessionStorage.setItem(ADMIN_PRODUCTS_CACHE_KEY, JSON.stringify(arr));
    } catch {}
  }

  function getPendingOtps() {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_OTP_KEY) || '{}') || {};
    } catch {
      return {};
    }
  }

  function savePendingOtps(map) {
    try {
      localStorage.setItem(LOCAL_OTP_KEY, JSON.stringify(map));
    } catch {}
  }

  async function readStaticJsonFallback(filePath) {
    try {
      const res = await fetch(`./${filePath}?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) return data;
        if (Array.isArray(data?.products)) return data.products;
      }
    } catch {}
    return [];
  }

  async function readGithubJsonFile(filePath) {
    try {
      const res = await withTimeout(
        fetch(GH_PROXY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            adminPass: STORE_ADMIN_PASS,
            path: `contents/${filePath}?ref=main&t=${Date.now()}`,
            method: 'GET',
            body: null
          })
        }),
        4000,
        null
      );
      if (!res) {
        const fallback = await readStaticJsonFallback(filePath);
        return { items: fallback, sha: null };
      }
      const data = await res.json().catch(() => ({}));
      let items = [];
      if (data && data.content) {
        try {
          const parsed = JSON.parse(decodeUtf8Base64(data.content));
          if (Array.isArray(parsed)) items = parsed;
          else if (Array.isArray(parsed?.products)) items = parsed.products;
        } catch {}
      }
      if (!items.length && !data?.sha) {
        const fallback = await readStaticJsonFallback(filePath);
        if (fallback.length) items = fallback;
      }
      return { items, sha: data?.sha || null };
    } catch {
      const fallback = await readStaticJsonFallback(filePath);
      return { items: fallback, sha: null };
    }
  }

  async function writeGithubJsonFile(filePath, items, sha, commitMessage) {
    const attemptPut = async (currentSha) => {
      const putBody = {
        message: commitMessage || `Update ${filePath}`,
        content: encodeUtf8Base64(JSON.stringify(items, null, 2)),
        branch: 'main'
      };
      if (currentSha) putBody.sha = currentSha;
      const res = await withTimeout(
        fetch(GH_PROXY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            adminPass: STORE_ADMIN_PASS,
            path: `contents/${filePath}`,
            method: 'PUT',
            body: putBody
          })
        }),
        5500,
        null
      );
      if (!res) throw new Error('GitHub write timed out');
      const data = await res.json().catch(() => ({}));
      return { res, data };
    };

    let { res, data } = await attemptPut(sha);
    if ((res.status === 409 || res.status === 422) && !res.ok) {
      const latest = await readGithubJsonFile(filePath);
      ({ res, data } = await attemptPut(latest?.sha || null));
    }

    if (!res.ok || data?.ok === false || data?.error) {
      throw new Error(data?.message || data?.error || `GitHub write failed (${res.status})`);
    }
    return data;
  }

  async function readGithubOrdersFile() {
    const { items, sha } = await readGithubJsonFile(ORDERS_FILE);
    return { orders: items, sha };
  }

  async function writeGithubOrdersFile(orders, sha, commitMessage) {
    return writeGithubJsonFile(ORDERS_FILE, orders, sha, commitMessage);
  }

  async function triggerOrderEmail(payload) {
    try {
      const res = await withTimeout(
        fetch(EMAIL_PROXY_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            adminEmail: STORE_ADMIN_EMAIL,
            ...payload
          })
        }),
        4000,
        null
      );
      if (!res) return { ok: false, error: 'email timeout' };
      return await res.json().catch(() => ({}));
    } catch (e) {
      return { ok: false, error: String(e?.message || e) };
    }
  }

  function mergeVendorRecords(localList, remoteList) {
    const map = new Map();
    [...(Array.isArray(localList) ? localList : []), ...(Array.isArray(remoteList) ? remoteList : [])].forEach(v => {
      if (!v || typeof v !== 'object') return;
      const key = normalizeEmail(v.email) || String(v.id || v.store_name || '').trim().toLowerCase();
      if (!key) return;
      const prev = map.get(key) || {};
      const mergedItem = { ...prev, ...v };
      mergedItem.id_document_url = v.id_document_url || prev.id_document_url || '';
      mergedItem.proof_of_address_url = v.proof_of_address_url || prev.proof_of_address_url || '';
      mergedItem.logo_url = v.logo_url || prev.logo_url || '';
      map.set(key, mergedItem);
    });

    return Array.from(map.values()).sort(
      (a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0)
    );
  }

  window.SekiflexStore = window.SekiflexStore || {};

  window.SekiflexStore.getVendors = async function () {
    const local = getLocalVendors();
    const { items: remote } = await withTimeout(
      readGithubJsonFile(VENDORS_FILE),
      3500,
      { items: [], sha: null }
    );
    const merged = mergeVendorRecords(local, remote);
    saveLocalVendors(merged);
    return merged;
  };

  window.SekiflexStore.saveVendor = async function (vendorObj) {
    const nowIso = new Date().toISOString();
    const cleanEmail = normalizeEmail(vendorObj.email);
    const existingList = getLocalVendors();
    const existing = existingList.find(
      v => (vendorObj.id && String(v.id) === String(vendorObj.id)) || (cleanEmail && normalizeEmail(v.email) === cleanEmail)
    ) || {};

    const nextStatus = vendorObj.status || existing.status || (vendorObj.is_approved === true ? 'approved' : 'pending');
    const isApproved = vendorObj.is_approved === true || String(nextStatus).toLowerCase() === 'approved';
    const isDeclined = vendorObj.is_declined === true || String(nextStatus).toLowerCase() === 'declined';

    const record = sanitizeVendorForStorage({
      ...existing,
      ...vendorObj,
      id: vendorObj.id || existing.id || ('vnd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
      email: cleanEmail || normalizeEmail(existing.email),
      phone: normalizePhone(vendorObj.phone || existing.phone),
      is_approved: isApproved,
      is_declined: isDeclined,
      status: nextStatus,
      created_at: existing.created_at || vendorObj.created_at || nowIso,
      updated_at: nowIso
    }, false);

    const local = existingList.filter(
      v => String(v.id) !== String(record.id) && (!record.email || normalizeEmail(v.email) !== record.email)
    );
    local.unshift(record);
    saveLocalVendors(local);

    let githubSynced = false;
    let githubError = '';

    try {
      const { items, sha } = await readGithubJsonFile(VENDORS_FILE);
      const filtered = items.filter(
        v => String(v.id) !== String(record.id) && (!record.email || normalizeEmail(v.email) !== record.email)
      );
      filtered.unshift(record);
      await writeGithubJsonFile(VENDORS_FILE, filtered, sha, `Save vendor ${record.store_name || record.email}`);
      githubSynced = true;
    } catch (e) {
      githubError = e?.message || String(e);
      console.warn('GitHub vendor write note:', githubError);
    }

    return { ...record, _githubSynced: githubSynced, _githubError: githubError };
  };

  window.SekiflexStore.updateVendor = async function (vendorId, updates) {
    const existingList = getLocalVendors();
    const target = existingList.find(
      v => String(v.id) === String(vendorId) || (normalizeEmail(vendorId) && normalizeEmail(v.email) === normalizeEmail(vendorId))
    );
    if (!target) return null;
    const nextVendor = {
      ...target,
      ...(updates || {}),
      updated_at: new Date().toISOString()
    };
    return window.SekiflexStore.saveVendor(nextVendor);
  };

  window.SekiflexStore.getVendorProducts = async function (options = {}) {
    const opts = options && typeof options === 'object' ? options : {};
    const targetVendorId = String(opts.vendorId || opts.vendor_id || '').trim();
    const targetEmail = normalizeEmail(opts.vendorEmail || opts.vendor_email || '');

    if (opts.strictOwner && !targetVendorId && !targetEmail) {
      return [];
    }

    const local = getLocalVendorProducts();
    const { items: rawRemote } = await withTimeout(
      readGithubJsonFile(VENDOR_PRODUCTS_FILE),
      3500,
      { items: [], sha: null }
    );
    const remote = (Array.isArray(rawRemote) ? rawRemote : [])
      .filter(p => p && typeof p === 'object' && p.id && !p._deleted)
      .map(normalizeVendorProductRecord);

    const map = new Map();
    [...local, ...remote].forEach(p => {
      const key = String(p.id);
      const prev = map.get(key) || {};
      const prevTime = new Date(prev.updated_at || prev.created_at || 0).getTime() || 0;
      const nextTime = new Date(p.updated_at || p.created_at || 0).getTime() || 0;
      map.set(key, normalizeVendorProductRecord(nextTime >= prevTime ? { ...prev, ...p } : { ...p, ...prev }));
    });

    let merged = Array.from(map.values()).sort(
      (a, b) => new Date(b.updated_at || b.created_at || 0) - new Date(a.updated_at || a.created_at || 0)
    );
    saveLocalVendorProducts(merged);

    if (targetVendorId || targetEmail) {
      merged = merged.filter(p => productMatchesVendorScope(p, targetVendorId, targetEmail));
    }

    if (opts.status) {
      const rawFilter = String(opts.status).toLowerCase();
      const targetStatus = rawFilter === 'pending_approval'
        ? 'pending'
        : (rawFilter === 'declined' ? 'rejected' : rawFilter);
      merged = merged.filter(p => String(p.status || 'pending').toLowerCase() === targetStatus);
    }
    if (opts.approvedOnly) {
      merged = merged.filter(isApprovedLiveVendorProduct);
    }
    return merged;
  };

  window.SekiflexStore.createVendorProduct = async function (prodObj) {
    const nowIso = new Date().toISOString();
    const existingList = getLocalVendorProducts();
    const existing = prodObj?.id
      ? existingList.find(p => String(p.id) === String(prodObj.id)) || {}
      : {};

    const resolvedVendorId = String(
      prodObj?.vendor_id || prodObj?.vendorId || existing?.vendor_id || existing?.vendorId || ''
    ).trim();
    const resolvedVendorEmail = normalizeEmail(
      prodObj?.vendor_email || prodObj?.vendorEmail || existing?.vendor_email || existing?.vendorEmail || ''
    );

    const record = normalizeVendorProductRecord({
      ...existing,
      ...prodObj,
      id: prodObj.id || existing.id || ('vprod_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)),
      vendor_id: resolvedVendorId,
      vendorId: resolvedVendorId,
      vendor_email: resolvedVendorEmail,
      is_approved: false,
      approved: false,
      is_active: false,
      published: false,
      status: 'pending',
      source: 'vendor',
      created_at: existing.created_at || prodObj.created_at || nowIso,
      updated_at: nowIso
    });

    const local = existingList.filter(p => String(p.id) !== String(record.id));
    local.unshift(record);
    saveLocalVendorProducts(local);

    try {
      const { items, sha } = await readGithubJsonFile(VENDOR_PRODUCTS_FILE);
      const remoteList = Array.isArray(items) ? items.map(normalizeVendorProductRecord) : [];
      const filtered = remoteList.filter(p => String(p.id) !== String(record.id));
      filtered.unshift(record);
      await writeGithubJsonFile(VENDOR_PRODUCTS_FILE, filtered, sha, `Submit vendor product ${record.name}`);
    } catch (e) {
      console.warn('GitHub vendor product write note:', e);
    }

    return record;
  };

  window.SekiflexStore.updateVendorProduct = async function (productId, updates) {
    const localAll = getLocalVendorProducts();
    let target = localAll.find(p => String(p.id) === String(productId));

    let remoteItems = [];
    let remoteSha = null;
    try {
      const remoteData = await withTimeout(readGithubJsonFile(VENDOR_PRODUCTS_FILE), 3500, { items: [], sha: null });
      remoteItems = Array.isArray(remoteData?.items) ? remoteData.items.map(normalizeVendorProductRecord) : [];
      remoteSha = remoteData?.sha || null;
      if (!target) {
        target = remoteItems.find(p => String(p.id) === String(productId));
      }
    } catch {}

    if (!target) return null;

    const rawNextStatus = String(updates?.status ?? updates?.approval_status ?? target.status ?? 'pending')
      .trim()
      .toLowerCase();
    const isRejectedOrDeclined =
      rawNextStatus === 'rejected' ||
      rawNextStatus === 'declined' ||
      updates?.is_approved === false ||
      updates?.approved === false ||
      updates?.is_active === false ||
      updates?.published === false;

    const isApproved = !isRejectedOrDeclined && (
      updates?.is_approved === true ||
      updates?.approved === true ||
      rawNextStatus === 'approved'
    );

    const nextProd = normalizeVendorProductRecord({
      ...target,
      ...(updates || {}),
      status: isApproved ? 'approved' : (isRejectedOrDeclined ? 'rejected' : rawNextStatus),
      approval_status: isApproved ? 'approved' : (isRejectedOrDeclined ? 'rejected' : 'pending_approval'),
      is_approved: isApproved,
      approved: isApproved,
      is_active: isApproved,
      published: isApproved,
      vendor_id: String(updates?.vendor_id ?? updates?.vendorId ?? target.vendor_id ?? target.vendorId ?? '').trim(),
      vendor_email: normalizeEmail(updates?.vendor_email ?? updates?.vendorEmail ?? target.vendor_email ?? target.vendorEmail ?? ''),
      updated_at: new Date().toISOString()
    });

    const nextLocal = localAll.filter(p => String(p.id) !== String(nextProd.id));
    nextLocal.unshift(nextProd);
    saveLocalVendorProducts(nextLocal);

    try {
      const filteredRemote = remoteItems.filter(p => String(p.id) !== String(nextProd.id));
      filteredRemote.unshift(nextProd);
      await writeGithubJsonFile(
        VENDOR_PRODUCTS_FILE,
        filteredRemote,
        remoteSha,
        `Update vendor product ${nextProd.id} -> ${nextProd.status}`
      );
    } catch (e) {
      console.error('GitHub vendor product update failed:', e);
      throw new Error(
        e?.message || 'Product status could not be saved to the online store.'
      );
    }

    return nextProd;
  };

  window.SekiflexStore.deleteVendorProduct = async function (productId) {
    const targetId = String(productId || '').trim();
    if (!targetId) return { ok: false, error: 'Missing product ID' };

    const nextLocal = getLocalVendorProducts().filter(p => String(p.id) !== targetId);
    saveLocalVendorProducts(nextLocal);

    let githubDeleted = false;
    try {
      const { items, sha } = await withTimeout(readGithubJsonFile(VENDOR_PRODUCTS_FILE), 3500, { items: [], sha: null });
      const remoteList = Array.isArray(items) ? items : [];
      const filteredRemote = remoteList.filter(p => String(p?.id || '') !== targetId);
      if (filteredRemote.length !== remoteList.length || sha) {
        await writeGithubJsonFile(VENDOR_PRODUCTS_FILE, filteredRemote, sha, `Delete vendor product ${targetId}`);
        githubDeleted = true;
      }
    } catch (e) {
      console.warn('GitHub vendor product delete note:', e);
    }

    return { ok: true, id: targetId, githubDeleted };
  };

  window.SekiflexStore.getProducts = async function () {
    const deletedIds = getDeletedStoreProductIds();

    let fileProducts = [];
    try {
      const res = await fetch(`./data/products.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) fileProducts = data;
        else if (Array.isArray(data?.products)) fileProducts = data.products;
      }
    } catch {}

    const idbStoreProducts = await readStoreProductsFromIdb();

    let cachedStoreProducts = [];
    try {
      const cached = JSON.parse(localStorage.getItem(LOCAL_PRODUCTS_CACHE_KEY) || '[]');
      if (Array.isArray(cached)) {
        cachedStoreProducts = cached.filter(p => p && typeof p === 'object' && p.source !== 'vendor');
      }
    } catch {}

    let approvedVendorProducts = [];
    try {
      approvedVendorProducts = await window.SekiflexStore.getVendorProducts({ approvedOnly: true });
    } catch {
      approvedVendorProducts = getLocalVendorProducts().filter(isApprovedLiveVendorProduct);
    }

    const mergedMap = new Map();

    fileProducts.forEach(p => {
      if (!p || typeof p !== 'object' || p.source === 'vendor') return;
      if (p.id && deletedIds.has(String(p.id))) return;
      const key = String(p.id || p.slug || p.name || '').trim().toLowerCase();
      if (key) mergedMap.set(key, p);
    });

    [...cachedStoreProducts, ...idbStoreProducts].forEach(p => {
      if (!p || typeof p !== 'object' || p.source === 'vendor') return;
      if (p.id && deletedIds.has(String(p.id))) return;
      const key = String(p.id || p.slug || p.name || '').trim().toLowerCase();
      if (!key) return;
      const existing = mergedMap.get(key);
      if (!existing) {
        mergedMap.set(key, p);
      } else {
        const existingTime = new Date(existing.updated_at || existing.created_at || 0).getTime() || 0;
        const cachedTime = new Date(p.updated_at || p.created_at || 0).getTime() || 0;
        const pImgs = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
        const exImgs = Array.isArray(existing.images) ? existing.images.filter(Boolean) : [];
        if (cachedTime >= existingTime) {
          mergedMap.set(key, {
            ...existing,
            ...p,
            images: pImgs.length ? pImgs : exImgs,
            image_url: p.image_url || existing.image_url || pImgs[0] || exImgs[0] || ''
          });
        } else if (!exImgs.length && pImgs.length) {
          mergedMap.set(key, { ...existing, images: pImgs, image_url: p.image_url || pImgs[0] });
        }
      }
    });

    const combinedStoreList = Array.from(mergedMap.values());
    try {
      const lightCache = combinedStoreList.map(p => {
        const imgs = Array.isArray(p.images) ? p.images.filter(Boolean) : [];
        const firstImg = imgs[0] || p.image_url || '';
        return {
          ...p,
          images: firstImg && !firstImg.startsWith('data:') ? [firstImg] : [],
          image_url: firstImg && !firstImg.startsWith('data:') ? firstImg : ''
        };
      });
      localStorage.setItem(LOCAL_PRODUCTS_CACHE_KEY, JSON.stringify(lightCache));
    } catch {}

    approvedVendorProducts.filter(isApprovedLiveVendorProduct).forEach(vp => {
      const normVp = normalizeVendorProductRecord(vp);
      const key = String(normVp.id || normVp.slug || normVp.name || '').trim().toLowerCase();
      if (key && !deletedIds.has(String(normVp.id))) {
        mergedMap.set(key, normVp);
      }
    });

    return Array.from(mergedMap.values());
  };

  window.SekiflexStore.getConfig = async function () {
    try {
      const res = await fetch(`./data/store-config.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) return await res.json();
    } catch {}
    return null;
  };

  window.SekiflexStore.getVisitors = async function () {
    const { items: remote } = await withTimeout(
      readGithubJsonFile(VISITORS_FILE),
      3500,
      { items: [], sha: null }
    );
    const local = getLocalVisitors();
    const map = new Map();
    [...local, ...remote].forEach(v => {
      if (!v || !v.session_id) return;
      map.set(String(v.session_id), { ...(map.get(String(v.session_id)) || {}), ...v });
    });

    const merged = Array.from(map.values())
      .sort((a, b) => new Date(b.last_seen_at || b.visited_at || 0) - new Date(a.last_seen_at || a.visited_at || 0))
      .slice(0, MAX_STORED_VISITORS);

    saveLocalVisitors(merged);
    return merged;
  };

  window.SekiflexStore.recordVisitor = async function (extra = {}) {
    let sid = '';
    try {
      sid = sessionStorage.getItem('sekiflex_visitor_sid') || '';
      if (!sid) {
        sid = 'v_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
        sessionStorage.setItem('sekiflex_visitor_sid', sid);
      }
    } catch {
      sid = 'v_' + Math.random().toString(36).slice(2, 10) + '_' + Date.now().toString(36);
    }

    const nowIso = new Date().toISOString();
    const entry = {
      id: 'vis_' + sid,
      session_id: sid,
      page: window.location.pathname || 'index.html',
      referrer: document.referrer || 'Direct',
      user_agent: navigator.userAgent || '',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
      language: navigator.language || '',
      visited_at: extra.visited_at || nowIso,
      last_seen_at: nowIso,
      ...extra
    };

    const local = getLocalVisitors();
    const idx = local.findIndex(v => String(v.session_id) === String(sid));
    if (idx >= 0) {
      local[idx] = { ...local[idx], ...entry, visited_at: local[idx].visited_at || entry.visited_at };
    } else {
      local.unshift(entry);
    }
    saveLocalVisitors(local);

    try {
      const { items, sha } = await readGithubJsonFile(VISITORS_FILE);
      const existingIdx = items.findIndex(v => String(v.session_id) === String(sid));
      let nextItems;
      if (existingIdx >= 0) {
        nextItems = [...items];
        nextItems[existingIdx] = {
          ...nextItems[existingIdx],
          ...entry,
          visited_at: nextItems[existingIdx].visited_at || entry.visited_at
        };
      } else {
        nextItems = [entry, ...items];
      }
      nextItems.sort((a, b) => new Date(b.last_seen_at || b.visited_at || 0) - new Date(a.last_seen_at || a.visited_at || 0));
      nextItems = nextItems.slice(0, MAX_STORED_VISITORS);
      await writeGithubJsonFile(VISITORS_FILE, nextItems, sha, `Visitor footprint ${sid}`);
      saveLocalVisitors(nextItems);
      return nextItems;
    } catch (e) {
      console.warn('GitHub visitor write error:', e);
      return local;
    }
  };

  window.SekiflexStore.getOrders = async function () {
    let remote = [];
    try {
      const { orders } = await withTimeout(readGithubOrdersFile(), 3500, { orders: [] });
      remote = Array.isArray(orders) ? orders : [];
    } catch {
      remote = await readStaticJsonFallback(ORDERS_FILE);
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
    const note = String(
      orderRecord.custom_note ||
      orderRecord.dispatch_note ||
      orderRecord.note ||
      ''
    ).trim();
    const normalized = {
      ...orderRecord,
      product_links: links,
      custom_note: note
    };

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
      orderItems: normalized.order_items || [],
      vendorNames: [...new Set(
        (normalized.order_items || [])
          .map(i => i.vendor_store_name)
          .filter(Boolean)
      )],
      productLinks: links,
      totalAmount: Number(normalized.total_amount || 0) || (Number(normalized.order_amount || 0) + Number(normalized.delivery_amount || 0)),
      status: normalized.status || 'Order processing',
      paymentStatus: normalized.payment_status || 'Awaiting payment',
      destination: normalized.destination || '',
      customNote: normalized.custom_note || ''
    });

    return normalized;
  };

  window.SekiflexStore.updateOrder = async function (trackingNumber, updates) {
    const code = String(trackingNumber || '').trim().toUpperCase();
    const { orders, sha } = await readGithubOrdersFile();
    let target = orders.find(o => String(o.tracking_number || '').toUpperCase() === code)
      || getLocalOrders().find(o => String(o.tracking_number || '').toUpperCase() === code)
      || { tracking_number: code };

    const mergedUpdates = { ...(updates || {}) };
    if (
      mergedUpdates.custom_note === undefined &&
      (mergedUpdates.dispatch_note !== undefined || mergedUpdates.note !== undefined)
    ) {
      mergedUpdates.custom_note = mergedUpdates.dispatch_note ?? mergedUpdates.note ?? '';
    }

    target = { ...target, ...mergedUpdates, updated_at: new Date().toISOString() };
    const links = Array.isArray(target.product_links)
      ? target.product_links
      : (Array.isArray(target.productLinks) ? target.productLinks : []);

    try {
      const nextRemote = orders.some(o => String(o.tracking_number || '').toUpperCase() === code)
        ? orders.map(o => String(o.tracking_number || '').toUpperCase() === code ? target : o)
        : [target, ...orders];
      await writeGithubOrdersFile(nextRemote, sha, `Update order ${code} -> ${target.status || 'updated'}`);
    } catch (e) {
      console.warn('GitHub order update note:', e);
    }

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

  window.SekiflexStore.getCustomers = async function () {
    const { items: remote } = await withTimeout(
      readGithubJsonFile(CUSTOMERS_FILE),
      3500,
      { items: [], sha: null }
    );
    const local = getLocalCustomers();
    const map = new Map();
    [...local, ...remote].forEach(c => {
      const key = normalizeEmail(c?.email) || normalizePhone(c?.phone);
      if (!key) return;
      map.set(key, { ...(map.get(key) || {}), ...c });
    });
    const merged = Array.from(map.values());
    saveLocalCustomers(merged);
    return merged;
  };

  window.SekiflexStore.findExistingCustomer = async function ({ email, phone }) {
    const cleanEmail = normalizeEmail(email);
    const cleanPhone = normalizePhone(phone);
    const customers = await window.SekiflexStore.getCustomers();

    const byEmail = cleanEmail
      ? customers.find(c => normalizeEmail(c.email) === cleanEmail)
      : null;
    const byPhone = cleanPhone
      ? customers.find(c => normalizePhone(c.phone) === cleanPhone)
      : null;

    if (byEmail && byPhone && normalizeEmail(byEmail.email) !== normalizeEmail(byPhone.email)) {
      return { exists: true, reason: 'both', customerByEmail: byEmail, customerByPhone: byPhone };
    }
    if (byEmail) {
      return { exists: true, reason: 'email', customer: byEmail };
    }
    if (byPhone) {
      return { exists: true, reason: 'phone', customer: byPhone };
    }
    return { exists: false, reason: null, customer: null };
  };

  window.SekiflexStore.sendEmailCode = async function ({ email, purpose = 'signup', name = '' }) {
    const cleanEmail = normalizeEmail(email);
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const otps = getPendingOtps();
    otps[`${purpose}:${cleanEmail}`] = {
      code,
      expiresAt: Date.now() + 15 * 60 * 1000
    };
    savePendingOtps(otps);

    const emailResult = await triggerOrderEmail({
      type: purpose === 'reset_password' ? 'password_reset_code' : 'signup_verification_code',
      customerEmail: cleanEmail,
      customerName: name || 'Valued Customer',
      verificationCode: code,
      otpCode: code,
      purpose
    });

    return {
      ok: true,
      code,
      emailDispatched: Boolean(emailResult && (emailResult.ok || emailResult.success || emailResult.id))
    };
  };

  window.SekiflexStore.verifyEmailCode = function ({ email, code, purpose = 'signup' }) {
    const cleanEmail = normalizeEmail(email);
    const cleanCode = String(code || '').trim();
    if (!cleanCode) return { valid: false, message: 'Please enter the verification code.' };

    const otps = getPendingOtps();
    const record = otps[`${purpose}:${cleanEmail}`];
    if (!record) {
      return { valid: false, message: 'No active verification code found. Please tap Resend Code.' };
    }
    if (Date.now() > Number(record.expiresAt || 0)) {
      delete otps[`${purpose}:${cleanEmail}`];
      savePendingOtps(otps);
      return { valid: false, message: 'Verification code expired. Please request a new code.' };
    }
    if (String(record.code) !== cleanCode) {
      return { valid: false, message: 'Incorrect verification code. Please check your email and try again.' };
    }
    return { valid: true };
  };

  window.SekiflexStore.registerCustomer = async function ({ name, email, phone, password }) {
    const cleanEmail = normalizeEmail(email);
    const cleanPhone = normalizePhone(phone);
    const cleanName = String(name || '').trim();

    const check = await window.SekiflexStore.findExistingCustomer({ email: cleanEmail, phone: cleanPhone });
    if (check.exists) {
      return {
        ok: false,
        duplicate: true,
        reason: check.reason,
        message: check.reason === 'phone'
          ? 'This phone number is already registered. Please log in or reset your password.'
          : 'This email address is already registered. Please log in or reset your password.'
      };
    }

    const record = {
      id: 'cust_' + Date.now(),
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      passwordHash: simpleHash(password),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    const local = getLocalCustomers().filter(c => normalizeEmail(c.email) !== cleanEmail);
    local.unshift(record);
    saveLocalCustomers(local);

    try {
      const { items, sha } = await readGithubJsonFile(CUSTOMERS_FILE);
      const filtered = items.filter(c => normalizeEmail(c.email) !== cleanEmail);
      filtered.unshift(record);
      await writeGithubJsonFile(CUSTOMERS_FILE, filtered, sha, `Register customer ${cleanEmail}`);
    } catch (e) {
      console.warn('GitHub customer write error:', e);
    }

    const otps = getPendingOtps();
    delete otps[`signup:${cleanEmail}`];
    savePendingOtps(otps);

    return { ok: true, customer: record };
  };

  window.SekiflexStore.loginCustomer = async function ({ email, password }) {
    const cleanEmail = normalizeEmail(email);
    const customers = await window.SekiflexStore.getCustomers();
    const match = customers.find(c => normalizeEmail(c.email) === cleanEmail);

    if (!match) {
      return { ok: false, message: 'No account found with that email. Please register first.' };
    }
    if (match.passwordHash && match.passwordHash !== simpleHash(password)) {
      return { ok: false, message: 'Incorrect password. Use Forgot Password if you need a reset code.' };
    }
    return { ok: true, customer: match };
  };

  window.SekiflexStore.resetCustomerPassword = async function ({ email, code, newPassword }) {
    const cleanEmail = normalizeEmail(email);
    const verify = window.SekiflexStore.verifyEmailCode({
      email: cleanEmail,
      code,
      purpose: 'reset_password'
    });
    if (!verify.valid) {
      return { ok: false, message: verify.message };
    }

    const customers = await window.SekiflexStore.getCustomers();
    const existing = customers.find(c => normalizeEmail(c.email) === cleanEmail);
    if (!existing) {
      return { ok: false, message: 'No account found with this email address.' };
    }

    const updated = {
      ...existing,
      passwordHash: simpleHash(newPassword),
      updated_at: new Date().toISOString()
    };

    const local = getLocalCustomers().map(c => normalizeEmail(c.email) === cleanEmail ? updated : c);
    if (!local.some(c => normalizeEmail(c.email) === cleanEmail)) local.unshift(updated);
    saveLocalCustomers(local);

    try {
      const { items, sha } = await readGithubJsonFile(CUSTOMERS_FILE);
      const nextRemote = items.some(c => normalizeEmail(c.email) === cleanEmail)
        ? items.map(c => normalizeEmail(c.email) === cleanEmail ? updated : c)
        : [updated, ...items];
      await writeGithubJsonFile(CUSTOMERS_FILE, nextRemote, sha, `Reset password for ${cleanEmail}`);
    } catch (e) {
      console.warn('GitHub password reset write error:', e);
    }

    const otps = getPendingOtps();
    delete otps[`reset_password:${cleanEmail}`];
    savePendingOtps(otps);

    return { ok: true, customer: updated };
  };
})();
