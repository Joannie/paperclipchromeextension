// Background service worker — save, auto-tag, Google Sheets sync

// ── Storage helpers ────────────────────────────────────────────────────────────
function getStorage(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}
function setStorage(data) {
  return new Promise((resolve) => chrome.storage.local.set(data, resolve));
}

// ── Date formatting ────────────────────────────────────────────────────────────
async function formatDateForSheet(iso) {
  const { userTimezone } = await getStorage({ userTimezone: "UTC" });
  const d = new Date(iso);
  return d.toLocaleString("en-US", {
    timeZone: userTimezone,
    year: "numeric", month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit",
    // No timeZoneName — clean output like "Mar 10, 2026, 08:06 AM"
  });
}

// ── Tag database helpers ───────────────────────────────────────────────────────
async function getTagDb() {
  const { tagDb } = await getStorage({ tagDb: {} });
  return tagDb;
}

async function updateTagDb(tags, item) {
  const tagDb = await getTagDb();
  tags.forEach((tag) => {
    if (!tagDb[tag]) tagDb[tag] = { count: 0, lastUsed: "", urls: [] };
    tagDb[tag].count++;
    tagDb[tag].lastUsed = new Date().toISOString();
    if (!tagDb[tag].urls.includes(item.url) && tagDb[tag].urls.length < 5) {
      tagDb[tag].urls.push(item.url);
    }
  });
  await setStorage({ tagDb });
}

// Check which existing tags from the DB naturally match the item's content
function matchTagsFromDb(item, tagDb) {
  const text = `${item.title} ${item.url} ${item.text || ""}`.toLowerCase();
  return Object.keys(tagDb).filter((tag) => text.includes(tag.toLowerCase()));
}

// ── AI prompt builder ──────────────────────────────────────────────────────────
function buildPrompt(item) {
  if (item.type === "post") {
    // For social posts: use the full post text, ask for 2-3 tags
    return (
      `You are a content tagging assistant. Read this social media post and return 2-3 tags that best describe its topic and key insight.\n\n` +
      `Rules:\n` +
      `- Tags must be lowercase, 1-2 words max (e.g. "travel", "fitness", "web dev")\n` +
      `- Return ONLY a valid JSON array. Example: ["tag1","tag2","tag3"]\n\n` +
      `Post content:\n${(item.text || item.title || "").slice(0, 800)}`
    );
  }
  // For web pages: use the title only, ask for 2 tags
  return (
    `You are a content tagging assistant. Based ONLY on this page title, return EXACTLY 2 tags.\n\n` +
    `Rules:\n` +
    `- Tags must be lowercase, 1-2 words max (e.g. "travel", "web dev", "recipe")\n` +
    `- Return ONLY a valid JSON array with exactly 2 elements. Example: ["tag1","tag2"]\n\n` +
    `Title: ${item.title || "(no title)"}`
  );
}

function extractTags(text) {
  const match = (text || "").match(/\[[\s\S]*?\]/);
  try {
    return (match ? JSON.parse(match[0]) : [])
      .filter((t) => typeof t === "string" && t.trim())
      .map((t) => t.trim().toLowerCase());
  } catch { return []; }
}

// ── AI providers ───────────────────────────────────────────────────────────────
async function tagWithClaude(prompt, apiKey) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: "claude-haiku-4-5-20251001", max_tokens: 200, messages: [{ role: "user", content: prompt }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || res.status);
  return extractTags(data.content?.[0]?.text);
}

async function tagWithOpenAI(prompt, apiKey) {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ model: "gpt-4o-mini", max_tokens: 200, messages: [{ role: "user", content: prompt }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || res.status);
  return extractTags(data.choices?.[0]?.message?.content);
}

async function tagWithGemini(prompt, apiKey) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 200, temperature: 0.2 } }),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error?.message || res.status);
  return extractTags(data.candidates?.[0]?.content?.parts?.[0]?.text);
}

