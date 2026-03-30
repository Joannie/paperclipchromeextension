const statusEl = document.getElementById("status");

function showStatus(msg, type = "success", duration = 3000) {
  statusEl.textContent = msg;
  statusEl.className = "status " + type;
  if (duration > 0) setTimeout(() => { statusEl.textContent = ""; statusEl.className = "status"; }, duration);
}

function showTags(tags) {
  if (!tags || tags.length === 0) return;
  const preview = document.getElementById("tag-preview");
  const pills = document.getElementById("tag-pills");
  pills.innerHTML = "";
  tags.forEach((tag) => {
    const pill = document.createElement("span");
    pill.className = "tag-pill";
    pill.textContent = tag;
    pills.appendChild(pill);
  });
  preview.style.display = "flex";
}

function saveFavorite(item) {
  showStatus("Saving...", "loading", 0);
  // Include the user's local timezone so background.js can format dates correctly
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  chrome.runtime.sendMessage({ action: "saveFavorite", item, tz }, (res) => {
    if (res.success) {
      showStatus("Saved! AI is tagging...", "loading", 0);

      // Listen for storage change instead of polling
      const onChanged = (changes, area) => {
        if (area !== "local" || !changes.favorites) return;
        const saved = (changes.favorites.newValue || []).find((f) => f.url === item.url);
        if (!saved) return;
        if (saved.tags && saved.tags.length > 0) {
          cleanup();
          showTags(saved.tags);
          showStatus("Tagged & synced to Sheet!", "success");
        } else if (saved.tagFailed) {
          cleanup();
          showStatus("Saved! AI tagging failed — check your API key in Settings.", "error");
        }
      };

      const cleanup = () => {
        chrome.storage.onChanged.removeListener(onChanged);
        clearTimeout(fallback);
      };

      // Fallback: give up after 60s
      const fallback = setTimeout(() => {
        cleanup();
        showStatus("AI tagging failed — took too long. Check your API key in Settings.", "error");
      }, 60000);

      chrome.storage.onChanged.addListener(onChanged);
    } else if (res.reason === "already_saved") {
      showStatus("Already in your favorites.", "warn");
    } else {
      showStatus("Could not save.", "error");
    }
  });
}

// Load current tab info
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs[0];
  document.getElementById("page-title").textContent = tab.title || "Untitled";
  document.getElementById("page-url").textContent = tab.url;

  document.getElementById("save-page-btn").addEventListener("click", async () => {
    let image = "";
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: () => {
          // 1. OG image (highest quality, intended for sharing)
          const og = document.querySelector('meta[property="og:image"]')?.content;
          if (og && og.startsWith("http")) return og;
          // 2. Twitter card image
          const tw = document.querySelector('meta[name="twitter:image"]')?.content;
          if (tw && tw.startsWith("http")) return tw;
          // 3. First <img> with meaningful dimensions
          for (const img of document.querySelectorAll("img")) {
            if (
              img.src && img.src.startsWith("http") &&
              img.naturalWidth > 100 && img.naturalHeight > 80
            ) {
              return img.src;
            }
          }
          return "";
        },
      });
      image = result?.result || "";
    } catch (_) {
      // scripting blocked on chrome:// pages etc. — save without image
    }
    saveFavorite({
      type: "page",
      title: tab.title,
      url: tab.url,
      favicon: tab.favIconUrl || "",
      image,
    });
  });

  const isSocial = tab.url.includes("facebook.com") || tab.url.includes("instagram.com") || tab.url.includes("threads.com");
  if (isSocial) {
    chrome.tabs.sendMessage(tab.id, { action: "getPosts" }, (res) => {
      if (chrome.runtime.lastError || !res) return;
      const posts = res.posts || [];
      if (posts.length === 0) return;

      const section = document.getElementById("posts-section");
      const list = document.getElementById("posts-list");
      const label = document.getElementById("posts-label");
      section.style.display = "block";
      label.textContent = tab.url.includes("instagram.com")
        ? "Instagram posts visible"
        : tab.url.includes("threads.com")
        ? "Threads posts visible"
        : "Facebook posts visible";

      posts.forEach((post, i) => {
        const card = document.createElement("div");
        card.className = "post-card";

        if (post.images[0]) {
          const img = document.createElement("img");
          img.src = post.images[0];
          img.className = "post-img";
          img.onerror = () => img.remove();
          card.appendChild(img);
        }

        const textEl = document.createElement("div");
        textEl.className = "post-text";
        textEl.textContent = post.text || "(No text)";
        card.appendChild(textEl);

        const btn = document.createElement("button");
        btn.className = "btn-save-post";
        btn.textContent = "Save This Post";
        btn.addEventListener("click", () => {
          saveFavorite({
            type: "post",
            title: `Post ${i + 1} from ${new URL(tab.url).hostname}`,
            url: post.links[0] || tab.url,
            text: post.text,
            image: post.images[0] || "",
            source: tab.url,
          });
        });
        card.appendChild(btn);
        list.appendChild(card);
      });
    });
  }
});
