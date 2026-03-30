let allFavorites = [];
let activeTag = "all";

function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: "short", day: "numeric", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

// ── Tag filter bar ─────────────────────────────────────────────────────────────
function buildTagBar() {
  const allTags = new Set();
  allFavorites.forEach((f) => (f.tags || []).forEach((t) => allTags.add(t)));

  const bar = document.getElementById("tag-bar");
  const pillsContainer = document.getElementById("tag-filter-pills");

  if (allTags.size === 0) { bar.style.display = "none"; return; }
  bar.style.display = "flex";
  pillsContainer.innerHTML = "";

  const allBtn = document.createElement("button");
  allBtn.className = "tag-filter-pill" + (activeTag === "all" ? " active" : "");
  allBtn.textContent = "All";
  allBtn.addEventListener("click", () => setTagFilter("all"));
  pillsContainer.appendChild(allBtn);

  [...allTags].sort().forEach((tag) => {
    const btn = document.createElement("button");
    btn.className = "tag-filter-pill" + (activeTag === tag ? " active" : "");
    btn.textContent = tag;
    btn.addEventListener("click", () => setTagFilter(tag));
    pillsContainer.appendChild(btn);
  });
}

function setTagFilter(tag) {
  activeTag = tag;
  buildTagBar();
  render();
}

// ── Live-update a card's tags without full re-render ───────────────────────────
function updateCardTags(item) {
  const card = document.querySelector(`.fav-card[data-url="${CSS.escape(item.url)}"]`);
  if (!card) return;

  const body = card.querySelector(".fav-card-body");

  card.querySelector(".tagging-indicator")?.remove();
  card.querySelector(".tagging-failed")?.remove();
  card.querySelector(".fav-card-tags")?.remove();

  const dateEl = card.querySelector(".fav-card-date");

  if (item.tags && item.tags.length > 0) {
    const tagsRow = document.createElement("div");
    tagsRow.className = "fav-card-tags";
    item.tags.forEach((tag) => {
      const pill = document.createElement("span");
      pill.className = "tag-pill";
      pill.textContent = tag;
      pill.addEventListener("click", () => setTagFilter(tag));
      tagsRow.appendChild(pill);
    });
    body.insertBefore(tagsRow, dateEl);
  } else if (item.tagFailed) {
    const ind = document.createElement("div");
    ind.className = "tagging-failed";
    ind.textContent = "AI tagging failed";
    body.insertBefore(ind, dateEl);
  }
}

// ── Card rendering ─────────────────────────────────────────────────────────────
function getDomain(url) {
  try { return new URL(url).hostname.replace("www.", ""); } catch { return ""; }
}

