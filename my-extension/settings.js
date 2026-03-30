// ── Show diagnostic info ───────────────────────────────────────────────────────
document.getElementById("ext-id").textContent = chrome.runtime.id;

fetch(chrome.runtime.getURL("manifest.json"))
  .then((r) => r.json())
  .then((m) => {
    document.getElementById("client-id").textContent =
      m.oauth2?.client_id || "(not set)";
  });

document.getElementById("copy-id").addEventListener("click", () => {
  navigator.clipboard.writeText(chrome.runtime.id).then(() => {
    const btn = document.getElementById("copy-id");
    btn.textContent = "Copied!";
    setTimeout(() => { btn.textContent = "Copy"; }, 2000);
  });
});

// ── Load saved settings ────────────────────────────────────────────────────────
chrome.storage.local.get(
  { aiProvider: "claude", claudeApiKey: "", openaiApiKey: "", geminiApiKey: "", sheetId: "" },
  ({ aiProvider, claudeApiKey, openaiApiKey, geminiApiKey, sheetId }) => {
    // Set provider radio
    const radio = document.querySelector(`input[name="provider"][value="${aiProvider}"]`);
    if (radio) radio.checked = true;
    showPane(aiProvider);

    // Fill saved keys
    if (claudeApiKey) document.getElementById("claude-key").value = claudeApiKey;
    if (openaiApiKey) document.getElementById("openai-key").value = openaiApiKey;
    if (geminiApiKey) document.getElementById("gemini-key").value = geminiApiKey;
    if (sheetId)      document.getElementById("sheet-id").value = sheetId;
  }
);

// ── Helper ─────────────────────────────────────────────────────────────────────
function showStatus(id, msg, type) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.className = "field-status " + type;
  setTimeout(() => { el.textContent = ""; el.className = "field-status"; }, 4000);
}

function showPane(provider) {
  ["claude", "openai", "gemini"].forEach((p) => {
    const pane = document.getElementById("pane-" + p);
    if (pane) pane.style.display = p === provider ? "block" : "none";
  });
  // Highlight selected card
  document.querySelectorAll(".provider-card").forEach((card) => {
    card.classList.toggle("selected", card.dataset.provider === provider);
  });
}

// ── Provider picker ────────────────────────────────────────────────────────────
document.querySelectorAll("input[name='provider']").forEach((radio) => {
  radio.addEventListener("change", () => {
    const provider = radio.value;
    showPane(provider);
    chrome.storage.local.set({ aiProvider: provider });
  });
});

// Clicking the card itself triggers the radio too
document.querySelectorAll(".provider-card").forEach((card) => {
  card.addEventListener("click", () => {
    const radio = card.querySelector("input[type='radio']");
    radio.checked = true;
    radio.dispatchEvent(new Event("change"));
  });
});

// ── Toggle key visibility ──────────────────────────────────────────────────────
document.querySelectorAll(".toggle-key").forEach((btn) => {
  btn.addEventListener("click", () => {
    const input = document.getElementById(btn.dataset.target);
    input.type = input.type === "password" ? "text" : "password";
  });
});

// ── Save API key buttons ───────────────────────────────────────────────────────
document.querySelectorAll(".save-key-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const key   = document.getElementById(btn.dataset.input).value.trim();
    const store = btn.dataset.storage;
    const stat  = btn.dataset.status;
    if (!key) { showStatus(stat, "Please enter your API key.", "error"); return; }
    chrome.storage.local.set({ [store]: key }, () => {
      showStatus(stat, "API key saved!", "success");
    });
  });
});

// ── Save Sheet ID ──────────────────────────────────────────────────────────────
document.getElementById("save-sheet").addEventListener("click", () => {
  const id = document.getElementById("sheet-id").value.trim();
  if (!id) { showStatus("sheet-status", "Please enter the Sheet ID.", "error"); return; }
  chrome.storage.local.set({ sheetId: id }, () => {
    showStatus("sheet-status", "Sheet ID saved!", "success");
  });
});

// ── Connect Google account ─────────────────────────────────────────────────────
document.getElementById("connect-google").addEventListener("click", () => {
  showStatus("auth-status", "Connecting...", "loading");
  chrome.runtime.sendMessage({ action: "testAuth" }, (res) => {
    if (res.success) {
      showStatus("auth-status", "Google account connected! Token: " + res.token, "success");
    } else {
      showStatus(
        "auth-status",
        "Failed: " + res.reason + ". Make sure the Client ID in manifest.json is correct.",
        "error"
      );
    }
  });
});