// ── Auto-tag dispatcher ────────────────────────────────────────────────────────
async function autoTag(item) {
  const { aiProvider, claudeApiKey, openaiApiKey, geminiApiKey } = await getStorage({
    aiProvider: "claude", claudeApiKey: "", openaiApiKey: "", geminiApiKey: "",
  });

  const prompt = buildPrompt(item);
  const maxTags = item.type === "post" ? 3 : 2;

  // Race the AI call against a 55-second timeout
  const timeoutPromise = new Promise((_, reject) =>
    setTimeout(() => reject(new Error("timeout")), 55000)
  );

  let tags = [];
  if (aiProvider === "claude" && claudeApiKey)
    tags = await Promise.race([tagWithClaude(prompt, claudeApiKey), timeoutPromise]);
  else if (aiProvider === "openai" && openaiApiKey)
    tags = await Promise.race([tagWithOpenAI(prompt, openaiApiKey), timeoutPromise]);
  else if (aiProvider === "gemini" && geminiApiKey)
    tags = await Promise.race([tagWithGemini(prompt, geminiApiKey), timeoutPromise]);
  else
    throw new Error("no_provider"); // no API key set

  if (!tags || tags.length === 0) throw new Error("empty_response");
  return tags.slice(0, maxTags);
}

// ── Google Sheets helpers ──────────────────────────────────────────────────────
function getAuthToken(interactive = true) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(token);
    });
  });
}

// Removes a stale/expired token from Chrome's cache, then fetches a fresh one.
// Call this when getAuthToken returns a token but the API responds with 401.
function removeCachedToken(token) {
  return new Promise((resolve) => chrome.identity.removeCachedAuthToken({ token }, resolve));
}

async function getFreshToken() {
  // First try cached token
  try {
    const token = await getAuthToken(false);
    return token;
  } catch (_) {
    // No cached token — get one interactively
    return getAuthToken(true);
  }
}