function renderCard(item) {
  const card = document.createElement("div");
  card.className = "fav-card";
  card.dataset.url = item.url;

  // ── Image / favicon header ──
  const imgWrap = document.createElement("div");
  imgWrap.className = "fav-card-img";

  if (item.image) {
    const img = document.createElement("img");
    img.src = item.image;
    img.className = "cover";
    img.onerror = () => { imgWrap.innerHTML = ""; imgWrap.appendChild(makeFaviconWrap(item)); };
    imgWrap.appendChild(img);
  } else {
    imgWrap.appendChild(makeFaviconWrap(item));
  }
  card.appendChild(imgWrap);

  // ── Body ──
  const body = document.createElement("div");
  body.className = "fav-card-body";

  // Meta row: type badge + domain
  const meta = document.createElement("div");
  meta.className = "fav-card-meta";
  const badge = document.createElement("span");
  badge.className = "badge " + (item.type === "post" ? "badge-post" : "badge-page");
  badge.textContent = item.type === "post" ? "Social Post" : "Web Page";
  meta.appendChild(badge);
  body.appendChild(meta);

  // Title
  const title = document.createElement("h6");
  title.className = "fav-card-title";
  title.textContent = item.title || "Untitled";
  body.appendChild(title);

  // Text excerpt
  if (item.text) {
    const text = document.createElement("p");
    text.className = "fav-card-text";
    text.textContent = item.text;
    body.appendChild(text);
  }

  // Tags, tagging indicator, or failed state
  if (item.tags && item.tags.length > 0) {
    const tagsRow = document.createElement("div");
    tagsRow.className = "fav-card-tags";
    item.tags.forEach((tag) => {
      const pill = document.createElement("span");
      pill.className = "tag-pill";
      pill.textContent = tag;
      pill.addEventListener("click", () => setTagFilter(tag));
      tagsRow.appendChild(pill);
    });
    body.appendChild(tagsRow);
  } else if (item.tagFailed) {
    const ind = document.createElement("div");
    ind.className = "tagging-failed";
    ind.textContent = "AI tagging failed";
    body.appendChild(ind);
  } else {
    const ind = document.createElement("div");
    ind.className = "tagging-indicator";
    ind.textContent = "AI tagging…";
    body.appendChild(ind);
  }

  // Date
  const date = document.createElement("div");
  date.className = "fav-card-date";
  date.textContent = formatDate(item.savedAt);
  body.appendChild(date);

  card.appendChild(body);

  // ── Footer ──
  const footer = document.createElement("div");
  footer.className = "fav-card-footer";

  const openBtn = document.createElement("a");
  openBtn.href = item.url;
  openBtn.target = "_blank";
  openBtn.className = "btn btn-primary";
  openBtn.textContent = "Open";
  footer.appendChild(openBtn);

  const delBtn = document.createElement("button");
  delBtn.className = "btn-del-sm";
  delBtn.textContent = "Delete";
  delBtn.addEventListener("click", () => {
    chrome.runtime.sendMessage({ action: "deleteFavorite", url: item.url }, () => {
      allFavorites = allFavorites.filter((f) => f.url !== item.url);
      buildTagBar();
      render();
    });
  });
  footer.appendChild(delBtn);

  card.appendChild(footer);
  return card;
}

function makeFaviconWrap(item) {
  const wrap = document.createElement("div");
  wrap.className = "favicon-wrap";
  const domain = getDomain(item.url);
  if (item.favicon) {
    const img = document.createElement("img");
    img.src = item.favicon;
    img.onerror = () => { img.replaceWith(document.createTextNode(item.type === "post" ? "💬" : "🌐")); };
    wrap.appendChild(img);
  } else {
    const em = document.createElement("div");
    em.className = "favicon-emoji";
    em.textContent = item.type === "post" ? "💬" : "🌐";
    wrap.appendChild(em);
  }
  if (domain) {
    const d = document.createElement("div");
    d.className = "favicon-domain";
    d.textContent = domain;
    wrap.appendChild(d);
  }
  return wrap;
}

// ── Render grid ────────────────────────────────────────────────────────────────
function render() {
  const query = document.getElementById("search").value.toLowerCase();
  const typeFilter = document.getElementById("filter").value;
  const grid = document.getElementById("grid");
  const empty = document.getElementById("empty");
  grid.innerHTML = "";

  const filtered = allFavorites.filter((f) => {
    const matchType = typeFilter === "all" || f.type === typeFilter;
    const matchTag = activeTag === "all" || (f.tags || []).includes(activeTag);
    const matchQuery =
      !query ||
      (f.title || "").toLowerCase().includes(query) ||
      (f.text || "").toLowerCase().includes(query) ||
      (f.url || "").toLowerCase().includes(query) ||
      (f.tags || []).some((t) => t.toLowerCase().includes(query));
    return matchType && matchTag && matchQuery;
  });

  empty.style.display = filtered.length === 0 ? "block" : "none";
  filtered.forEach((item) => grid.appendChild(renderCard(item)));
  setupReveal();
}

