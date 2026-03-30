// Content script: detects Facebook, Instagram, and Threads posts near the viewport

function getFacebookPosts() {
  const posts = [];
  // Facebook feed posts
  const postEls = document.querySelectorAll('[data-pagelet^="FeedUnit"], [role="article"]');
  postEls.forEach((el) => {
    const rect = el.getBoundingClientRect();
    // Only grab posts visible in or near the viewport
    if (rect.top < window.innerHeight + 300 && rect.bottom > -300) {
      const text = el.innerText?.slice(0, 500) || "";
      const images = [...el.querySelectorAll("img")]
        .filter((img) => img.src && img.naturalWidth > 100 && img.naturalHeight > 80)
        .map((img) => img.src);
      const links = [...el.querySelectorAll("a")]
        .map((a) => a.href)
        .filter((h) => h && h.startsWith("http"));
      posts.push({ text, images: images.slice(0, 3), links: links.slice(0, 3) });
    }
  });
  return posts.slice(0, 5);
}

function getInstagramPosts() {
  const posts = [];
  const postEls = document.querySelectorAll("article");
  postEls.forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight + 300 && rect.bottom > -300) {
      const text = el.innerText?.slice(0, 500) || "";
      const images = [...el.querySelectorAll("img")]
        .filter((img) => img.src && img.naturalWidth > 100 && img.naturalHeight > 80)
        .map((img) => img.src);
      const links = [...el.querySelectorAll("a")]
        .map((a) => a.href)
        .filter((h) => h && h.startsWith("http"));
      posts.push({ text, images: images.slice(0, 3), links: links.slice(0, 3) });
    }
  });
  return posts.slice(0, 5);
}

function getThreadsPosts() {
  const posts = [];
  // Threads uses article elements; on a single post page there is usually one main article
  const postEls = document.querySelectorAll("article, [role='article'], div[tabindex='-1']");
  const seen = new Set();
  postEls.forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight + 400 && rect.bottom > -400) {
      // Grab all visible text, skip very short blurbs (likely UI chrome)
      const text = (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 1000);
      if (text.length < 10 || seen.has(text)) return;
      seen.add(text);
      const images = [...el.querySelectorAll("img")]
        .filter((img) => img.src && img.naturalWidth > 100 && img.naturalHeight > 80)
        .map((img) => img.src);
      const links = [...el.querySelectorAll("a")]
        .map((a) => a.href)
        .filter((h) => h && h.startsWith("http"));
      posts.push({ text, images: images.slice(0, 3), links: links.slice(0, 3) });
    }
  });
  // If nothing found via articles, fall back to the full page text
  if (posts.length === 0) {
    const text = document.body.innerText.replace(/\s+/g, " ").trim().slice(0, 1000);
    if (text.length > 10) {
      const images = [...document.querySelectorAll("img")]
        .filter((img) => img.src && img.naturalWidth > 100 && img.naturalHeight > 80)
        .map((img) => img.src);
      posts.push({ text, images: images.slice(0, 3), links: [] });
    }
  }
  return posts.slice(0, 3);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === "getPosts") {
    const hostname = window.location.hostname;
    let posts = [];
    if (hostname.includes("facebook.com")) posts = getFacebookPosts();
    else if (hostname.includes("instagram.com")) posts = getInstagramPosts();
    else if (hostname.includes("threads.com")) posts = getThreadsPosts();
    sendResponse({ posts, url: window.location.href, title: document.title });
  }
});
