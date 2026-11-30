(function () {
  const BASE = './data';

  async function fetchJson(file, fallback) {
    try {
      const res = await fetch(`${BASE}/${file}?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return fallback;
      const data = await res.json();
      return data ?? fallback;
    } catch {
      return fallback;
    }
  }

  window.SekiflexStore = {
    async getProducts(includeInactive = false) {
      const list = await fetchJson('products.json', []);
      const arr = Array.isArray(list) ? list : [];
      return includeInactive ? arr : arr.filter(p => p.is_active !== false);
    },

    async getConfig() {
      const cfg = await fetchJson('store-config.json', {
        shipping_zones: [],
        store_settings: [],
        categories: []
      });
      return {
        shipping_zones: Array.isArray(cfg.shipping_zones) ? cfg.shipping_zones : [],
        store_settings: Array.isArray(cfg.store_settings) ? cfg.store_settings : [],
        categories: Array.isArray(cfg.categories) ? cfg.categories : []
      };
    },

    async isFreeShippingActive() {
      const cfg = await this.getConfig();
      const fs = cfg.store_settings.find(s => s.id === 'free_shipping');
      return Boolean(fs && fs.banner_active && String(fs.banner_text || '').includes('FREE_SHIPPING_ON'));
    },

    async getVendors(onlyApproved = false) {
      const list = await fetchJson('vendors.json', []);
      const arr = Array.isArray(list) ? list : [];
      return onlyApproved ? arr.filter(v => v.status === 'approved') : arr;
    },

    formatNaira(amount) {
      const num = Number(amount || 0);
      return '₦' + num.toLocaleString('en-NG');
    }
  };
})();
