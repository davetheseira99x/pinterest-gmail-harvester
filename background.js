const SIZE_CANDIDATES = ["originals", "1200x", "736x"];

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id || !tab.url?.startsWith("https://mail.google.com/")) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "OPEN_HARVESTER" });
  } catch (_) {}
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "DOWNLOAD_BATCH") {
    downloadBatch(message.payload)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === "DOWNLOAD_METADATA") {
    downloadMetadata(message.payload)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
});

async function downloadBatch(payload) {
  const { items = [], folder = "Pinterest Harvester", metadata = null } = payload || {};
  const safeFolder = sanitizePathPart(folder) || "Pinterest Harvester";
  const results = [];

  // Intentionally queue gently. Bulk UI defaults to 100 images at a time,
  // avoiding large RAM/network spikes and making Gemini-sized chunks practical.
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const chosenUrl = await findBestPinterestUrl(item.originalUrl);
    const ext = extensionFromUrl(chosenUrl);
    const titlePart = sanitizePathPart(item.title || `pin-${index + 1}`).slice(0, 70);
    const filename = `${safeFolder}/${String(index + 1).padStart(3, "0")} - ${titlePart || "pin"}.${ext}`;

    try {
      const downloadId = await chrome.downloads.download({
        url: chosenUrl,
        filename,
        conflictAction: "uniquify",
        saveAs: false
      });
      results.push({ ok: true, downloadId, url: chosenUrl, key: item.key });
    } catch (error) {
      try {
        const downloadId = await chrome.downloads.download({
          url: item.originalUrl,
          filename,
          conflictAction: "uniquify",
          saveAs: false
        });
        results.push({ ok: true, downloadId, url: item.originalUrl, key: item.key, fallback: true });
      } catch (fallbackError) {
        results.push({ ok: false, key: item.key, error: fallbackError.message });
      }
    }

    if (index < items.length - 1) await sleep(90);
  }

  if (metadata) await saveMetadataFiles(safeFolder, metadata);

  const successfulKeys = results.filter((r) => r.ok && r.key).map((r) => r.key);
  if (successfulKeys.length) {
    const { downloadedKeys = {} } = await chrome.storage.local.get("downloadedKeys");
    const now = Date.now();
    for (const key of successfulKeys) downloadedKeys[key] = now;
    await chrome.storage.local.set({ downloadedKeys });
  }

  return {
    ok: true,
    downloaded: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results
  };
}

async function downloadMetadata(payload) {
  const { folder = "Pinterest Harvester", metadata = null } = payload || {};
  if (!metadata) return { ok: false, error: "No metadata supplied" };
  const safeFolder = sanitizePathPart(folder) || "Pinterest Harvester";
  await saveMetadataFiles(safeFolder, metadata);
  return { ok: true };
}

async function saveMetadataFiles(folder, metadata) {
  const json = JSON.stringify(metadata, null, 2);
  const dataUrl = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
  await chrome.downloads.download({
    url: dataUrl,
    filename: `${folder}/metadata.json`,
    conflictAction: "uniquify",
    saveAs: false
  });

  const csv = makeCsv(metadata.pins || []);
  const csvUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
  await chrome.downloads.download({
    url: csvUrl,
    filename: `${folder}/pins.csv`,
    conflictAction: "uniquify",
    saveAs: false
  });
}

async function findBestPinterestUrl(url) {
  if (!url || !url.includes("i.pinimg.com/")) return url;

  let parsed;
  try { parsed = new URL(url); } catch (_) { return url; }
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return url;

  const tail = parts.slice(1).join("/");
  for (const size of SIZE_CANDIDATES) {
    const candidate = `https://i.pinimg.com/${size}/${tail}`;
    if (candidate === url) return candidate;
    if (await imageExists(candidate)) return candidate;
  }
  return url;
}

async function imageExists(url) {
  try {
    const response = await fetch(url, {
      method: "HEAD",
      cache: "no-store",
      credentials: "omit"
    });
    const type = response.headers.get("content-type") || "";
    return response.ok && type.startsWith("image/");
  } catch (_) {
    return false;
  }
}

function extensionFromUrl(url) {
  try {
    const match = new URL(url).pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
    const ext = match?.[1]?.toLowerCase();
    return ["jpg", "jpeg", "png", "webp", "gif"].includes(ext) ? ext : "jpg";
  } catch (_) {
    return "jpg";
  }
}

function sanitizePathPart(value) {
  return String(value || "")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
}

function makeCsv(pins) {
  const esc = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const rows = [[
    "index", "title", "pin_url", "image_url", "canonical_key",
    "source_subject", "source_email_key", "occurrences"
  ]];

  pins.forEach((pin, i) => {
    const firstSource = pin.sources?.[0] || {};
    rows.push([
      i + 1,
      pin.title || "",
      pin.pinUrl || "",
      pin.originalUrl || "",
      pin.key || "",
      firstSource.subject || pin.sourceSubject || "",
      firstSource.emailKey || pin.sourceEmailKey || "",
      pin.occurrences || 1
    ]);
  });
  return rows.map((row) => row.map(esc).join(",")).join("\r\n");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
