(() => {
  if (window.__skfUiGuardLoaded) return;
  window.__skfUiGuardLoaded = true;

  let pendingLeave = null;
  let leavingConfirmed = false;
  let barTimer = null;
  let hideTimer = null;
  const activeSpinnerCleanups = new Map();

  // 1. Add styles for top loading bar, button press pulse, spinner, and leave modal
  const style = document.createElement("style");
  style.textContent = `
    #skfTopLoader {
      position: fixed;
      top: 0;
      left: 0;
      height: 3px;
      width: 0%;
      z-index: 99999;
      pointer-events: none;
      opacity: 0;
      background: linear-gradient(90deg, #f59e0b, #fde047, #fbbf24);
      box-shadow: 0 0 10px rgba(251, 191, 36, 0.85);
      transition: width 0.25s ease, opacity 0.2s ease;
    }
    .skf-tap-pulse {
      transform: scale(0.97) !important;
      filter: brightness(1.12);
    }
    @keyframes skfSpinRing {
      to {
        transform: rotate(360deg);
      }
    }
    .skf-btn-spinner {
      display: inline-block;
      width: 13px;
      height: 13px;
      margin-left: 7px;
      vertical-align: -2px;
      border: 2px solid currentColor;
      border-right-color: transparent;
      border-radius: 9999px;
      animation: skfSpinRing 0.7s linear infinite;
    }
    #skfLeaveOverlay {
      position: fixed;
      inset: 0;
      z-index: 99998;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      background: rgba(0, 0, 0, 0.82);
      backdrop-filter: blur(4px);
    }
    #skfLeaveOverlay.skf-open {
      display: flex;
    }
    #skfLeaveBox {
      width: 100%;
      max-width: 360px;
      background: #14110c;
      color: #f5f5f4;
      border: 2px solid rgba(251, 191, 36, 0.5);
      border-radius: 24px;
      padding: 20px;
      text-align: center;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.85);
      font-family: inherit;
    }
    #skfLeaveTitle {
      margin: 8px 0 6px;
      font-size: 18px;
      font-weight: 800;
      color: #fbbf24;
    }
    #skfLeaveText {
      margin: 0 0 16px;
      font-size: 13px;
      line-height: 1.5;
      color: #d6d3d1;
    }
    .skf-leave-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    #skfStayHereBtn {
      padding: 10px 12px;
      border: none;
      border-radius: 12px;
      background: #f59e0b;
      color: #0c0a09;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
    }
    #skfConfirmLeaveBtn {
      padding: 10px 12px;
      border: 1px solid rgba(244, 63, 94, 0.5);
      border-radius: 12px;
      background: rgba(76, 5, 25, 0.9);
      color: #fecdd3;
      font-size: 12px;
      font-weight: 800;
      cursor: pointer;
    }
  `;
  document.head.appendChild(style);

  // 2. Create top loading bar & leave confirmation modal
  const loader = document.createElement("div");
  loader.id = "skfTopLoader";
  loader.setAttribute("aria-hidden", "true");
  document.body.appendChild(loader);

  const overlay = document.createElement("div");
  overlay.id = "skfLeaveOverlay";
  overlay.innerHTML = `
    <div id="skfLeaveBox" role="dialog" aria-modal="true" aria-labelledby="skfLeaveTitle">
      <div style="font-size:24px;">⚠️</div>
      <h3 id="skfLeaveTitle">Leaving Sekiflex Collections?</h3>
      <p id="skfLeaveText">You are about to open an outside link or leave Sekiflex Collections. Do you want to continue?</p>
      <div class="skf-leave-actions">
        <button type="button" id="skfStayHereBtn">Stay Here</button>
        <button type="button" id="skfConfirmLeaveBtn">Yes, Leave</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  function clearButtonSpinner(el) {
    if (!el || !activeSpinnerCleanups.has(el)) return;
    const entry = activeSpinnerCleanups.get(el);
    clearTimeout(entry.timer);
    if (entry.spinner && entry.spinner.parentNode) {
      entry.spinner.parentNode.removeChild(entry.spinner);
    }
    activeSpinnerCleanups.delete(el);
  }

  function clearAllButtonSpinners() {
    Array.from(activeSpinnerCleanups.keys()).forEach((el) => clearButtonSpinner(el));
  }

  function shouldShowActionSpinner(el) {
    if (!el || el.closest("#skfLeaveOverlay")) return false;
    const tag = (el.tagName || "").toLowerCase();
    const type = (el.getAttribute && el.getAttribute("type") || "").toLowerCase();
    const text = (el.textContent || "").toLowerCase();
    const href = (el.getAttribute && el.getAttribute("href") || "").toLowerCase();
    const onclickAttr = (el.getAttribute && el.getAttribute("onclick") || "").toLowerCase();

    if (tag === "button" && type === "submit") return true;
    if (text.includes("checkout") || onclickAttr.includes("checkout")) return true;
    if (text.includes("marketplace hub") || href.includes("vendor.html") || onclickAttr.includes("vendor.html")) return true;
    if (href && !href.startsWith("#") && !href.startsWith("javascript:") && !href.startsWith("mailto:") && !href.startsWith("tel:")) {
      return true;
    }
    return false;
  }

  function attachActionSpinner(el) {
    if (!shouldShowActionSpinner(el)) return;
    clearButtonSpinner(el);

    const spinner = document.createElement("span");
    spinner.className = "skf-btn-spinner";
    spinner.setAttribute("aria-hidden", "true");
    el.appendChild(spinner);

    const timer = setTimeout(() => {
      clearButtonSpinner(el);
    }, 5000);

    activeSpinnerCleanups.set(el, { spinner, timer });
  }

  function triggerLoadingFeedback(el) {
    clearTimeout(barTimer);
    clearTimeout(hideTimer);

    loader.style.opacity = "1";
    loader.style.width = "35%";

    barTimer = setTimeout(() => {
      loader.style.width = "80%";
    }, 120);

    hideTimer = setTimeout(() => {
      loader.style.width = "100%";
      setTimeout(() => {
        loader.style.opacity = "0";
        loader.style.width = "0%";
      }, 180);
    }, 550);

    if (el && el.classList) {
      el.classList.add("skf-tap-pulse");
      setTimeout(() => el.classList.remove("skf-tap-pulse"), 220);
      attachActionSpinner(el);
    }
  }

  function isExternalUrl(href) {
    const val = String(href || "").trim();
    if (!val || val.startsWith("#") || val.startsWith("javascript:") || val.startsWith("tel:") || val.startsWith("mailto:")) {
      return false;
    }
    try {
      const url = new URL(val, window.location.origin);
      return url.origin !== window.location.origin;
    } catch {
      return false;
    }
  }

  function openLeaveModal(targetInfo) {
    pendingLeave = targetInfo || null;
    overlay.classList.add("skf-open");
  }

  function closeLeaveModal() {
    pendingLeave = null;
    overlay.classList.remove("skf-open");
    clearAllButtonSpinners();
  }

  document.getElementById("skfStayHereBtn").addEventListener("click", closeLeaveModal);

  document.getElementById("skfConfirmLeaveBtn").addEventListener("click", () => {
    const next = pendingLeave;
    leavingConfirmed = true;
    closeLeaveModal();

    if (next && next.href) {
      if (next.target === "_blank") {
        window.open(next.href, "_blank", "noopener");
        setTimeout(() => {
          leavingConfirmed = false;
        }, 400);
      } else {
        window.location.href = next.href;
      }
      return;
    }

    try {
      window.history.back();
    } catch {
      leavingConfirmed = false;
    }
  });

  window.addEventListener("pageshow", () => {
    clearAllButtonSpinners();
  });

  // 3. Listen for clicks across the page
  document.addEventListener("click", (event) => {
    const interactive = event.target.closest("button, a, [role='button'], [onclick]");
    if (interactive) {
      triggerLoadingFeedback(interactive);
    }

    const link = event.target.closest("a[href]");
    if (!link) return;

    const rawHref = link.getAttribute("href") || "";
    if (isExternalUrl(rawHref) && !leavingConfirmed) {
      event.preventDefault();
      event.stopPropagation();
      openLeaveModal({
        href: link.href,
        target: link.getAttribute("target") || "_self"
      });
    }
  }, true);
})();