// ── Live storage listener — updates cards when AI finishes tagging ─────────────
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.favorites) return;

  const newFavs = changes.favorites.newValue || [];
  const oldFavs = changes.favorites.oldValue || [];

  // If item count changed → full re-render (e.g. pull from sheet added new items)
  if (newFavs.length !== oldFavs.length) {
    allFavorites = newFavs;
    buildTagBar();
    render();
    return;
  }

  // Otherwise surgically update cards whose tags or tagFailed state changed
  let tagBarNeedsUpdate = false;

  newFavs.forEach((newItem) => {
    const oldItem = oldFavs.find((f) => f.url === newItem.url);
    const tagsChanged = (newItem.tags || []).length !== ((oldItem?.tags) || []).length;
    const failedChanged = !!newItem.tagFailed !== !!(oldItem?.tagFailed);
    if (!tagsChanged && !failedChanged) return;

    const idx = allFavorites.findIndex((f) => f.url === newItem.url);
    if (idx !== -1) {
      allFavorites[idx].tags = newItem.tags;
      allFavorites[idx].tagFailed = newItem.tagFailed;
      updateCardTags(newItem);
      if (tagsChanged) tagBarNeedsUpdate = true;
    }
  });

  if (tagBarNeedsUpdate) buildTagBar();
});

// ── Sync status ────────────────────────────────────────────────────────────────
function showSyncStatus(msg, type = "") {
  const el = document.getElementById("sync-status");
  el.textContent = msg;
  el.className = "sync-status " + type;
  if (type !== "loading") setTimeout(() => { el.textContent = ""; el.className = "sync-status"; }, 4000);
}

// ── Scroll-reveal ───────────────────────────────────────────────────────────────
function setupReveal() {
  const cards = document.querySelectorAll(".fav-card:not(.reveal-active)");
  if (!cards.length) return;
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        const card = entry.target;
        const idx = [...document.querySelectorAll(".fav-card")].indexOf(card);
        setTimeout(() => card.classList.add("reveal-active"), idx * 80);
        observer.unobserve(card);
      }
    });
  }, { threshold: 0.1 });
  cards.forEach((card) => observer.observe(card));
}

// ── Init ───────────────────────────────────────────────────────────────────────
chrome.storage.local.get({ favorites: [] }, (data) => {
  allFavorites = data.favorites;
  buildTagBar();
  render();
});

document.getElementById("search").addEventListener("input", render);
document.getElementById("filter").addEventListener("change", render);

document.getElementById("clear-all").addEventListener("click", () => {
  if (confirm("Delete all favorites?")) {
    chrome.storage.local.set({ favorites: [] }, () => {
      allFavorites = [];
      activeTag = "all";
      buildTagBar();
      render();
    });
  }
});

document.getElementById("sync-all-btn").addEventListener("click", () => {
  showSyncStatus("Pushing to Google Sheet…", "loading");
  chrome.runtime.sendMessage({ action: "syncAll" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      showSyncStatus("Sync failed: background not responding. Try reloading the extension.", "error");
      return;
    }
    if (res.success) {
      const extra = res.added > 0 ? ` · ${res.added} new pulled from Sheet` : "";
      showSyncStatus(`Pushed ${res.count} items · Sheet is up to date${extra}`, "success");
      // Refresh the grid with any merged data from the sheet
      chrome.storage.local.get({ favorites: [] }, ({ favorites }) => {
        allFavorites = favorites;
        buildTagBar();
        render();
      });
    } else if (res.reason === "no_sheet") {
      showSyncStatus("No Sheet ID set — open Settings first.", "warn");
    } else {
      showSyncStatus("Sync failed: " + res.reason, "error");
    }
  });
});

document.getElementById("pull-sheet-btn").addEventListener("click", () => {
  showSyncStatus("Pulling latest from Google Sheet…", "loading");
  chrome.runtime.sendMessage({ action: "pullFromSheet" }, (res) => {
    if (chrome.runtime.lastError || !res) {
      showSyncStatus("Pull failed: background not responding. Try reloading the extension.", "error");
      return;
    }
    if (res.success) {
      const msg = res.added > 0 || res.updated > 0
        ? `Sheet pulled · ${res.added} new, ${res.updated} updated (${res.total} total rows)`
        : `Sheet pulled · Everything up to date (${res.total} rows)`;
      showSyncStatus(msg, "success");
      chrome.storage.local.get({ favorites: [] }, ({ favorites }) => {
        allFavorites = favorites;
        buildTagBar();
        render();
      });
    } else if (res.reason === "no_sheet") {
      showSyncStatus("No Sheet ID set — open Settings first.", "warn");
    } else {
      showSyncStatus("Pull failed: " + res.reason, "error");
    }
  });
});