async function ensureSheetExists(sheetId, sheetName, token) {
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties.title`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const meta = await metaRes.json();
  const exists = (meta.sheets || []).some((s) => s.properties.title === sheetName);
  if (!exists) {
    await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ requests: [{ addSheet: { properties: { title: sheetName } } }] }),
    });
  }
}

async function ensureHeaders(sheetId, token) {
  const checkRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!A1:F1`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const data = await checkRes.json();
  if (!data.values || data.values.length === 0) {
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!A1:F1?valueInputOption=RAW`,
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ values: [["Date Saved", "Title", "URL", "Type", "Tags", "Text"]] }),
      }
    );
  }
}

async function syncTagsSheet(sheetId, token) {
  await ensureSheetExists(sheetId, "Tags", token);
  const tagDb = await getTagDb();
  const tagEntries = await Promise.all(
    Object.entries(tagDb)
      .sort((a, b) => b[1].count - a[1].count)
      .map(async ([tag, d]) => [tag, d.count, await formatDateForSheet(d.lastUsed), (d.urls || []).join(" | ")])
  );
  const rows = [["Tag", "Total Saves", "Last Used", "Example URLs"], ...tagEntries];
  // Clear with explicit row range to avoid URL ambiguity from range colons
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Tags!A1:D1000:clear`,
    { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" }
  );
  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Tags!A1:D1000?valueInputOption=RAW`,
    {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ values: rows }),
    }
  );
  if (!writeRes.ok) { const e = await writeRes.json(); console.error("Tags sheet write failed:", e); }
}

async function syncToSheet(item) {
  const { sheetId } = await getStorage({ sheetId: "" });
  if (!sheetId) return { success: false, reason: "no_sheet" };
  try {
    const token = await getFreshToken();
    await ensureHeaders(sheetId, token);
    const appendRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!A1:F1:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          values: [[
            await formatDateForSheet(item.savedAt),
            item.title || "", item.url || "", item.type || "page",
            (item.tags || []).join(", "), (item.text || "").slice(0, 500),
          ]],
        }),
      }
    );
    if (!appendRes.ok) { const e = await appendRes.json(); throw new Error(e.error?.message || appendRes.status); }

    await syncTagsSheet(sheetId, token);
    const mergeResult = await pullAndMergeFromSheet(sheetId, token);
    return { success: true, ...mergeResult };
  } catch (e) {
    console.error("Sheet sync failed:", e);
    return { success: false, reason: e.message };
  }
}

// ── Pull rows from Sheet1 and merge into local favorites ──────────────────────
async function pullAndMergeFromSheet(sheetId, token) {
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!A1:F10000`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  const data = await res.json();

  // Surface API errors instead of silently returning empty
  if (!res.ok) {
    if (res.status === 401) throw new Error("Token expired — click Connect Google Account in Settings to re-authenticate.");
    throw new Error(data.error?.message || `HTTP ${res.status}`);
  }

  const allRows = data.values || [];
  const dataRows = allRows.slice(1).filter((row) => row[2]); // skip header, require URL in col C

  if (dataRows.length === 0) return { added: 0, updated: 0, total: 0 };

  // Map each sheet row → item object
  const sheetItems = dataRows.map((row) => ({
    savedAt: row[0] || new Date().toISOString(),
    title:   row[1] || "",
    url:     row[2].trim(),
    type:    row[3] || "page",
    tags:    row[4] ? row[4].split(",").map((t) => t.trim()).filter(Boolean) : [],
    text:    row[5] || "",
  }));

  const { favorites } = await getStorage({ favorites: [] });
  const localMap = new Map(favorites.map((f) => [f.url.trim(), f]));

  let added = 0, updated = 0;

  // Sheet is the source of truth: build the new list from sheet rows only.
  // Local items NOT in the sheet are dropped (they were deleted from the sheet).
  // Local metadata (image, favicon, savedAt) is preserved for matching items.
  const newFavorites = sheetItems.map((sheetItem) => {
    const local = localMap.get(sheetItem.url);
    if (!local) {
      added++;
      return sheetItem;
    }
    // Item exists in both — merge, preferring sheet for content fields
    const localTags = (local.tags || []).slice().sort().join(",");
    const sheetTags = sheetItem.tags.slice().sort().join(",");
    if (sheetItem.tags.length > 0 && sheetTags !== localTags) updated++;
    return {
      ...local,                                          // keep local extras (image, favicon, etc.)
      title:     sheetItem.title  || local.title,
      type:      sheetItem.type   || local.type,
      text:      sheetItem.text   || local.text,
      tags:      sheetItem.tags.length > 0 ? sheetItem.tags : (local.tags || []),
      tagFailed: sheetItem.tags.length > 0 ? false : local.tagFailed,
    };
  });

  newFavorites.sort((a, b) => {
    const da = new Date(a.savedAt), db = new Date(b.savedAt);
    return (isNaN(db) ? 0 : db) - (isNaN(da) ? 0 : da);
  });
  await setStorage({ favorites: newFavorites }); // triggers onChanged → UI auto-refreshes

  return { added, updated, total: sheetItems.length };
}

async function syncAllToSheet() {
  const { sheetId } = await getStorage({ sheetId: "" });
  if (!sheetId) return { success: false, reason: "no_sheet" };
  const { favorites } = await getStorage({ favorites: [] });
  try {
    const token = await getFreshToken();

    // Ensure header row exists
    await ensureHeaders(sheetId, token);

    // Clear all data rows below the header (row 2 onward)
    const clearRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!A2:F10000:clear`,
      { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: "{}" }
    );
    if (!clearRes.ok) { const e = await clearRes.json(); throw new Error(e.error?.message || clearRes.status); }

    if (favorites.length === 0) return { success: true, count: 0 };

    // Write all favorites starting at row 2 (overwrite, no duplicates)
    const rows = await Promise.all(favorites.map(async (item) => [
      await formatDateForSheet(item.savedAt),
      item.title || "", item.url || "", item.type || "page",
      (item.tags || []).join(", "), (item.text || "").slice(0, 500),
    ]));
    const writeRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!A2:F10000?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ values: rows }),
      }
    );
    if (!writeRes.ok) { const e = await writeRes.json(); throw new Error(e.error?.message || writeRes.status); }

    await syncTagsSheet(sheetId, token);
    const mergeResult = await pullAndMergeFromSheet(sheetId, token);
    return { success: true, count: rows.length, ...mergeResult };
  } catch (e) {
    console.error("Sync all failed:", e);
    return { success: false, reason: e.message };
  }
}

// ── Delete a single row from Sheet1 by URL ────────────────────────────────────
async function deleteFromSheet(url) {
  const { sheetId } = await getStorage({ sheetId: "" });
  if (!sheetId) return;
  try {
    const token = await getFreshToken();

    // Read only column C (URLs) to find the matching row index
    const colRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/Sheet1!C1:C10000`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const colData = await colRes.json();
    if (!colRes.ok) throw new Error(colData.error?.message || `HTTP ${colRes.status}`);

    const rows = colData.values || [];
    // Row 0 is the header; find the first data row whose URL matches
    const rowIndex = rows.findIndex((row, i) => i > 0 && (row[0] || "").trim() === url.trim());
    if (rowIndex === -1) return; // not in sheet, nothing to delete

    // Fetch Sheet1's internal numeric sheetId (gid)
    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const meta = await metaRes.json();
    const sheet1 = (meta.sheets || []).find((s) => s.properties.title === "Sheet1");
    const gid = sheet1?.properties?.sheetId ?? 0;

    // Delete that single row
    const delRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}:batchUpdate`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          requests: [{
            deleteDimension: {
              range: { sheetId: gid, dimension: "ROWS", startIndex: rowIndex, endIndex: rowIndex + 1 },
            },
          }],
        }),
      }
    );
    if (!delRes.ok) { const e = await delRes.json(); throw new Error(e.error?.message || delRes.status); }
    console.log(`Deleted row ${rowIndex} from sheet for URL: ${url}`);
  } catch (e) {
    console.error("Delete from sheet failed:", e);
  }
}

// ── Pull-only (no write) ───────────────────────────────────────────────────────
async function pullFromSheet() {
  const { sheetId } = await getStorage({ sheetId: "" });
  if (!sheetId) return { success: false, reason: "no_sheet" };
  try {
    const token = await getFreshToken();
    const result = await pullAndMergeFromSheet(sheetId, token);
    return { success: true, ...result };
  } catch (e) {
    console.error("Pull from sheet failed:", e);
    return { success: false, reason: e.message };
  }
}

// ── Message handler ────────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {

  if (msg.action === "saveFavorite") {
    (async () => {
      // Persist the user's timezone for use in sheet formatting
      if (msg.tz) await setStorage({ userTimezone: msg.tz });

      const { favorites } = await getStorage({ favorites: [] });
      if (favorites.some((f) => f.url === msg.item.url)) {
        sendResponse({ success: false, reason: "already_saved" });
        return;
      }
      const item = { ...msg.item, savedAt: new Date().toISOString(), tags: [] };
      favorites.unshift(item);
      await setStorage({ favorites });
      sendResponse({ success: true });

      // Auto-tag (async — storage update triggers onChanged → UI refreshes)
      let tags = [];
      try {
        tags = await autoTag(item);
      } catch (e) {
        console.error("Auto-tag failed:", e.message);
      }

      const { favorites: latest } = await getStorage({ favorites: [] });
      const idx = latest.findIndex((f) => f.url === item.url);
      if (idx !== -1) {
        if (tags.length > 0) {
          latest[idx].tags = tags;
          item.tags = tags;
          await updateTagDb(tags, item);
        } else {
          latest[idx].tagFailed = true;
        }
        await setStorage({ favorites: latest }); // triggers onChanged in UI
      }
      await syncToSheet(item);
    })();
    return true;
  }

  if (msg.action === "deleteFavorite") {
    getStorage({ favorites: [] }).then(({ favorites }) => {
      setStorage({ favorites: favorites.filter((f) => f.url !== msg.url) })
        .then(() => {
          sendResponse({ success: true });
          // Delete from Google Sheet in background (fire-and-forget)
          deleteFromSheet(msg.url);
        });
    });
    return true;
  }

  if (msg.action === "syncAll") {
    syncAllToSheet().then(sendResponse);
    return true;
  }

  if (msg.action === "pullFromSheet") {
    pullFromSheet().then(sendResponse);
    return true;
  }

  if (msg.action === "testAuth") {
    getAuthToken(true)
      .then((token) => sendResponse({ success: true, token: token.slice(0, 10) + "..." }))
      .catch((e) => sendResponse({ success: false, reason: e.message }));
    return true;
  }
});
