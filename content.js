(() => {
  const UI_ID = "pgh-root-v02";
  const BUTTON_ID = "pgh-fab-v02";
  const BULK_SNAPSHOT_KEY = "lastBulkScanV02";
  let modalOpen = false;
  let bulkState = null;

  injectFloatingButton();

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "OPEN_HARVESTER") openHarvester();
  });

  function injectFloatingButton() {
    if (document.getElementById(BUTTON_ID)) return;
    document.getElementById("pgh-fab-v01")?.remove();
    const button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.title = "Extract Pinterest pins from Gmail";
    button.textContent = "📌 Harvester";
    button.addEventListener("click", openHarvester);
    document.documentElement.appendChild(button);
  }

  async function openHarvester() {
    if (modalOpen) return;
    const pins = scanPinterestPins();
    const { downloadedKeys = {}, [BULK_SNAPSHOT_KEY]: lastBulkScan = null } = await chrome.storage.local.get([
      "downloadedKeys",
      BULK_SNAPSHOT_KEY
    ]);
    pins.forEach((pin) => (pin.duplicate = Boolean(downloadedKeys[pin.key])));
    renderMainModal(pins, lastBulkScan, downloadedKeys);
  }

  function scanPinterestPins() {
    const seen = new Map();
    const images = [...document.images];

    for (const img of images) {
      if (!isRendered(img)) continue;
      const candidates = [
        img.getAttribute("data-original-src"),
        img.getAttribute("data-src"),
        img.currentSrc,
        img.src,
        img.getAttribute("src")
      ].filter(Boolean);

      let originalUrl = null;
      for (const candidate of candidates) {
        const recovered = recoverOriginalUrl(candidate);
        if (isPinterestContentImage(recovered)) {
          originalUrl = recovered;
          break;
        }
      }
      if (!originalUrl) continue;

      const width = img.naturalWidth || Number(img.getAttribute("width")) || 0;
      const height = img.naturalHeight || Number(img.getAttribute("height")) || 0;
      if ((width && width < 120) || (height && height < 120)) continue;

      const key = canonicalPinterestKey(originalUrl);
      if (!key || seen.has(key)) continue;

      const anchor = img.closest("a");
      const title = cleanTitle(
        anchor?.getAttribute("title") ||
        img.getAttribute("alt") ||
        anchor?.getAttribute("aria-label") ||
        `Pinterest pin ${seen.size + 1}`
      );

      seen.set(key, {
        key,
        title,
        originalUrl,
        previewUrl: img.currentSrc || img.src || originalUrl,
        pinUrl: anchor?.href || "",
        duplicate: false
      });
    }
    return [...seen.values()];
  }

  function recoverOriginalUrl(input) {
    let value = String(input || "").replace(/&amp;/g, "&");
    const hashHttp = value.match(/#(https?:\/\/.*)$/i);
    if (hashHttp) value = hashHttp[1];

    for (let i = 0; i < 2; i++) {
      if (/https?%3A%2F%2F/i.test(value)) {
        try { value = decodeURIComponent(value); } catch (_) { break; }
      }
    }

    const embeddedPinterest = value.match(/https?:\/\/i\.pinimg\.com\/[A-Za-z0-9_./%-]+/i);
    if (embeddedPinterest) value = embeddedPinterest[0];
    return value.split(/[?#]/)[0];
  }

  function isPinterestContentImage(url) {
    if (!/^https?:\/\/i\.pinimg\.com\//i.test(url || "")) return false;
    const lower = url.toLowerCase();
    if (lower.includes("/email/") || lower.includes("/notifications/") || lower.includes("logo")) return false;
    return /\/(?:originals|\d+x)\//i.test(url);
  }

  function canonicalPinterestKey(url) {
    try {
      const parts = new URL(url).pathname.split("/").filter(Boolean);
      if (parts.length < 2) return null;
      return parts.slice(1).join("/").toLowerCase();
    } catch (_) {
      return null;
    }
  }

  function getEmailSubject() {
    const selectors = ["h2.hP", "h2[data-thread-perm-id]", "h2[role='heading']"];
    for (const selector of selectors) {
      const nodes = [...document.querySelectorAll(selector)].filter(isRendered);
      const text = nodes.at(-1)?.textContent?.trim();
      if (text) return text;
    }
    return "Pinterest Email";
  }

  function getEmailIdentity() {
    const hash = location.hash || "";
    const idMatch = hash.match(/\/([a-f0-9]{12,})(?:[/?]|$)/i);
    if (idMatch) return idMatch[1].toLowerCase();
    const pins = scanPinterestPins();
    return `${getEmailSubject()}|${pins[0]?.key || hash}`;
  }

  function renderMainModal(pins, lastBulkScan, downloadedKeys) {
    modalOpen = true;
    document.getElementById(UI_ID)?.remove();
    const subject = getEmailSubject();
    const root = document.createElement("div");
    root.id = UI_ID;
    root.innerHTML = `
      <div class="pgh-backdrop"></div>
      <section class="pgh-panel" role="dialog" aria-modal="true" aria-label="Pinterest Gmail Harvester">
        <header class="pgh-header">
          <div>
            <div class="pgh-eyebrow">PINTEREST GMAIL HARVESTER · V0.2</div>
            <h2>Knowledge Harvester</h2>
          </div>
          <button class="pgh-close" title="Close" aria-label="Close">×</button>
        </header>
        <div class="pgh-tabs">
          <button class="pgh-tab is-active" data-tab="single">Current email</button>
          <button class="pgh-tab" data-tab="bulk">Bulk scan</button>
        </div>
        <div class="pgh-tab-body pgh-single-body"></div>
        <div class="pgh-tab-body pgh-bulk-body" hidden></div>
      </section>
    `;
    document.documentElement.appendChild(root);

    root.querySelector(".pgh-close").addEventListener("click", closeModal);
    root.querySelector(".pgh-backdrop").addEventListener("click", closeModal);
    root.querySelectorAll(".pgh-tab").forEach((button) => {
      button.addEventListener("click", () => switchTab(root, button.dataset.tab));
    });

    renderSingleTab(root, pins, subject);
    renderBulkTab(root, lastBulkScan, downloadedKeys);
  }

  function switchTab(root, tab) {
    root.querySelectorAll(".pgh-tab").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === tab));
    root.querySelector(".pgh-single-body").hidden = tab !== "single";
    root.querySelector(".pgh-bulk-body").hidden = tab !== "bulk";
  }

  function renderSingleTab(root, pins, subject) {
    const body = root.querySelector(".pgh-single-body");
    if (!pins.length) {
      body.innerHTML = `<div class="pgh-empty"><strong>No Pinterest pins found in this open email.</strong><span>Open a Pinterest recommendation email, then try again.</span></div>`;
      return;
    }

    body.innerHTML = `
      <div class="pgh-subhead">
        <div><strong>${escapeHtml(subject)}</strong><span class="pgh-single-stats"></span></div>
      </div>
      <div class="pgh-toolbar">
        <label><input type="checkbox" class="pgh-select-new" checked> Select new pins</label>
        <button class="pgh-small pgh-select-everything">Select all</button>
        <button class="pgh-small pgh-select-none">None</button>
      </div>
      <div class="pgh-list"></div>
      <footer class="pgh-footer">
        <div class="pgh-note">Best available resolution · local duplicate history</div>
        <button class="pgh-download">Download selected</button>
      </footer>
    `;

    const list = body.querySelector(".pgh-list");
    pins.forEach((pin, index) => {
      const row = document.createElement("label");
      row.className = `pgh-pin${pin.duplicate ? " is-duplicate" : ""}`;
      row.innerHTML = `
        <input class="pgh-pin-check" type="checkbox" data-index="${index}" ${pin.duplicate ? "" : "checked"}>
        <img src="${escapeAttr(pin.previewUrl)}" alt="" loading="lazy">
        <div class="pgh-pin-copy">
          <strong>${escapeHtml(pin.title || `Pin ${index + 1}`)}</strong>
          <span>${pin.duplicate ? "Already downloaded" : "New pin"}</span>
        </div>
      `;
      list.appendChild(row);
    });

    const update = () => {
      const selected = body.querySelectorAll(".pgh-pin-check:checked").length;
      const duplicates = pins.filter((p) => p.duplicate).length;
      body.querySelector(".pgh-single-stats").textContent = `${pins.length} unique · ${duplicates} downloaded before · ${selected} selected`;
      const button = body.querySelector(".pgh-download");
      button.textContent = `Download ${selected} pin${selected === 1 ? "" : "s"}`;
      button.disabled = selected === 0;
    };

    body.addEventListener("change", (event) => {
      if (event.target.classList.contains("pgh-select-new")) {
        body.querySelectorAll(".pgh-pin-check").forEach((box) => {
          const pin = pins[Number(box.dataset.index)];
          box.checked = event.target.checked && !pin.duplicate;
        });
      }
      update();
    });
    body.querySelector(".pgh-select-everything").addEventListener("click", () => {
      body.querySelectorAll(".pgh-pin-check").forEach((box) => (box.checked = true));
      update();
    });
    body.querySelector(".pgh-select-none").addEventListener("click", () => {
      body.querySelectorAll(".pgh-pin-check").forEach((box) => (box.checked = false));
      update();
    });
    body.querySelector(".pgh-download").addEventListener("click", () => downloadSingle(body, pins, subject));
    update();
  }

  function renderBulkTab(root, lastBulkScan, downloadedKeys) {
    const body = root.querySelector(".pgh-bulk-body");
    body.innerHTML = `
      <div class="pgh-bulk-intro">
        <strong>Scan a Gmail search without OAuth.</strong>
        <span>Search Gmail for <code>from:recommendations@discover.pinterest.com</code>, open the newest result, then start. The harvester moves Older through that search one message at a time.</span>
      </div>
      <div class="pgh-bulk-card pgh-bulk-live">
        <div class="pgh-bulk-grid">
          <div><span>Emails</span><strong class="pgh-count-emails">0</strong></div>
          <div><span>Unique pins</span><strong class="pgh-count-pins">0</strong></div>
          <div><span>Repeated</span><strong class="pgh-count-repeats">0</strong></div>
          <div><span>Status</span><strong class="pgh-count-status">Ready</strong></div>
        </div>
        <div class="pgh-progress"><i></i></div>
        <div class="pgh-bulk-actions">
          <button class="pgh-primary pgh-start-bulk">Start bulk scan</button>
          <button class="pgh-small pgh-pause-bulk" disabled>Pause</button>
          <button class="pgh-small pgh-stop-bulk" disabled>Stop</button>
        </div>
      </div>
      <div class="pgh-bulk-results"></div>
    `;

    body.querySelector(".pgh-start-bulk").addEventListener("click", () => startBulkScan(root));
    body.querySelector(".pgh-pause-bulk").addEventListener("click", () => togglePause(root));
    body.querySelector(".pgh-stop-bulk").addEventListener("click", () => {
      if (bulkState) bulkState.stopRequested = true;
    });

    if (lastBulkScan?.pins?.length) renderBulkResults(root, lastBulkScan, downloadedKeys);
  }

  async function startBulkScan(root) {
    if (bulkState?.active) return;
    if (!/search\//i.test(location.hash)) {
      toast("Bulk mode needs a Gmail search first. Search Pinterest emails, then open the newest result.");
      return;
    }

    const currentPins = scanPinterestPins();
    if (!currentPins.length) {
      toast("No Pinterest pins found in the currently open search result.");
      return;
    }

    bulkState = {
      active: true,
      paused: false,
      stopRequested: false,
      emails: [],
      emailKeys: new Set(),
      pins: new Map(),
      repeatedOccurrences: 0,
      startedAt: new Date().toISOString()
    };
    setBulkControls(root, true);
    switchTab(root, "bulk");

    try {
      while (!bulkState.stopRequested) {
        while (bulkState.paused && !bulkState.stopRequested) await sleep(250);
        if (bulkState.stopRequested) break;

        const identity = getEmailIdentity();
        if (!bulkState.emailKeys.has(identity)) harvestCurrentIntoBulk(identity);
        updateBulkProgress(root, "Scanning");

        const olderButton = findGmailNavButton("older");
        if (!olderButton) break;

        const previousIdentity = identity;
        olderButton.click();
        const changed = await waitForEmailChange(previousIdentity, 12000);
        if (!changed) break;
        await waitForPinterestImages(4500);
      }
    } catch (error) {
      toast(`Bulk scan stopped: ${error.message}`);
    }

    await finishBulkScan(root);
  }

  function harvestCurrentIntoBulk(identity) {
    const subject = getEmailSubject();
    const pins = scanPinterestPins();
    bulkState.emailKeys.add(identity);
    bulkState.emails.push({ emailKey: identity, subject, pinCount: pins.length, route: location.hash });

    for (const pin of pins) {
      const existing = bulkState.pins.get(pin.key);
      if (existing) {
        existing.occurrences += 1;
        existing.sources.push({ emailKey: identity, subject });
        bulkState.repeatedOccurrences += 1;
      } else {
        bulkState.pins.set(pin.key, {
          key: pin.key,
          title: pin.title,
          originalUrl: pin.originalUrl,
          pinUrl: pin.pinUrl,
          occurrences: 1,
          sources: [{ emailKey: identity, subject }]
        });
      }
    }
  }

  async function finishBulkScan(root) {
    if (!bulkState) return;
    bulkState.active = false;
    const snapshot = {
      version: "0.2.0",
      source: "Gmail search / Pinterest",
      startedAt: bulkState.startedAt,
      completedAt: new Date().toISOString(),
      emailsScanned: bulkState.emails.length,
      uniquePins: bulkState.pins.size,
      repeatedOccurrences: bulkState.repeatedOccurrences,
      emails: bulkState.emails,
      pins: [...bulkState.pins.values()]
    };
    await chrome.storage.local.set({ [BULK_SNAPSHOT_KEY]: snapshot });
    const { downloadedKeys = {} } = await chrome.storage.local.get("downloadedKeys");
    setBulkControls(root, false);
    updateBulkProgress(root, "Complete", snapshot);
    renderBulkResults(root, snapshot, downloadedKeys);
    toast(`Bulk scan complete: ${snapshot.emailsScanned} emails, ${snapshot.uniquePins} unique pins.`);
  }

  function updateBulkProgress(root, status, snapshot = null) {
    const state = snapshot || bulkState;
    const emails = snapshot?.emailsScanned ?? state?.emails?.length ?? 0;
    const pins = snapshot?.uniquePins ?? state?.pins?.size ?? 0;
    const repeats = snapshot?.repeatedOccurrences ?? state?.repeatedOccurrences ?? 0;
    root.querySelector(".pgh-count-emails").textContent = String(emails);
    root.querySelector(".pgh-count-pins").textContent = String(pins);
    root.querySelector(".pgh-count-repeats").textContent = String(repeats);
    root.querySelector(".pgh-count-status").textContent = status;
    const bar = root.querySelector(".pgh-progress i");
    bar.style.width = status === "Complete" ? "100%" : `${Math.min(92, 8 + (emails % 85))}%`;
  }

  function setBulkControls(root, active) {
    const start = root.querySelector(".pgh-start-bulk");
    const pause = root.querySelector(".pgh-pause-bulk");
    const stop = root.querySelector(".pgh-stop-bulk");
    start.disabled = active;
    start.textContent = active ? "Scanning…" : "Start new bulk scan";
    pause.disabled = !active;
    stop.disabled = !active;
    if (!active) pause.textContent = "Pause";
  }

  function togglePause(root) {
    if (!bulkState?.active) return;
    bulkState.paused = !bulkState.paused;
    const button = root.querySelector(".pgh-pause-bulk");
    button.textContent = bulkState.paused ? "Resume" : "Pause";
    root.querySelector(".pgh-count-status").textContent = bulkState.paused ? "Paused" : "Scanning";
  }

  function renderBulkResults(root, snapshot, downloadedKeys) {
    const results = root.querySelector(".pgh-bulk-results");
    const newPins = snapshot.pins.filter((pin) => !downloadedKeys[pin.key]);
    const already = snapshot.pins.length - newPins.length;
    const topSubjects = countSubjects(snapshot.emails).slice(0, 6);

    results.innerHTML = `
      <div class="pgh-results-head">
        <div><strong>Latest scan</strong><span>${snapshot.emailsScanned} emails · ${snapshot.uniquePins} unique pins · ${already} already downloaded</span></div>
        <button class="pgh-small pgh-export-scan">Export metadata</button>
      </div>
      <div class="pgh-subjects">
        ${topSubjects.map(([name, count]) => `<span><b>${count}</b> ${escapeHtml(name)}</span>`).join("")}
      </div>
      <div class="pgh-download-bulk-row">
        <label>Chunk size
          <select class="pgh-chunk-size">
            <option value="50">50</option>
            <option value="100" selected>100</option>
            <option value="250">250</option>
            <option value="500">500</option>
          </select>
        </label>
        <button class="pgh-primary pgh-download-next" ${newPins.length ? "" : "disabled"}>Download next ${Math.min(100, newPins.length)} new pins</button>
      </div>
      <div class="pgh-note pgh-bulk-note">Chunking keeps network/RAM pressure low and gives you manageable batches for Gemini. After a chunk downloads, reopen Harvester and the next undownloaded pins are selected automatically.</div>
    `;

    const select = results.querySelector(".pgh-chunk-size");
    const button = results.querySelector(".pgh-download-next");
    const refreshLabel = async () => {
      const size = Number(select.value);
      const { downloadedKeys: latest = {} } = await chrome.storage.local.get("downloadedKeys");
      const remaining = snapshot.pins.filter((pin) => !latest[pin.key]);
      button.textContent = remaining.length ? `Download next ${Math.min(size, remaining.length)} new pins` : "All unique pins downloaded";
      button.disabled = remaining.length === 0;
    };
    select.addEventListener("change", refreshLabel);
    button.addEventListener("click", async () => {
      const size = Number(select.value);
      const { downloadedKeys: latest = {} } = await chrome.storage.local.get("downloadedKeys");
      const remaining = snapshot.pins.filter((pin) => !latest[pin.key]);
      const selected = remaining.slice(0, size);
      if (!selected.length) return;
      button.disabled = true;
      button.textContent = "Queueing downloads…";
      const batchNumber = Math.floor((snapshot.uniquePins - remaining.length) / size) + 1;
      const date = new Date().toISOString().slice(0, 10);
      const folder = `${date} - Pinterest Bulk/Batch ${String(batchNumber).padStart(3, "0")}`;
      const metadata = {
        source: "Pinterest Gmail Harvester bulk scan",
        harvestedAt: new Date().toISOString(),
        scanStartedAt: snapshot.startedAt,
        emailsScanned: snapshot.emailsScanned,
        uniquePinsInScan: snapshot.uniquePins,
        batchPins: selected.length,
        pins: selected
      };

      const response = await chrome.runtime.sendMessage({
        type: "DOWNLOAD_BATCH",
        payload: { items: selected, folder, metadata }
      });
      if (!response?.ok) {
        toast(response?.error || "Bulk download failed");
      } else {
        toast(`Queued ${response.downloaded} pins${response.failed ? `; ${response.failed} failed` : ""}.`);
      }
      await refreshLabel();
    });

    results.querySelector(".pgh-export-scan").addEventListener("click", async () => {
      const date = new Date().toISOString().slice(0, 10);
      const metadata = { ...snapshot, pins: snapshot.pins };
      const response = await chrome.runtime.sendMessage({
        type: "DOWNLOAD_METADATA",
        payload: { folder: `${date} - Pinterest Bulk/Full Scan`, metadata }
      });
      toast(response?.ok ? "Full scan metadata exported." : (response?.error || "Metadata export failed"));
    });
  }

  async function downloadSingle(body, pins, subject) {
    const selected = [...body.querySelectorAll(".pgh-pin-check:checked")]
      .map((box) => pins[Number(box.dataset.index)]);
    if (!selected.length) return;

    const button = body.querySelector(".pgh-download");
    button.disabled = true;
    button.textContent = "Queueing downloads…";
    const date = new Date().toISOString().slice(0, 10);
    const folder = `${date} - ${subject}`;
    const identity = getEmailIdentity();
    const metadata = {
      source: "Gmail / Pinterest email",
      subject,
      emailKey: identity,
      harvestedAt: new Date().toISOString(),
      totalPinsFound: pins.length,
      selectedPins: selected.length,
      pins: selected.map(({ duplicate, previewUrl, ...pin }) => ({
        ...pin,
        occurrences: 1,
        sources: [{ emailKey: identity, subject }]
      }))
    };

    const response = await chrome.runtime.sendMessage({
      type: "DOWNLOAD_BATCH",
      payload: { items: selected, folder, metadata }
    });
    if (!response?.ok) {
      button.disabled = false;
      button.textContent = "Try again";
      toast(response?.error || "Download failed");
      return;
    }
    button.textContent = `Done — ${response.downloaded} queued`;
    toast(`Queued ${response.downloaded} Pinterest pins${response.failed ? `; ${response.failed} failed` : ""}.`);
  }

  function findGmailNavButton(direction) {
    const word = direction === "older" ? "Older" : "Newer";
    const selectors = [
      `[role="button"][data-tooltip*="${word}"]`,
      `[role="button"][aria-label*="${word}"]`,
      `[data-tooltip*="${word}"][role="button"]`
    ];
    for (const selector of selectors) {
      const candidates = [...document.querySelectorAll(selector)].filter(isRendered);
      for (const el of candidates) {
        if (el.getAttribute("aria-disabled") === "true") continue;
        if (el.classList.contains("T-I-JO")) continue;
        return el;
      }
    }
    return null;
  }

  async function waitForEmailChange(previousIdentity, timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      await sleep(200);
      const current = getEmailIdentity();
      if (current && current !== previousIdentity) {
        await sleep(350);
        return true;
      }
    }
    return false;
  }

  async function waitForPinterestImages(timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (scanPinterestPins().length) return true;
      await sleep(200);
    }
    return false;
  }

  function countSubjects(emails) {
    const counts = new Map();
    for (const email of emails || []) counts.set(email.subject, (counts.get(email.subject) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }

  function isRendered(el) {
    if (!el || !el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return false;
    return el.getClientRects().length > 0;
  }

  function cleanTitle(value) {
    return String(value || "").replace(/\s+/g, " ").trim().slice(0, 180);
  }

  function closeModal() {
    if (bulkState?.active) {
      toast("Stop the bulk scan before closing the Harvester.");
      return;
    }
    document.getElementById(UI_ID)?.remove();
    modalOpen = false;
  }

  function toast(text) {
    document.querySelector(".pgh-toast")?.remove();
    const el = document.createElement("div");
    el.className = "pgh-toast";
    el.textContent = text;
    document.documentElement.appendChild(el);
    requestAnimationFrame(() => el.classList.add("show"));
    setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => el.remove(), 250);
    }, 3400);
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>'"]/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
    })[char]);
  }

  function escapeAttr(value) {
    return escapeHtml(value);
  }
})();
