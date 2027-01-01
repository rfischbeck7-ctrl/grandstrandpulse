import { fileURLToPath } from "node:url";
// Builds the static site into dist/ from data/*.airtable.json + site.config.mjs.
import fs from "node:fs/promises";
import path from "node:path";
import { readFileSync, readdirSync } from "node:fs";
import config from "../site.config.mjs";
import comboGuides from "../content/combo-guides.mjs";
import { artSvg } from "./art.mjs";
import { buildCompare } from "./compare.mjs";
import { buildDayCost } from "./costs.mjs";
import { buildEvents, upcomingEvents } from "./events.mjs";
import { tileSvg } from "./tile.mjs";
import { parseHours, weekRows, openingSpec } from "./hours.mjs";

// Google Place IDs (data/place-ids.json, name -> id). Optional; listings without one fall back to a name + address search.
const placeIds = (() => {
  try {
    return JSON.parse(readFileSync(new URL("../data/place-ids.json", import.meta.url), "utf8"));
  } catch {
    return {};
  }
})();

// Social profile links: data/social-auto.json (read from each business's own site) overlaid by data/social.json (hand-checked; null removes a link).
const socialData = (() => {
  const load = (f) => {
    try {
      return JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
    } catch {
      return {};
    }
  };
  const auto = load("social-auto.json");
  const hand = load("social.json");
  const out = {};
  for (const name of new Set([...Object.keys(auto), ...Object.keys(hand)])) {
    if (name.startsWith("_")) continue;
    const merged = { ...(auto[name] || {}), ...(hand[name] || {}) };
    const clean = {};
    for (const [net, url] of Object.entries(merged)) if (url) clean[net] = String(url).replace(/^http:\/\//, "https://");
    if (Object.keys(clean).length) out[name] = clean;
  }
  return out;
})();
// Coordinates from OpenStreetMap's Nominatim geocoder (data/geo.json, made by scripts/geocode.mjs). Credit: OpenStreetMap contributors (ODbL).
const geo = (() => {
  try {
    return JSON.parse(readFileSync(new URL("../data/geo.json", import.meta.url), "utf8"));
  } catch {
    return {};
  }
})();
// Openly licensed photos (data/photos.json, by listing name), used when Airtable has none. Always shown with credit.
const sharedPhotos = (() => {
  try {
    return JSON.parse(readFileSync(new URL("../data/photos.json", import.meta.url), "utf8"));
  } catch {
    return {};
  }
})();
// Extra area photos shown on the home, category, area and planning pages (data/scenes.json), each credited.
const scenes = (() => {
  try {
    return JSON.parse(readFileSync(new URL("../data/scenes.json", import.meta.url), "utf8"));
  } catch {
    return {};
  }
})();
const sceneStrip = (key) => {
  const list = scenes[key] || [];
  return list.length
    ? `<section class="scenes" aria-label="Photos">${list
        .map(
          (p) =>
            `<figure><img src="${esc(p.src)}" alt="${esc(p.caption)}" width="${p.w}" height="${p.h}" loading="lazy"><figcaption>${esc(p.caption)} <a href="${esc(p.page)}" rel="noopener">${esc(p.credit)}</a></figcaption></figure>`
        )
        .join("")}</section>`
    : "";
};
// Longer, per-listing write-ups from the business's own site (data/details/<category>.json, keyed by listing name):
// { "stats": [["Par","72"]], "sections": [{"h":"...","p":["..."],"list":["..."]}], "source": "https://...", "checked": "YYYY-MM-DD" }
const detailCache = {};
const detailsFor = (cat, name) => {
  if (!(cat in detailCache)) {
    try {
      detailCache[cat] = JSON.parse(readFileSync(new URL(`../data/details/${cat}.json`, import.meta.url), "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      detailCache[cat] = {};
    }
  }
  return detailCache[cat][name] || null;
};
// Each category gets its own page shape, so a golf course does not read like a museum.
const DETAIL_SHAPE = {
  "golf": { facts: "The scorecard", compare: "Other courses near here", order: ["stats", "story", "facts", "hours", "gtk"], look: "tiles" },
  "mini-golf": { facts: "The course at a glance", compare: "Other mini golf near here", order: ["facts", "hours", "story", "stats", "gtk"], look: "chips" },
  "live-shows": { facts: "Show details", compare: "Other shows and screens near here", order: ["story", "stats", "facts", "hours", "gtk"], look: "lined" },
  "historic-cultural": { facts: "Visitor details", compare: "More history near here", order: ["story", "gtk", "facts", "hours", "stats"], look: "lined" },
  "nature-eco": { facts: "Trip details", compare: "Other ways to get outside near here", order: ["story", "gtk", "stats", "facts", "hours"], look: "lined" },
  "beaches": { facts: "Beach basics", compare: "Other beaches", order: ["gtk", "story", "facts", "hours", "stats"], look: "chips" },
  "fishing": { facts: "Before you cast", compare: "Other fishing near here", order: ["stats", "facts", "hours", "story", "gtk"], look: "tiles" },
  "thrill-action": { facts: "Ride and booking details", compare: "Other thrills near here", order: ["stats", "story", "gtk", "facts", "hours"], look: "tiles" },
  "family-indoor": { facts: "Good for", compare: "Other indoor fun near here", order: ["hours", "story", "facts", "stats", "gtk"], look: "chips" },
  "breweries-wineries": { facts: "On tap and on site", compare: "Other pours near here", order: ["facts", "story", "hours", "stats", "gtk"], look: "chips" },
  "nightlife": { facts: "What the night is like", compare: "Other nights out near here", order: ["hours", "facts", "story", "stats", "gtk"], look: "chips" },
};
const milesBetween = (a, b) => {
  const R = 3958.8, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const LEAFLET_TAGS = `<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css"><script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js" defer></script><script src="/assets/map.js" defer></script>`;
const SOCIAL_LABELS = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube" };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const origin = `https://${config.domain}`;
const artStamp = Date.now().toString(36);
const buildDate = new Date().toISOString().slice(0, 10);
// AdSense: accept "pub-..." or "ca-pub-..."; anything else turns ads off rather than breaking the build.
const adsensePub = (() => {
  const m = String(config.adsensePublisherId || "").trim().match(/^(?:ca-)?(pub-\d{10,20})$/);
  if (config.adsensePublisherId && !m) console.warn(`AdSense ID "${config.adsensePublisherId}" doesn't look like pub-1234567890123456; ads are off.`);
  return m ? m[1] : "";
})();

// ---------- helpers ----------
const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const slugify = (s) =>
  String(s).toLowerCase().replace(/['’]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const asList = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]);
const telHref = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  return `tel:+${digits.length === 10 ? "1" + digits : digits}`;
};
const plural = (n, noun) => `${n} ${n === 1 ? noun.one : noun.many}`;

// ---------- SEO helpers ----------
// Names people actually search for (the area labels in Airtable are shorter).
const placeName = (area) =>
  ({ "Central Myrtle": "Myrtle Beach", Surfside: "Surfside Beach" })[area] || area || "Myrtle Beach";
const areaLabel = (a) => ({ "Central Myrtle": "Central Myrtle Beach", Surfside: "Surfside Beach" })[a] || a;
const catKeyword = {
  "mini-golf": "Mini golf",
  "breweries-wineries": "Brewery",
  nightlife: "Nightlife",
  "thrill-action": "Things to do",
  "family-indoor": "Family fun",
  "nature-eco": "Nature & tours",
  "live-shows": "Shows & movies",
  fishing: "Fishing",
  golf: "Golf course",
  "historic-cultural": "History & museums",
  beaches: "Things to do",
};
// First candidate that fits in about 60 characters (what Google shows), else the shortest.
const fit = (...cands) => cands.find((c) => c.length <= 60) || cands[cands.length - 1];
// " in Place" unless the name already says it
const inPlace = (item) => (item.name.toLowerCase().includes(placeName(item.area).toLowerCase()) ? "" : ` in ${placeName(item.area)}`);
const brandSuffix = ` | ${config.siteName}`;
// Cut text at a sentence or word boundary, never mid-word.
function trimDesc(text, max = 155) {
  const t = (text || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  if (sentence > 80) return cut.slice(0, sentence + 1);
  return cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:\-–]+$/, "") + "…";
}
// "123 Main St, Myrtle Beach, SC 29577" -> PostalAddress (falls back to plain text).
function postalAddress(addr) {
  const city = (addr || "").match(/^([^,]+),\s*([A-Z]{2})\s*(\d{5})?$/);
  if (city) return { "@type": "PostalAddress", addressLocality: city[1].trim(), addressRegion: city[2], addressCountry: "US", ...(city[3] ? { postalCode: city[3] } : {}) };
  const m = (addr || "").match(/^(.*?),\s*([^,]+),\s*([A-Z]{2})\s*(\d{5})?$/);
  if (!m) return addr;
  const a = { "@type": "PostalAddress", streetAddress: m[1].trim(), addressLocality: m[2].trim(), addressRegion: m[3], addressCountry: "US" };
  if (m[4]) a.postalCode = m[4];
  return a;
}
const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");

async function write(rel, content) {
  const file = path.join(dist, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}
async function copyDir(src, dest) {
  try {
    await fs.cp(src, dest, { recursive: true });
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}

// ---------- load data ----------
const areaNames = config.areas.map((a) => a.name);
const categories = [];
for (const cat of config.categories) {
  const file = path.join(root, "data", `${cat.slug}.airtable.json`);
  const raw = JSON.parse(await fs.readFile(file, "utf8"));
  const f = cat.fields;
  const used = new Set();
  const items = raw.records
    .filter((r) => r.fields[f.published] === true && r.fields[f.name])
    .map((r) => {
      const x = r.fields;
      let slug = slugify(x[f.name]);
      while (used.has(slug)) slug += "-2";
      used.add(slug);
      const photo = asList(x[f.photo])[0];
      return {
        id: r.id,
        slug,
        name: x[f.name],
        area: x[f.area] || "",
        description: x[f.description] || "",
        subtitle: f.subtitle ? x[f.subtitle] || "" : "",
        address: x[f.address] || "",
        phone: x[f.phone] || "",
        website: safeUrl(x[f.website]),
        maps:
          safeUrl(x[f.maps]) ||
          (x[f.address]
            ? "https://www.google.com/maps/search/?api=1&query=" +
              encodeURIComponent(`${x[f.name]}, ${x[f.address]}`)
            : ""),
        directions:
          "https://www.google.com/maps/dir/?api=1&destination=" +
          encodeURIComponent(x[f.address] ? `${x[f.name]}, ${x[f.address]}` : `${x[f.name]}, ${x[f.area] || "Myrtle Beach"}, SC`),
        photo: photo?.localPath ? { src: photo.localPath, w: photo.width, h: photo.height } : sharedPhotos[x[f.name]] ? { src: sharedPhotos[x[f.name]].src, w: sharedPhotos[x[f.name]].w, h: sharedPhotos[x[f.name]].h } : null,
        photoCredit: x[f.photoCredit] || sharedPhotos[x[f.name]]?.credit || "",
        photoPage: photo?.localPath ? "" : sharedPhotos[x[f.name]]?.page || "",
        photoCaption: photo?.localPath ? "" : sharedPhotos[x[f.name]]?.caption || "",
        morePhotos: photo?.localPath ? [] : sharedPhotos[x[f.name]]?.more || [],
        // Visitor details (same field names in every table).
        week: (() => {
          try {
            return parseHours(x["Hours"]);
          } catch (e) {
            console.warn(`Hours for ${x[f.name]} (${cat.slug}) skipped: ${e.message}`);
            return null;
          }
        })(),
        hoursNote: x["Hours Note"] || "",
        price: x["Price"] || "",
        priceLevel: x["Price Level"] || "",
        goodToKnow: asList(x["Good to Know"]),
        bookingLink: safeUrl(x["Booking Link"]),
        affiliateUrl: safeUrl(x["Affiliate URL"]),
        detailsSource: safeUrl(x["Details Source"]),
        detailsChecked: x["Details Checked"] || "",
        raw: x,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  categories.push({ ...cat, items });
}

// A listing with no hours, price or useful hours note is kept off Google (noindex, not in the sitemap, no ad code)
// until the business posts details or AdSense approves. Turn off with hideThinListings in site.config.mjs.
const isThin = (cat, item) =>
  config.hideThinListings === true &&
  cat.slug !== "beaches" &&
  !item.week && !item.price && !item.priceLevel &&
  !/\d\s?[AP]M|open (daily|year-round)/i.test(item.hoursNote);

// Version stamps so browsers fetch a fresh stylesheet/script after every change (no stale cached CSS).
const assetVersion = async (rel) =>
  (await import("node:crypto")).createHash("sha1").update(await fs.readFile(path.join(root, "public", rel))).digest("hex").slice(0, 10);
const cssV = await assetVersion("assets/styles.css");
const jsV = await assetVersion("assets/app.js");

// ---------- shared pieces ----------
const fonts =
  "https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400&family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Bowlby+One&display=swap";

function layout({ title, description, canonical, body, jsonLd, active, hero = "", theme = null, heroClass = "", noindex = false }) {
  const nav = categories
    .map(
      (c) =>
        `<a href="/${c.slug}/"${active === c.slug ? ' aria-current="page"' : ""}>${esc(c.title)}</a>`
    )
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex,follow">\n' : ""}<link rel="canonical" href="${origin}${canonical}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${origin}${canonical}">
<meta property="og:site_name" content="${esc(config.siteName)}">
<meta property="og:image" content="${origin}/og.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${origin}/og.png">
<meta name="theme-color" content="#0f3346">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${fonts}">
<link rel="stylesheet" href="/assets/styles.css?v=${cssV}">
<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "705918fd09ec4c5ea62d8f0913d631a9"}'></script>
${adsensePub && !noindex && !["/add-your-business/", "/contact/", "/privacy/", "/terms/"].includes(canonical) ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-${adsensePub}" crossorigin="anonymous"></script>` : ""}
${[].concat(jsonLd || []).map((j) => `<script type="application/ld+json">${JSON.stringify(j).replace(/</g, "\\u003c")}</script>`).join("\n")}
</head>
<body${theme ? ` class="themed" style="--band-a:${theme.a};--band-b:${theme.b};--tint:${theme.tint}"` : ""}>
<a class="skip" href="#main">Skip to content</a>
${hero ? `<div class="hero-wrap${heroClass ? " " + heroClass : ""}">` : ""}<header class="site-head">
  <a class="brand" href="/" aria-label="${esc(config.siteName)} home">
    <svg class="brand-mark" viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12" fill="none" stroke="currentColor" stroke-width="2.5"/><g transform="rotate(40 14 14)"><path d="M14 4.5 17.4 14H10.6Z" fill="#ffc93c" stroke="#0f3346" stroke-width="1.2" stroke-linejoin="round"/><path d="M10.6 14H17.4L14 23.5Z" fill="#0f3346"/></g></svg>
    <span>${esc(config.siteName)}</span>
  </a>
  <nav class="site-nav" aria-label="Categories"><div class="site-nav-inner">${nav}<a href="/plan-my-day/"${active === "plan-my-day" ? ' aria-current="page"' : ""}>Plan my day</a><a href="/day-cost/">Costs</a><a href="/events/"${active === "events" ? ' aria-current="page"' : ""}>Events</a><a class="nav-search" href="/search/"${active === "search" ? ' aria-current="page"' : ""}>Search</a></div></nav>
</header>
${hero ? hero + "</div>" : ""}
<main id="main">
${body}
</main>
<footer class="site-foot">
  <p>Hours and prices change, so call ahead before you drive over. <a href="/editorial-policy/">Where our details come from</a>.</p>
  ${config.contactEmail ? `<p>Run one of these places, or spotted something wrong? <a href="mailto:${esc(config.contactEmail)}">Email ${esc(config.contactEmail)}</a>.</p>` : ""}
  <nav class="foot-links" aria-label="More">
    <a href="/saved/">Saved places</a> <a href="/search/">Search everything</a> <a href="/areas/">Browse by area</a> <a href="/guides/">Guides</a> <a href="/plan/">Plan your trip</a> <a href="/compare/">Compare prices</a> <a href="/map/">Map</a> <a href="/conditions/">Tides &amp; forecast</a> <a href="/add-your-business/">Add or fix a listing</a> <a href="/about/">About</a> <a href="/editorial-policy/">How we research</a> <a href="/contact/">Contact</a> <a href="/privacy/">Privacy</a> <a href="/terms/">Terms</a>
  </nav>
  <p class="foot-small">© ${new Date().getFullYear()} ${esc(config.siteName)}. ${esc(config.tagline || "")}. Listings last refreshed ${buildDate}.</p>
</footer>
<script src="/assets/app.js?v=${jsV}" defer></script>
</body>
</html>`;
}

// The coastline: land up-left, Atlantic down-right, areas as pins along the shore.
function coastline({ counts = {}, interactive = false, highlight = null, linkBase = null, id = "coast" }) {
  const pins = config.areas
    .map((a, i) => {
      const n = counts[a.name];
      const label = `${esc(a.name)}${n !== undefined ? `<span class="pin-count">${n}</span>` : ""}`;
      const style = `style="--x:${a.x}%;--y:${a.y}%;--i:${i}"`;
      const cls = `pin${highlight === a.name ? " is-here" : ""}${highlight && highlight !== a.name ? " is-dim" : ""}`;
      if (interactive) {
        return `<button type="button" class="${cls}" ${style} data-area="${esc(a.name)}" aria-pressed="false"${n === 0 ? " disabled" : ""}><span class="pin-dot" aria-hidden="true"></span><span class="pin-label">${label}</span></button>`;
      }
      if (linkBase) {
        return `<a class="${cls}" ${style} href="${linkBase}?area=${slugify(a.name)}"><span class="pin-dot" aria-hidden="true"></span><span class="pin-label">${label}</span></a>`;
      }
      return `<span class="${cls}" ${style}><span class="pin-dot" aria-hidden="true"></span><span class="pin-label">${label}</span></span>`;
    })
    .join("");
  return `<div class="coast" id="${id}">
  <svg class="coast-map" viewBox="0 0 1000 560" preserveAspectRatio="none" aria-hidden="true">
    <path class="coast-land" d="M0 0H1000V36C930 78 885 108 840 134S700 210 610 258 460 330 380 370 250 420 190 454 70 520 0 548Z"/>
    <path class="coast-line" pathLength="1" d="M1000 36C930 78 885 108 840 134S700 210 610 258 460 330 380 370 250 420 190 454 70 520 0 548"/>
    <path class="coast-surf" d="M1000 70C930 112 885 142 840 168S700 244 610 292 460 364 380 404 250 454 190 488 70 554 0 582"/>
  </svg>
  <span class="coast-sea">Atlantic Ocean</span>
  ${pins}
</div>`;
}

function tagList(cat, item) {
  const tags = cat.tags.flatMap((t) => asList(item.raw[t]));
  return tags.length ? `<ul class="tags">${tags.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "";
}

function photoOrPlate(item, size = "card", cat) {
  if (item.photo) {
    return `<img src="${esc(item.photo.src)}" alt="${esc(item.name)}" loading="${size === "card" ? "lazy" : "eager"}"${item.photo.w ? ` width="${item.photo.w}" height="${item.photo.h}"` : ""}>`;
  }
  // No photo yet: themed illustration generated from the listing, replaced automatically once a photo is added in Airtable.
  if (cat) {
    return `<img class="art" src="/art/${cat.slug}/${item.slug}.svg?v=${artStamp}" alt="" width="400" height="240" loading="${size === "card" ? "lazy" : "eager"}" aria-hidden="true">`;
  }
  const word = item.subtitle || item.area || item.name;
  return `<div class="plate" aria-hidden="true"><span>${esc(word)}</span></div>`;
}

// "Open now" badge: filled in by app.js from the weekly schedule, in Myrtle Beach time.
const openBadge = (item) =>
  item.week ? `<span class="open-badge" data-hours="${esc(JSON.stringify(item.week))}" hidden></span>` : "";
const priceTag = (item) =>
  item.priceLevel ? `<span class="price-level" title="${esc(priceWords[item.priceLevel] || "")}">${esc(item.priceLevel)}</span>` : "";
const priceWords = { Free: "Free", $: "Under about $15 per person", $$: "About $15–40 per person", $$$: "Over about $40 per person" };
const metaLine = (item, cls) => {
  const bits = [openBadge(item), priceTag(item)].filter(Boolean);
  return bits.length ? `<p class="${cls}">${bits.join("")}</p>` : "";
};
const reviewLinks = (item) => {
  const where = item.address || "Myrtle Beach, SC";
  const pid = placeIds[item.name];
  const google =
    "https://www.google.com/maps/search/?api=1&query=" +
    encodeURIComponent(`${item.name}, ${where}`) +
    (pid ? "&query_place_id=" + encodeURIComponent(pid) : "");
  const yelp = "https://www.yelp.com/search?find_desc=" + encodeURIComponent(item.name) + "&find_loc=" + encodeURIComponent(where);
  return `<a class="btn btn-review" href="${esc(google)}" target="_blank" rel="noopener">Google reviews</a><a class="btn btn-review" href="${esc(yelp)}" target="_blank" rel="noopener">Yelp reviews</a>`;
};
const fmtDate = (iso) => {
  const d = new Date(iso + "T12:00:00");
  return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
};

function actionButtons(item, { compact = false } = {}) {
  const out = [];
  if (item.directions) out.push(`<a class="btn btn-go" href="${esc(item.directions)}" target="_blank" rel="noopener">Get directions</a>`);
  if (item.phone && !compact) out.push(`<a class="btn" href="${telHref(item.phone)}">Call ${esc(item.phone)}</a>`);
  if (item.website && !compact) out.push(`<a class="btn" href="${esc(item.website)}" target="_blank" rel="noopener">Visit website</a>`);
  // A partner link takes the highlighted button; the business's own booking page stays beside it.
  if (item.affiliateUrl && !compact) out.push(`<a class="btn btn-book" href="${esc(item.affiliateUrl)}" target="_blank" rel="sponsored nofollow noopener">Check Ticket Availability</a>`);
  if (item.bookingLink && !compact) out.push(`<a class="btn${item.affiliateUrl ? "" : " btn-book"}" href="${esc(item.bookingLink)}" target="_blank" rel="noopener">${item.affiliateUrl ? "Book direct" : "Tickets &amp; booking"}</a>`);
  if (!compact) out.push(reviewLinks(item));
  return out.length ? `<div class="actions">${out.join("")}</div>` : "";
}

// ---------- pages ----------

// ---------- extra schema types, guides and extra pages ----------
function schemaTypes(cat, item) {
  const t = `${item.subtitle} ${item.name}`.toLowerCase();
  const out = ["TouristAttraction"];
  if (cat.slug === "breweries-wineries") out.push(/wine|vineyard/.test(t) ? "Winery" : "Brewery");
  else if (cat.slug === "nightlife") out.push(/bar|saloon|pub/.test(t) ? "BarOrPub" : "NightClub");
  else if (/movie/.test(t)) out.push("MovieTheater");
  else if (cat.slug === "live-shows") out.push("PerformingArtsTheater");
  else if (/aquarium/.test(t)) out.push("Aquarium");
  else if (/museum/.test(t)) out.push("Museum");
  else if (/state park|park|reserve|garden/.test(t) && cat.slug === "nature-eco") out.push("Park");
  else if (cat.slug === "mini-golf") out.push("SportsActivityLocation");
  else if (/bowling/.test(t)) out.push("BowlingAlley");
  else if (/amusement|water park/.test(t)) out.push("AmusementPark");
  return out;
}

const areaIntros = {
  "North Myrtle Beach": [
    "North Myrtle Beach sits at the top of the Grand Strand, close to the North Carolina line. It takes in Cherry Grove, Ocean Drive, Crescent Beach and Windy Hill, and it is generally quieter and more residential than the stretch around downtown Myrtle Beach.",
    "Along Highway 17 you'll find mini golf, wineries and breweries, music venues and family attractions, while the beachfront side has piers, small beach bars and a relaxed pace. Little River, just north, adds harbor-side boat tours and fishing charters.",
  ],
  "Central Myrtle": [
    "Central Myrtle Beach is the busiest part of the coast. The Boardwalk and Ocean Boulevard run along the beach, Broadway at the Beach and its surrounding blocks hold many of the big attractions, and Kings Highway and the Highway 17 Bypass carry most of the mini golf, theaters and family fun.",
    "Expect crowds in summer and on holiday weekends, and plan for parking. Many places here sit a short drive from the oceanfront, so a car or rideshare is the easiest way to link several stops in one day.",
  ],
  "Surfside": [
    "Surfside Beach, just south of Myrtle Beach, bills itself as the family beach and has a smaller-town feel, with a public pier and a wide, easy beach. Garden City Beach lies a little farther south.",
    "The stops listed here range from beach and pier time to mini golf, arcades and indoor fun for a day when the weather doesn't cooperate.",
  ],
  "Murrells Inlet": [
    "Murrells Inlet is a working fishing village on a tidal marsh, and the marsh is the draw. The MarshWalk follows the water, boats leave from the inlet for dolphin watches and fishing trips, and the marsh side faces west, which makes it one of the better places on the coast to watch the sun go down.",
    "Close by are Brookgreen Gardens and Huntington Beach State Park, so the area works well for a slower day of nature, wildlife and gardens as well as an evening out.",
  ],
  "Little River": [
    "Little River is the northernmost town on the Grand Strand, a working waterfront on the Intracoastal Waterway just over the North Carolina line. Charter boats, dolphin tours and jet skis leave from its docks, and the town has a sports park, a pickleball and golf venue, and a mini golf course.",
    "It sits next to North Myrtle Beach, so many visitors pair a morning on the water here with an afternoon on the beach.",
  ],
  "Conway": [
    "Conway is the Horry County seat, about half an hour inland from the beaches, with a small historic downtown beside the Waccamaw River. It is a calmer alternative to the oceanfront, with local theater, a river park and a county museum.",
    "The Horry County Museum and its L.W. Paul Living History Farm cover local history, Theatre of the Republic stages plays on Main Street, and a modern movie theater is close by. Most visitors combine Conway with a beach day.",
  ],
  "Georgetown": [
    "Georgetown is the quiet end of the Grand Strand. Founded in 1729, it is one of South Carolina's oldest port cities, with a walkable historic district along the Sampit River, a Harborwalk, and several museums.",
    "Visitors come for history, the Lowcountry rice-plantation story, and boat tours of the surrounding waterways and Winyah Bay. It is about a 45-minute drive from central Myrtle Beach, so most people give it a half or full day.",
  ],
};
const guideMore = {
  "rainy-day": "Summer storms along the coast often pass within an hour or two, but a wet day can last longer. Hours change by season, and ticketed shows and escape rooms often fill up, so call ahead or book online before you set out.",
  "free-things-to-do": "Beaches are public, but some towns charge for parking or have metered spots near beach access points, so check the town's rules before you go. Museums and parks that list a small fee are still among the cheaper ways to spend a day.",
  "indoor-mini-golf": "Indoor courses stay open on hot afternoons and in bad weather, and some are part of a larger arcade or bowling venue. Hours shift between seasons, so check the listing and call if you're planning around closing time.",
  "sunset-and-views": "A note on direction: the Grand Strand beachfront faces southeast, so the ocean is the place for sunrise rather than sunset. For sunsets, head to the west-facing marsh and river side, such as the Murrells Inlet MarshWalk or the Georgetown Harborwalk. The piers and beaches below are best at sunrise or in the golden light just after.",
  "on-the-water": "Dolphins are regularly seen in the inlets and nearshore waters, but sightings are never guaranteed. Many boat and rental operators run seasonally, so confirm the schedule, bring sun protection and arrive a little early.",
  "after-dark": "Many nightlife venues are 21 and over, and some shows have their own age rules, so check before bringing kids. Hours vary by night and season, and a rideshare is often easier than finding parking.",
  "with-kids": "Check each place for height or age limits before you go, and look for combo tickets if you plan several stops in a day. Mini golf and the indoor attractions both work well in the summer heat."
};
const inCat = (c, ...slugs) => slugs.includes(c.slug);
const guides = [
  {
    slug: "rainy-day",
    title: "Rainy-day ideas",
    intro: "Showers on the Strand don't have to cancel the day. These are indoor or covered picks: theaters, museums, escape rooms, bowling, indoor mini golf and tasting rooms.",
    test: (c, i) =>
      inCat(c, "family-indoor", "live-shows", "historic-cultural", "breweries-wineries") ||
      (c.slug === "mini-golf" && /indoor|hybrid/i.test(asList(i.raw["Indoor / Outdoor"]).join(" "))) ||
      (c.slug === "thrill-action" && /go-kart|trampoline|bowling/i.test(i.subtitle)),
  },
  {
    slug: "on-the-water",
    title: "On the water",
    intro: "Dolphin cruises, kayaks, jet skis, parasailing and waterfront stops from the marsh to the open ocean.",
    test: (c, i) =>
      (c.slug === "nature-eco" && /dolphin|kayak|paddle|boat|harbor|marsh|boardwalk|pier/i.test(`${i.subtitle} ${i.name}`)) ||
      (c.slug === "thrill-action" && /parasail|jet ski|boat/i.test(i.subtitle)) ||
      (inCat(c, "nightlife", "breweries-wineries") && /waterfront|marsh|oceanfront|pier|bay|ocean/i.test(`${i.name} ${i.description}`)),
  },
  {
    slug: "free-things-to-do",
    title: "Free things to do",
    intro: "Not every good day on the Grand Strand costs money. Beaches, public piers, boardwalk strolls and a few parks and museums are free or close to it. Check each listing for current hours and any parking or entry fees, since those can change by season.",
    test: (c, i) => c.slug === "beaches" || i.priceLevel === "Free",
  },
  {
    slug: "indoor-mini-golf",
    title: "Indoor mini golf",
    intro: "Mini golf is a Myrtle Beach tradition, and a few courses are fully or partly indoors, so a rainy afternoon or a hot July day doesn't cancel the round. Look at each listing for the course style and the hours before you go.",
    test: (c, i) => c.slug === "mini-golf" && /indoor|hybrid/i.test(asList(i.raw["Indoor / Outdoor"]).join(" ")),
  },
  {
    slug: "sunset-and-views",
    title: "Sunset and waterfront views",
    intro: "Piers, boardwalks, marsh-side docks and oceanfront decks are the best places on the Strand to watch the light change. Pick a spot, check the hours, and plan to arrive a little before sunset.",
    test: (c, i) =>
      c.slug === "beaches" ||
      (c.slug === "fishing" && /pier/i.test(`${i.name} ${i.subtitle}`)) ||
      (c.slug === "nature-eco" && /boardwalk|harborwalk|marshwalk|state park/i.test(`${i.subtitle} ${i.name}`)) ||
      (inCat(c, "nightlife") && /pier|oceanfront|sunset/i.test(i.name)),
  },
  {
    slug: "after-dark",
    title: "After dark",
    intro: "Live music, dance floors, rooftop bars, breweries, comedy and big stage shows once the sun goes down.",
    test: (c) => inCat(c, "nightlife", "live-shows", "breweries-wineries"),
  },
  {
    slug: "with-kids",
    title: "With the kids",
    intro: "Mini golf, go-karts, aquariums, trampolines and wildlife, the stops that keep a whole family busy.",
    test: (c, i) =>
      inCat(c, "mini-golf", "family-indoor") ||
      (c.slug === "thrill-action" && !/jet ski|parasail/i.test(i.subtitle)) ||
      (c.slug === "nature-eco" && /alligator|safari|dolphin|state park/i.test(`${i.name} ${i.subtitle}`)),
  },
];
const allItems = categories.flatMap((c) => c.items.map((i) => ({ c, i })));
// Held combination guides: off until config.showComboGuides is true, and never with fewer than 4 places.
if (config.showComboGuides) guides.push(...comboGuides.filter((g) => allItems.filter((r) => g.test(r.c, r.i)).length >= 4));
// Partner-link wording on the policy pages only appears once some listing actually has one.
const hasAffiliate = allItems.some(({ i }) => i.affiliateUrl);
const ticketTag = (item) => (item.affiliateUrl ? `<p class="listing-tickets"><a href="${esc(item.affiliateUrl)}" target="_blank" rel="sponsored nofollow noopener">Check tickets (partner link)</a></p>` : "");
const itemCards = (rows) =>
  `<ul class="listings">${rows
    .map(
      ({ c, i }) => `<li class="listing" data-area="${esc(i.area)}">
  <a class="listing-media" href="/${c.slug}/${i.slug}/" tabindex="-1" aria-hidden="true">${photoOrPlate(i, "card", c)}</a>
  <div class="listing-body">
    <p class="listing-area">${esc(i.area)}</p>
    <h3 class="listing-name"><a href="/${c.slug}/${i.slug}/">${esc(i.name)}</a></h3>
    ${ticketTag(i)}
    <p class="listing-sub">${esc(c.title)}${i.subtitle ? ` · ${esc(i.subtitle)}` : ""}</p>
    <p class="listing-desc">${esc(i.description)}</p>
  </div>
</li>`
    )
    .join("")}</ul>`;
const simplePage = (title, description, canonical, inner, extra = {}) =>
  layout({ title: `${title} | ${config.siteName}`, description, canonical, active: extra.active, jsonLd: extra.jsonLd, body: `<section class="page-text">\n${inner}\n</section>` });

// Hand-written pages live in content/: categories/<slug>.json (an essay under each category list)
// and plan/<slug>.json (extra Plan pages). Shape: { sections: [{ h, p: [paragraphs], list: [bullets] }] }
const readContent = (dir) => {
  const base = path.join(root, "content", dir);
  try {
    return readdirSync(base).filter((f) => f.endsWith(".json")).map((f) => ({ slug: f.replace(/\.json$/, ""), ...JSON.parse(readFileSync(path.join(base, f), "utf8")) }));
  } catch {
    return [];
  }
};
// Link the first mention of each listing name in hand-written text to its page.
const linkTargets = (() => {
  const m = new Map();
  for (const { c, i } of allItems) {
    if (c.slug === "beaches" || i.name.length < 8 || areaNames.includes(i.name)) continue;
    if (!m.has(esc(i.name))) m.set(esc(i.name), `/${c.slug}/${i.slug}/`);
  }
  const keys = [...m.keys()].sort((a, b) => b.length - a.length);
  const re = keys.length ? new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g") : null;
  return { m, re };
})();
const txt = (t, used) => {
  const h = esc(t);
  if (!used || !linkTargets.re) return h;
  return h.replace(linkTargets.re, (name) => {
    if (used.has(name)) return name;
    used.add(name);
    return `<a href="${linkTargets.m.get(name)}">${name}</a>`;
  });
};
const sectionsHtml = (sections = [], used = new Set()) =>
  sections.map((s) => `${s.h ? `<h2>${esc(s.h)}</h2>` : ""}${(s.p || []).map((t) => `<p>${txt(t, used)}</p>`).join("")}${s.list ? `<ul>${s.list.map((t) => `<li>${txt(t, used)}</li>`).join("")}</ul>` : ""}`).join("\n");
const placesHtml = (names = []) => {
  const rows = names.map((n) => allItems.find((r) => r.i.name === n)).filter(Boolean);
  return rows.length ? `<h2>Places mentioned</h2>\n${itemCards(rows)}` : "";
};
const planPages = readContent("plan").sort((a, b) => (a.order || 99) - (b.order || 99));
// Plan pages that mention each listing by name (from their `places` arrays), for "Featured in" links on listing pages.
const plansByPlace = new Map();
for (const p of planPages) for (const n of p.places || []) plansByPlace.set(n, [...(plansByPlace.get(n) || []), p]);
const relatedPlanHtml = (p) => {
  // rotate through the other pages, starting after this one, so every page gets linked from somewhere
  const at = planPages.findIndex((o) => o.slug === p.slug);
  const others = [...planPages.slice(at + 1), ...planPages.slice(0, Math.max(at, 0))].filter((o) => o.slug !== p.slug).slice(0, 6);
  return others.length ? `<h2>More planning pages</h2><ul class="hub-list">${others.map((o) => `<li><a href="/plan/${o.slug}/"><strong>${esc(o.title)}</strong><span>${esc(o.summary || "")}</span></a></li>`).join("")}</ul>` : "";
};
const categoryEssays = Object.fromEntries(readContent("categories").map((e) => [e.slug, e]));
const compareLinks = { "mini-golf": "mini-golf-prices", "family-indoor": "rain-or-shine-prices", "thrill-action": "water-tour-prices", "nature-eco": "attraction-prices", "historic-cultural": "attraction-prices" };
const categoryEssayHtml = (slug) => {
  const e = categoryEssays[slug];
  return e ? `\n<section class="page-text wide cat-essay">${e.title ? `<h2>${esc(e.title)}</h2>` : ""}${sectionsHtml(e.sections)}${compareLinks[slug] ? `<p><a href="/compare/${compareLinks[slug]}/">Compare prices side by side</a></p>` : ""}</section>` : "";
};

async function buildExtraPages() {
  // site-wide search index + page
  await write(
    "search-index.json",
    JSON.stringify(
      allItems.map(({ c, i }) => ({ n: i.name, u: `/${c.slug}/${i.slug}/`, c: c.title, a: i.area, t: i.subtitle, d: i.description }))
    )
  );
  await write(
    "search/index.html",
    layout({
      title: `Search everything | ${config.siteName}`,
      description: "Search every mini golf course, brewery, bar, show, museum and outdoor spot on the Grand Strand.",
      canonical: "/search/",
      active: "search",
      noindex: true,
      body: `<section class="page-text search-page">
<h1>Search the Grand Strand</h1>
<label class="search"><span class="visually-hidden">Search all listings</span><input type="search" id="gq" placeholder="Try pirates, dolphins, brewery, kids, rooftop" autocomplete="off" autofocus></label>
<p class="result-count" id="gcount" aria-live="polite">${allItems.length} places</p>
<ul class="search-results" id="gresults"></ul>
<noscript><p>Search needs JavaScript. You can <a href="/areas/">browse by area</a> or pick a category above.</p></noscript>
</section>`,
    })
  );

  // saved places (stored only in the visitor's own browser)
  await write(
    "saved/index.html",
    layout({
      title: `Saved places | ${config.siteName}`,
      description: "Places you've saved while browsing, kept in your own browser.",
      canonical: "/saved/",
      noindex: true,
      body: `<section class="page-text search-page">
<h1>Saved places</h1>
<p id="saved-note">Tap the heart on any listing to save it here. Your list stays in this browser only, on this device. We don't keep it.</p>
<ul class="search-results" id="saved-results"></ul>
<p><button type="button" class="btn" id="saved-clear" hidden>Clear saved places</button></p>
<noscript><p>Saved places needs JavaScript.</p></noscript>
</section>`,
    })
  );
  // area hubs
  const areaBlurbs = {
    "North Myrtle Beach": "Beach towns with shag clubs, golf and a fishing pier",
    "Central Myrtle": "The Boardwalk, Broadway at the Beach and most big attractions",
    "Surfside": "A smaller family beach town with a pier of its own",
    "Murrells Inlet": "Marsh walk, boat trips and gardens close by",
    "Little River": "A working waterfront with charter boats and dolphin trips",
    "Conway": "A river town inland, with theater and local history",
    "Georgetown": "A historic port with museums and a riverfront walk",
  };
  const areaCards = areaNames
    .map((a) => {
      const rows = allItems.filter((r) => r.i.area === a);
      return rows.length
        ? `<li><a href="/areas/${slugify(a)}/"><strong>${esc(a)}</strong><span>${areaBlurbs[a] ? `${esc(areaBlurbs[a])} &middot; ` : ""}${rows.length} places</span></a></li>`
        : "";
    })
    .join("");
  await write(
    "areas/index.html",
    simplePage("Browse by area", "Pick a stretch of the Grand Strand, from North Myrtle Beach to Georgetown, and see everything to do there.", "/areas/",
      `<h1>Browse by area</h1><p>Where are you staying? Pick a stretch of coast and see everything on the Strand near it.</p>
<p>From north to south, the coast runs from Little River through North Myrtle Beach and Myrtle Beach to Surfside Beach, Murrells Inlet, Pawleys Island and Georgetown. Conway sits inland on the Waccamaw River. Little River and Murrells Inlet are known for their waterfronts and boats, the middle of the Strand holds most of the big attractions, and Georgetown and Conway lean toward history and slower days. Each area page below groups its places by type.</p>
${coastline({ linkBase: "/areas/", id: "coast-areas" }).replace(/href="\/areas\/\?area=([a-z0-9-]+)"/g, 'href="/areas/$1/"')}
<ul class="hub-list">${areaCards}</ul>`)
  );
  // Local notes for an area (content/areas/<slug>.json) plus quick picks worked out from its listings.
  const areaExtra = (a, rows) => {
    let notes = [];
    try {
      notes = JSON.parse(readFileSync(new URL(`../content/areas/${slugify(a)}.json`, import.meta.url), "utf8")).sections || [];
    } catch (e) {
      notes = [];
    }
    const links = (list) => list.slice(0, 8).map((r) => `<a href="/${r.c.slug}/${r.i.slug}/">${esc(r.i.name)}</a>`).join(", ");
    const free = rows.filter((r) => r.c.slug === "beaches" || r.i.priceLevel === "Free");
    const indoor = rows.filter((r) => ["family-indoor", "historic-cultural", "live-shows", "breweries-wineries"].includes(r.c.slug) && !/pier|walk|farm|tour|plantation|vineyard/i.test(r.i.name));
    const late = rows.filter((r) => (r.i.week?.[5] || []).some(([, close]) => close >= 21 * 60));
    const picks = [["Free to visit", free], ["Indoors when it rains", indoor], ["Open past 9 pm on Fridays", late]].filter(([, list]) => list.length);
    const names = new Set(rows.map((r) => r.i.name));
    const plans = planPages.filter((p) => (p.places || []).filter((n) => names.has(n)).length >= 3).slice(0, 5);
    return `${notes.map((n) => `<h2>${esc(n.h)}</h2>${n.p.map((t) => `<p>${esc(t)}</p>`).join("")}`).join("")}${picks.length ? `<h2>Quick picks</h2><dl class="quick-picks">${picks.map(([label, list]) => `<dt>${label}</dt><dd>${links(list)}</dd>`).join("")}</dl>` : ""}${plans.length ? `<p>Day plans that pass through: ${plans.map((p) => `<a href="/plan/${p.slug}/">${esc(p.title)}</a>`).join(", ")}.</p>` : ""}`;
  };
  for (const a of areaNames) {
    const rows = allItems.filter((r) => r.i.area === a);
    if (!rows.length) continue;
    const present = categories.filter((c) => rows.some((x) => x.c === c));
    // A small area gets one full grid; headings over one or two cards each look empty.
    const compact = rows.length <= 15;
    const sections = compact
      ? `<p>${present.map((c) => `<a href="/${c.slug}/?area=${slugify(a)}">${esc(c.title)}</a> (${rows.filter((x) => x.c === c).length})`).join(" &middot; ")}</p>\n${itemCards(present.flatMap((c) => rows.filter((x) => x.c === c)))}`
      : present
          .map((c) => {
            const r = rows.filter((x) => x.c === c);
            return `<h2><a href="/${c.slug}/?area=${slugify(a)}">${esc(c.title)}</a> <small>${r.length}</small></h2>\n${itemCards(r)}`;
          })
          .join("\n");
    await write(
      `areas/${slugify(a)}/index.html`,
      layout({
        title: fit(`Things to do in ${areaLabel(a)}${brandSuffix}`, `Things to do in ${areaLabel(a)}`),
        description: `${rows.length} places to go in ${areaLabel(a)}: mini golf, breweries, nightlife, shows, attractions and outdoor spots, with directions and phone numbers.`,
        canonical: `/areas/${slugify(a)}/`,
        body: `<section class="page-text wide"><p class="crumbs"><a href="/areas/">All areas</a></p><h1>Things to do in ${esc(a)}</h1>${(areaIntros[a] || []).map((t) => `<p>${esc(t)}</p>`).join("")}${sceneStrip(`area:${a}`)}${areaExtra(a, rows)}<h2>Everything in ${esc(areaLabel(a))}</h2><p class="result-count">${rows.length} places${compact ? "" : ", grouped by type"}.</p>\n${sections}</section>`,
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: `Things to do in ${a}`,
          itemListElement: rows.map((r, n) => ({ "@type": "ListItem", position: n + 1, url: `${origin}/${r.c.slug}/${r.i.slug}/`, name: r.i.name })),
        },
      })
    );
  }

  // guides
  const guideRows = guides.map((g) => ({ ...g, rows: allItems.filter((r) => g.test(r.c, r.i)) })).filter((g) => g.rows.length);
  const guideBlurbs = {
    "rainy-day": "Indoor picks for a wet day",
    "on-the-water": "Cruises, kayaks and waterfront stops",
    "free-things-to-do": "Places that cost nothing to get into",
    "indoor-mini-golf": "Courses under a roof",
    "sunset-and-views": "Where to watch the light change",
    "after-dark": "Evenings out, from mini golf to live music",
    "with-kids": "Outings that suit a family",
  };
  await write(
    "guides/index.html",
    simplePage("Guides", "Hand-sorted lists for the Grand Strand: rainy-day ideas, free things to do, indoor mini golf, sunsets, on the water, after dark and with the kids.", "/guides/",
      `<h1>Guides</h1><p>Not sure what you're in the mood for? Start with one of these.</p>
<p>Each guide pulls together places from across our categories that suit one kind of day, so you can compare them side by side instead of hunting through each list. Rainy-day and with-the-kids picks help when plans change quickly. The free list is for keeping costs down, and the sunset, on-the-water and after-dark lists are built around the time of day or the setting.</p>
<p>A guide is a starting point, not a ranking. Hours change with the season, so open a listing to see what we know and call ahead. For full day-by-day ideas, see <a href="/plan/">Plan your trip</a>.</p>
<ul class="hub-list">${guideRows.map((g) => `<li><a href="/guides/${g.slug}/"><strong>${esc(g.title)}</strong><span>${guideBlurbs[g.slug] ? `${esc(guideBlurbs[g.slug])} &middot; ` : ""}${g.rows.length} places</span></a></li>`).join("")}</ul>
<h2>Using a guide with the other tools</h2>
<p>Once a guide has given you a few names, <a href="/plan-my-day/">Plan my day</a> can arrange a morning, afternoon and evening near where you are staying, and the <a href="/map/">map</a> shows how far apart they are. Check <a href="/events/">what's coming up</a> in case a festival or holiday show falls in your week.</p>`)
  );
  // Extra advice for a guide (content/guides/<slug>.json).
  const guideNotes = (slug) => {
    try {
      return JSON.parse(readFileSync(new URL(`../content/guides/${slug}.json`, import.meta.url), "utf8")).sections
        .map((n) => `<h2>${esc(n.h)}</h2>${n.p.map((t) => `<p>${esc(t)}</p>`).join("")}`)
        .join("");
    } catch (e) {
      return "";
    }
  };
  for (const g of guideRows) {
    const counts = {};
    g.rows.forEach((r) => (counts[r.c.slug] = (counts[r.c.slug] || 0) + 1));
    const topCat = g.rows.find((r) => r.c.slug === Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0]).c;
    const pick = [];
    const seenCat = new Set();
    for (const r of g.rows) if (!seenCat.has(r.c.slug) && pick.length < 3) { seenCat.add(r.c.slug); pick.push(r); }
    for (const r of g.rows) if (pick.length < 3 && !pick.includes(r)) pick.push(r);
    const art = pick.map(({ c, i }) => `<img src="${i.photo ? esc(i.photo.src) : `/art/${c.slug}/${i.slug}.svg?v=${artStamp}`}" alt="" width="400" height="240" loading="lazy">`).join("");
    const guideHero = `<section class="cat-head plan-head">
  <div class="cat-head-text">
    <p class="crumbs"><a href="/guides/">All guides</a></p>
    <h1>${esc(g.title)}</h1>
    <p>${esc(g.intro)}</p>
  </div>
  <div class="plan-art" aria-hidden="true">${art}</div>
</section>`;
    await write(
      `guides/${g.slug}/index.html`,
      layout({
        hero: guideHero,
        heroClass: "hero-cat",
        theme: topCat.theme,
        active: "guides",
        title: fit(`${g.title} in Myrtle Beach, SC${brandSuffix}`, `${g.title} in Myrtle Beach, SC`),
        description: g.intro.slice(0, 155),
        canonical: `/guides/${g.slug}/`,
        body: `<section class="page-text wide">${guideMore[g.slug] || g.more ? `<p>${esc(guideMore[g.slug] || g.more)}</p>` : ""}${sceneStrip(`guide:${g.slug}`)}${guideNotes(g.slug)}<h2>The places</h2><p class="result-count">${g.rows.length} places</p>\n${itemCards(g.rows)}</section>`,
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: g.title,
          itemListElement: g.rows.map((r, n) => ({ "@type": "ListItem", position: n + 1, url: `${origin}/${r.c.slug}/${r.i.slug}/`, name: r.i.name })),
        },
      })
    );
  }

  const mail = config.contactEmail ? esc(config.contactEmail) : "";
  await write(
    "about/index.html",
    simplePage("About", `About ${config.siteName}, a free guide to things to do on the Grand Strand.`, "/about/",
      `<h1>About ${esc(config.siteName)}</h1>
<p>${esc(config.siteName)} is a free guide to things to do along the Grand Strand, from North Myrtle Beach down through Murrells Inlet to Georgetown. It covers mini golf, breweries and wineries, nightlife, thrill rides, family and indoor fun, nature, live shows, history, golf courses, fishing piers and charters, and beaches.</p>
<h2>What you can do here</h2>
<ul>
<li><a href="/plan-my-day/">Plan my day</a> builds a morning, afternoon and evening around where you are staying and what is open that weekday.</li>
<li><a href="/day-cost/">What a day costs</a> adds up admission for your own group, using each child's age.</li>
<li><a href="/events/">What's coming up</a> lists holiday lights, festivals, races and opening days, with a link to each organizer.</li>
<li><a href="/compare/">Price comparisons</a> put mini golf, rainy-day, water tour and attraction prices side by side.</li>
<li><a href="/map/">The map</a> shows where places sit, and <a href="/conditions/">conditions</a> shows tides and the forecast.</li>
<li><a href="/areas/">Area pages</a> and <a href="/guides/">guides</a> sort the same places by where you are or what kind of day you want.</li>
</ul>
<h2>What we leave out</h2>
<p>We don't copy or store customer reviews, we don't sell a better position in a list, and we don't write as though we have tried something when we have only read about it. Where a business posts no price or hours, the page leaves them blank instead of guessing. Restaurants and shops aren't covered.</p>
<h2>Photos</h2>
<p>Photos come from free-to-use collections such as Wikimedia Commons and Flickr, or from the businesses themselves, and each one is credited. Where we have no photo, a listing shows an illustration. If you own one of these places and want your own pictures used, send them our way.</p>
<h2>Who runs this site</h2>
<p>${esc(config.siteName)} is an independent project run by Ryan. See <a href="/editorial-policy/">how we research and update this guide</a>. It started as a way to keep Grand Strand things to do, from mini golf to museums and boat tours, in one easy place with directions, phone numbers and the practical details people look for before heading out. It isn't owned by or paid for by any of the businesses listed.</p>
<h2>How listings get here</h2>
<p>Hours, prices and phone numbers come from the business's own website or, for state parks, the park system. Descriptions are written in our own words, sometimes from other reputable sources such as tourism boards and local news, and are drafted with help from AI tools. <a href="/editorial-policy/">The full method is here</a>. Offerings change, so call ahead before you drive over.</p>
<h2>Corrections and updates</h2>
<p>Businesses change hours, prices and phone numbers often. The site rebuilds every night from our listing database, so a correction usually appears the next day. Each listing page shows where its details came from when we have that information. If you find a mistake, email us and we will fix it.</p>
<h2>No pay to play</h2>
<p>Listings are free. Ads, when shown, are served by Google and don't change what we list or how it's described.</p>
<h2>Get in touch</h2>
<p>${mail ? `Email <a href="mailto:${mail}">${mail}</a> to correct a listing, send a photo, or <a href="/add-your-business/">add a place</a>.` : "Use the Add or fix a listing page."}</p>`)
  );

  // ---------- planning pages ----------
  await write(
    "plan/index.html",
    simplePage("Plan your trip", "Planning pages for visiting the Grand Strand: when to go, how to get around and where to park.", "/plan/",
      `<h1>Plan your trip</h1>
<p>Practical notes for visiting Myrtle Beach and the Grand Strand, drawn from official city and visitor-bureau pages.</p>
<ul class="hub-list"><li><a href="/plan-my-day/"><strong>Plan my day</strong><span>A morning, afternoon and evening picked for your area and date</span></a></li><li><a href="/conditions/"><strong>Tides and forecast</strong><span>Live tide times, water temperature and the weather forecast</span></a></li><li><a href="/plan/when-to-visit/"><strong>When to visit</strong><span>Seasons, crowds and what's open</span></a></li><li><a href="/plan/getting-around/"><strong>Getting around and parking</strong><span>Roads, buses and beach parking</span></a></li><li><a href="/events/"><strong>What's coming up</strong><span>Holiday lights, festivals, races and baseball</span></a></li><li><a href="/day-cost/"><strong>What a day costs</strong><span>Add up admission for your own group</span></a></li><li><a href="/compare/"><strong>Compare prices</strong><span>Mini golf, rainy days, water tours and attractions</span></a></li>${planPages.map((p) => `<li><a href="/plan/${p.slug}/"><strong>${esc(p.title)}</strong><span>${esc(p.summary || "")}</span></a></li>`).join("")}</ul>`)
  );
  for (const p of planPages) {
    const rows = (p.places || []).map((n) => allItems.find((r) => r.i.name === n)).filter(Boolean);
    const art = rows.slice(0, 3).map(({ c, i }) => `<img src="${i.photo ? esc(i.photo.src) : `/art/${c.slug}/${i.slug}.svg?v=${artStamp}`}" alt="" width="400" height="240" loading="lazy">`).join("");
    const hero = `<section class="cat-head plan-head">
  <div class="cat-head-text">
    <p class="crumbs"><a href="/plan/">Plan your trip</a></p>
    <h1>${esc(p.title)}</h1>
    <p>${esc(p.summary || "")}</p>
  </div>
  ${art ? `<div class="plan-art" aria-hidden="true">${art}</div>` : ""}
</section>`;
    const inner = `${(p.intro || []).map((t) => `<p>${txt(t, (p._used ||= new Set()))}</p>`).join("")}
${sectionsHtml(p.sections, p._used)}${placesHtml(p.places)}${relatedPlanHtml(p)}${p.updated ? `<p class="result-count">Last reviewed ${esc(p.updated)}.</p>` : ""}`;
    await write(
      `plan/${p.slug}/index.html`,
      layout({
        title: `${p.title} | ${config.siteName}`,
        description: p.description || p.summary || p.title,
        canonical: `/plan/${p.slug}/`,
        active: "plan",
        hero,
        heroClass: "hero-cat",
        theme: (rows[0] && rows[0].c.theme) || null,
        body: `<section class="page-text">
${inner}
</section>${sceneStrip(`plan:${p.slug}`)}`,
      })
    );
  }
  await write(
    "plan/when-to-visit/index.html",
    simplePage("When to visit the Grand Strand", "The best time to visit Myrtle Beach and the Grand Strand: how summer, shoulder season and winter differ for crowds, weather and what's open.", "/plan/when-to-visit/",
      `<p class="crumbs"><a href="/plan/">Plan your trip</a></p><h1>When to visit the Grand Strand</h1>
<p>There isn't one best month. It depends on whether you want beach weather, shorter lines, lower prices or a quieter pace. Here is how the year breaks down.</p>
<h2>Summer: June to August</h2>
<p>Summer is peak season. July is generally the busiest month and August is the lightest of the summer months, with crowds thinning toward the end. Daytime highs reach about 90°F in July, the ocean is warm, and the seasonal attractions, water parks and concert series are all running. Expect the largest crowds on the beach, in traffic and at the biggest attractions, so book popular shows and tours ahead.</p>
<h2>Spring and fall: March to May and September to October</h2>
<p>Many locals consider these the best months. Crowds are lighter, restaurants are easier, and golfers come in spring when the weather is cooler. Fall brings festivals, sunny days and an ocean that stays swimmable into October, with crowds dropping sharply after Labor Day. Some summer-only attractions begin closing in September, so check hours before you go. Late May can be busy when motorcycle rally crowds arrive.</p>
<h2>Winter: November to February</h2>
<p>Winter is the quiet season. Hotel and resort rates are at their lowest, and holiday shows and events run from early November into early January. The weather is cool and can be unpredictable, and some attractions and seasonal businesses close or cut their hours. Indoor options such as <a href="/guides/rainy-day/">rainy-day picks</a>, <a href="/live-shows/">shows and theaters</a>, <a href="/historic-cultural/">museums</a> and indoor mini golf are the safest bets.</p>
<h2>Hurricane season</h2>
<p>The Atlantic hurricane season runs from June 1 through the end of November. The risk is higher from late summer into early fall and falls sharply by late October. If you're traveling in that window, watch the forecast, and consider flexible bookings.</p>
<h2>Always check hours</h2>
<p>Off-season hours vary a lot, and many places do not post them. Each listing on this site shows hours when the business publishes them. When it doesn't, call ahead.</p>
<p class="foot-small">Sources: seasonal summaries from <a href="https://www.lonelyplanet.com/articles/best-time-to-visit-myrtle-beach" rel="noopener">Lonely Planet</a> and <a href="https://www.myrtlebeach.com/?p=17280" rel="noopener">MyrtleBeach.com</a>. Conditions and prices change from year to year.</p>`)
  );
  await write(
    "plan/getting-around/index.html",
    simplePage("Getting around and parking", "How to get around Myrtle Beach and the Grand Strand: main roads, public buses, and how paid beach parking works in Myrtle Beach and North Myrtle Beach.", "/plan/getting-around/",
      `<p class="crumbs"><a href="/plan/">Plan your trip</a></p><h1>Getting around and parking</h1>
<p>The Grand Strand is about 60 miles of coast, and most visitors drive. The notes below cover the main roads, the public bus and how paid beach parking works. Rules and prices change, so check the town's page before you go.</p>
<h2>Main roads</h2>
<p>Ocean Boulevard and Kings Highway run north and south along the coast through Myrtle Beach, and the Highway 17 Bypass is the westernmost of the main routes. Veterans Highway (S.C. 22) links U.S. 501 near Conway to U.S. 17 north of Myrtle Beach, and Carolina Bays Parkway (S.C. 31) is a six-lane route on the west side of town. Harrelson Boulevard connects Myrtle Beach International Airport to the Highway 17 Bypass.</p>
<h2>Public bus</h2>
<p>Coast RTA runs buses seven days a week on routes serving Georgetown, Myrtle Beach, Surfside Beach and Conway. Its phone number is (843) 488-0865.</p>
<h2>Parking in Myrtle Beach</h2>
<p>Paid parking applies at city meters and pay stations, beach accesses and street ends. Under the city's current rules, paid parking runs from 9 a.m. to midnight every day from March 1 through September 30. From October 1 through February 28, metered spaces between Sixth Avenue South and 21st Avenue North are free, while paid parking stays in effect year-round north of 21st Avenue North and south of Sixth Avenue South.</p>
<p>Beach accesses and street ends cost $3 per hour or $15 for the day, and other areas cost less. A seven-day visitor pass is $50. You can pay with coins, at pay stations, by text, or with the ParkMobile app. See the <a href="https://cityofmyrtlebeach.com/services/parking_meters/" rel="noopener">City of Myrtle Beach parking page</a> for current rates and zones.</p>
<h2>Parking in North Myrtle Beach</h2>
<p>North Myrtle Beach has more than 50 public beach-access parking locations. From March through October parking costs $4 per hour, paid through the Passport Parking app or at pay stations, and from November through February it is free. Parking is free every day before 9 a.m. and after 5 p.m., but overnight parking isn't allowed. The city's <a href="https://www.explorenorthmyrtlebeach.com/plan/transportation/beach-parking/" rel="noopener">beach parking page</a> has a map of access points.</p>
<h2>Other areas</h2>
<p>Surfside Beach, Garden City, Murrells Inlet and Georgetown each set their own parking rules, and some attractions have their own lots. Check each town's website or the listing before you go.</p>
<p class="foot-small">Sources: City of Myrtle Beach, City of North Myrtle Beach and Visit Myrtle Beach. Details as of November 2026.</p>`)
  );
  await write(
    "editorial-policy/index.html",
    simplePage("How we research and update this guide", `How ${config.siteName} chooses listings, where details come from, how pages are written and how corrections are handled.`, "/editorial-policy/",
      `<h1>How we research and update this guide</h1>
<p>${esc(config.siteName)} is a free directory of things to do on the Grand Strand. This page explains what we include, where facts come from and how we handle mistakes, so you can decide how much to rely on what you read.</p>
<h2>What we include</h2>
<p>We list things to do: attractions, tours, parks, shows, museums, mini golf, golf courses, piers, breweries and nightlife. We do not run restaurant, hotel or shopping directories. A place is added only when we can find a business or official source that confirms it exists and is operating. If we cannot confirm a place, we leave it off, and if a business closes we unpublish it rather than leave a dead page.</p>
<h2>Where details come from</h2>
<ul>
<li><strong>Addresses, phone numbers, hours and prices</strong> come from the business's own website or, for state parks, the park system. If a business does not publish hours or prices, we leave them blank and say to call ahead.</li>
<li><strong>Descriptions</strong> are written in our own words from the business's site where one is readable, and otherwise from several reputable sources such as tourism boards, local news and municipal pages. We do not copy text from other sites.</li>
<li><strong>Reviews and ratings</strong> are never copied. Our Google and Yelp buttons are links only, because ratings change and belong to those services.</li>
<li><strong>Planning pages</strong> such as itineraries, seasonal notes and safety pages draw on official city, county, state-park and weather-service sources and general visitor-bureau information. Where sources disagree, we hedge or leave the detail out.</li>
</ul>
<h2>How the pages are written</h2>
<p>Research and drafting of descriptions and guides are assisted by AI tools, and the site is published by Ryan. We do not claim to have personally visited every place listed, and we do not write reviews. Our pictures for listings without a photo are illustrations, not photographs of the business.</p>
<h2>How we keep it current</h2>
<p>The site rebuilds every night from our listing database. We recheck listings in batches, starting with places whose websites stop working, places that have been reported as closed or sold, and seasonal businesses. A status note is kept internally for each batch. Hours and prices change often, so treat what you read here as a starting point and confirm with the business.</p>
<h2>Independence</h2>
<p>Listing is free and nobody pays to be included or to be described more favorably. Ads, when shown, are served by Google and do not change what we list.</p>
<h2>Open data we use</h2>
<p>Distances between places and map coordinates come from address data &copy; <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap contributors</a>, available under the Open Database License. Tide times, water temperature and weather on the <a href="/conditions/">tides and forecast page</a> come live from <a href="https://tidesandcurrents.noaa.gov/" rel="noopener">NOAA</a> and the <a href="https://www.weather.gov/" rel="noopener">National Weather Service</a>. We do not copy reviews, ratings or photos from review sites, and we do not scrape other directories.</p>
<h2>Corrections</h2>
<p>If you find a mistake or a place has closed, <a href="/contact/">tell us</a> and we will check and fix it. Owners can also use <a href="/add-your-business/">Add or fix a listing</a>.</p>`)
  );
  const tpl = encodeURIComponent("Business name:\nWebsite:\nAddress:\nPhone:\nType (mini golf, brewery, tour, show...):\nOne-sentence description:\nAre you the owner or a fan?\n(Photos welcome: attach one you took or have the right to share.)");
  await write(
    "contact/index.html",
    simplePage("Contact", `Contact ${config.siteName} to correct a listing, add a place or send a photo.`, "/contact/",
      `<h1>Contact</h1>
<p>${esc(config.siteName)} is an independent guide run by Ryan, a one-person project. The fastest way to reach us is email${mail ? `: <a href="mailto:${mail}">${mail}</a>` : ""}.</p>
<h2>What to write about</h2>
<ul><li><strong>A correction.</strong> A wrong phone number, address, hours or price. Tell us what's different and, if you can, link the page that shows it.</li><li><strong>Your business.</strong> If you run a Grand Strand attraction we're missing, send the name, address, phone and website. Listings are free. See <a href="/add-your-business/">Add or fix a listing</a>.</li><li><strong>A photo.</strong> Send one you took or have the right to share, and it replaces the placeholder tile on that listing.</li><li><strong>Anything else</strong> about the site, such as a broken page or an idea for a guide.</li></ul>
<h2>What to expect</h2>
<p>We read every message and fix confirmed errors as soon as we can. The site rebuilds every night from our listing database, so a correction usually shows up the next day. We don't sell placement or rankings, and we can't answer questions about a business's own bookings, tickets or refunds, so please contact the business directly for those.</p>
<p>Read more about how the site works on the <a href="/about/">About page</a>, or see how we handle your information in the <a href="/privacy/">privacy policy</a>.</p>`)
  );
  await write(
    "add-your-business/index.html",
    simplePage("Add or fix a listing", `Suggest a Grand Strand business for ${config.siteName}, correct a phone number or address, or send a photo.`, "/add-your-business/",
      `<h1>Add or fix a listing</h1>
<p>Know a place we're missing, or spot something out of date? Tell us. Listings are free. We add a place once we can confirm from the business itself or another reputable source that it exists and is operating.</p>
<h2>What happens next</h2>
<p>For a new place, we look for the business's own website or another reliable source, check the address, and write a short description in our own words. For a correction, we compare it with what the business publishes and update the listing, which usually shows on the site by the next day. We may write back with a question if something doesn't match. We list things to do only, so restaurants, hotels and shops are outside what we cover.</p>
${mail ? `<p><a class="btn btn-go" href="mailto:${mail}?subject=${encodeURIComponent("Add a listing to " + config.siteName)}&body=${tpl}">Email a new listing</a> <a class="btn" href="mailto:${mail}?subject=${encodeURIComponent("Correction for " + config.siteName)}">Report a correction</a></p>` : ""}
<h2>What helps</h2>
<ul><li>The business name, address, phone and website</li><li>What makes it different, in a sentence or two</li><li>A photo you took or have the right to share, which replaces our placeholder artwork</li><li>Whether it's open year-round or seasonal</li></ul>`)
  );
  await write(
    "privacy/index.html",
    simplePage("Privacy policy", `How ${config.siteName} handles your information.`, "/privacy/",
      `<h1>Privacy policy</h1>
<p>Last updated ${hasAffiliate ? "January 1, 2027" : "November 30, 2026"}.</p>
<p>${esc(config.siteName)} is a free directory. It has no accounts, no sign-ups and no forms that collect personal information.</p>
<h2>Advertising</h2>
<p>We may show ads served by Google AdSense. Google and its partners may use cookies to show ads based on your visits to this and other sites. You can manage ad personalization at <a href="https://adssettings.google.com" rel="noopener">Google Ad Settings</a> or learn more at <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">how Google uses information from sites that use its services</a>.</p>
<p>Google, as a third-party vendor, uses cookies to serve ads on this site. Google's use of advertising cookies lets it and its partners serve ads to you based on your visit to this site and other sites on the internet. You can opt out of personalized advertising at <a href="https://adssettings.google.com" rel="noopener">Google Ad Settings</a>, or opt out of some third-party vendors' use of cookies for personalized advertising at <a href="https://www.aboutads.info" rel="noopener">aboutads.info</a>. Visitors in the European Economic Area, the United Kingdom and Switzerland are asked for consent before personalized ads are shown. To change that choice later, clear this site's cookies and site data in your browser and you will be asked again, or email us. We don't control which ads appear and we don't receive your personal information from Google.</p>
<h2>Analytics</h2>
<p>We use Cloudflare Web Analytics to count visits and see which pages are popular. It does not use cookies, does not track you across sites and does not build advertising profiles. Learn more at <a href="https://www.cloudflare.com/web-analytics/" rel="noopener">Cloudflare Web Analytics</a>.</p>
<h2>Fonts and third-party links</h2>
<p>Pages load fonts from Google Fonts, which means your browser contacts Google when a page loads. Links to business websites, maps, phone numbers and the Facebook, Instagram, TikTok and YouTube pages some listings link to leave this site and follow those businesses' and services' own privacy practices. We do not embed social media widgets or tracking pixels.</p>
<h2>Maps</h2>
<p>Maps on listing pages and the <a href="/map/">map page</a> use the Leaflet library (loaded from cdnjs) and map tiles from OpenStreetMap. Loading a map sends your IP address and browser details to those services, as any image or script request does. Map pages are the only place this happens, and no map is loaded elsewhere. Tide, water and weather data on the <a href="/conditions/">conditions page</a> is requested from NOAA and the National Weather Service in the same way.</p>
${config.placesApiKey ? `<h2>Google ratings</h2>
<p>Some listing pages show a star rating loaded live from Google when you open the page. That request goes from your browser to Google, which receives your IP address and browser details under its own privacy policy. We do not store or copy Google ratings or reviews.</p>
` : ""}${hasAffiliate ? `<h2>Partner links</h2>
<p>Some pages have a partner link or button (such as “Check tickets”) that goes to a ticket or tour seller. If you book through it we may earn a commission, at no extra cost to you. The seller may use cookies to record that you came from this site, under its own privacy policy.</p>
` : ""}<h2>Saved places</h2>
<p>The heart buttons store your saved places in your own browser (local storage on your device). That list is never sent to us.</p>
<h2>Photos</h2>
<p>Some photos load from Wikimedia Commons or Flickr under open licences, so your browser asks that service for the image and it receives your IP address and browser details. Each photo is credited on its page.</p>
<h2>Email</h2>
<p>${mail ? `If you email <a href="mailto:${mail}">${mail}</a>, we use your message and address only to reply and to update listings.` : "If you email us, we use your message and address only to reply and to update listings."}</p>
<h2>Children</h2>
<p>This site is a guide for families and isn't directed at collecting information from children.</p>`)
  );
  {
    const planJsV = await assetVersion("assets/plan.js");
    const indoorOf = (c, i) => {
      const tag = String(asList(i.raw["Indoor / Outdoor"]).join(" "));
      if (tag) return /indoor/i.test(tag) ? "in" : "out";
      if (/\b(tour|tours|cruise|cruises|pier|garden|gardens|park|zoo)\b/i.test(i.name)) return "out";
      if (["family-indoor", "live-shows", "historic-cultural", "nightlife", "breweries-wineries"].includes(c.slug)) return "in";
      return /wonderworks|trampoline|indoor/i.test(i.name) ? "in" : "out";
    };
    const areas = {};
    for (const a of areaNames) {
      const at = allItems.filter(({ i }) => i.area === a && geo[i.name]).map(({ i }) => geo[i.name]);
      if (at.length) areas[a] = [at.reduce((s, p) => s + p.lat, 0) / at.length, at.reduce((s, p) => s + p.lon, 0) / at.length];
    }
    const items = allItems.map(({ c, i }) => ({ n: i.name, u: `/${c.slug}/${i.slug}/`, c: c.slug, t: c.title, a: i.area, ll: geo[i.name] ? [geo[i.name].lat, geo[i.name].lon] : null, w: i.week, p: c.slug === "beaches" ? "Free" : i.priceLevel, price: i.price, note: i.hoursNote, io: indoorOf(c, i) }));
    await write("plan-data.json", JSON.stringify({ areas, items }));
    const pick = (name, label, opts, chosen) => `<label>${label}<select name="${name}">${opts.map(([v, t]) => `<option value="${esc(v)}"${v === chosen ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    await write(
      "plan-my-day/index.html",
      layout({
        title: `Plan my day in Myrtle Beach | ${config.siteName}`,
        description: "Pick where you are staying, the date and your budget, and get a morning, afternoon and evening on the Grand Strand from places that are open.",
        canonical: "/plan-my-day/",
        active: "plan-my-day",
        body: `<section class="page-text">
<h1>Plan my day</h1>
<p>Tell us where you are staying and when. We pick a morning, an afternoon and an evening from the ${allItems.length} places in this guide, keeping the stops close together and skipping places whose posted hours say they are closed. Swap any stop you don't like.</p>
<form id="plan-form" class="plan-form">
${pick("area", "Staying near", Object.keys(areas).map((a) => [a, a]), "Central Myrtle")}
<label>Date<input type="date" name="date" required></label>
${pick("who", "Who's going", [["family", "Family with kids"], ["adults", "Adults only"]], "family")}
${pick("budget", "Budget per person", [["any", "Any budget"], ["mid", "Up to about $40"], ["low", "Up to about $15"], ["free", "Free only"]], "any")}
<label class="plan-check"><input type="checkbox" name="rain"> Rainy day (indoor places only)</label>
<button type="submit" class="btn btn-go">Make my plan</button>
</form>
<div id="plan-out" aria-live="polite"></div>
<noscript><p>The planner needs JavaScript. You can browse by <a href="/areas/">area</a> instead.</p></noscript>
<h2>How the picks work</h2>
<p>The first stop is chosen from places near the middle of the area you picked. Each later stop is chosen from places near the one before it, so you spend less of the day on Highway 17. Distances are straight lines between street addresses, so the drive is usually longer, especially over the Waterway or in summer traffic.</p>
<p>Hours come from what each business posts, and are checked against the weekday you chose. Holidays, weather and the off-season change them, so look at the business's own site or call before a long drive. A budget setting only shows places that publish a price, which leaves some good ones out. Picking "Any budget" includes them all.</p>
<p>Nobody pays to be picked. The planner chooses at random among nearby places that fit.</p>
</section>
<script defer src="/assets/plan.js?v=${planJsV}"></script>`,
      })
    );
  }
  {
    const pts = allItems
      .filter(({ c, i }) => c.slug !== "beaches" && geo[i.name])
      .map(({ c, i }) => ({ n: i.name, u: `/${c.slug}/${i.slug}/`, c: c.slug, col: c.theme.a, t: `${c.title}${i.area ? " · " + i.area : ""}`, lat: geo[i.name].lat, lon: geo[i.name].lon }));
    await write("map-data.json", JSON.stringify(pts));
    await write(
      "map/index.html",
      simplePage("Map of things to do on the Grand Strand", `Map of ${pts.length} things to do along the Grand Strand, filterable by category, with links to each listing.`, "/map/",
        `<h1>Map of things to do</h1>
<p>${pts.length} places between Little River and Georgetown. Pins are placed from each street address, so treat them as approximate and use the Get directions button on a listing for navigation. Tap a pin for the name and a link.</p>
<p>The Grand Strand is long and narrow, so two places that look like they belong to the same trip can be a long drive apart, especially in summer traffic. A good way to plan is to find where you are staying, pick one or two things close to it for easy days, and save the farther ones, such as Little River at the north end or Georgetown at the south, for a day of their own. Use the menu below to show one kind of activity at a time.</p>
<p><label>Show: <select id="map-cat"><option value="">All categories</option>${categories.filter((c) => c.slug !== "beaches").map((c) => `<option value="${c.slug}">${esc(c.title)}</option>`).join("")}</select></label> <span id="map-count" class="result-count"></span></p>
<div id="all-map" class="osm-map osm-map-big" role="img" aria-label="Map of all listed places"></div>
<p class="foot-small">Map data &copy; <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap contributors</a>. Not every place has a pin yet.</p>
<noscript><p>The map needs JavaScript. Browse by <a href="/areas/">area</a> instead.</p></noscript>
${LEAFLET_TAGS}`)
    );
  }
  await write(
    "conditions/index.html",
    simplePage("Beach conditions: tides and forecast", "Live tide times and the National Weather Service forecast for Myrtle Beach, SC, with links to rip current and surf zone forecasts.", "/conditions/",
      `<h1>Beach conditions: tides and forecast</h1>
<p>Live tide times and the weather forecast for Myrtle Beach, pulled from NOAA and the National Weather Service when you open this page. Tides matter on the Grand Strand: low tide leaves a wide, firm beach for walking and shelling, high tide pushes people up the sand, and the marsh and inlet trips around Murrells Inlet and Little River depend on the water level.</p>
<section class="conditions" id="conditions" data-lat="33.689" data-lon="-78.887" data-station="8661070">
  <div class="cond-grid">
    <div class="cond-card"><h2>Tides today and tomorrow</h2><div id="cond-tides" class="cond-body">Loading tide times&hellip;</div><p class="cond-src">Predictions for NOAA station 8661070, Springmaid Pier. Times are local.</p></div>
    <div class="cond-card"><h2>Water temperature</h2><div id="cond-water" class="cond-body">Loading&hellip;</div><p class="cond-src">Latest reading at Springmaid Pier, if the station is reporting.</p></div>
    <div class="cond-card cond-wide"><h2>Forecast</h2><div id="cond-forecast" class="cond-body">Loading forecast&hellip;</div><p class="cond-src">National Weather Service, Wilmington NC forecast office.</p></div>
  </div>
  <noscript><p>This page needs JavaScript to load live data. You can see the same information at <a href="https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=8661070" rel="noopener">NOAA tide predictions</a> and <a href="https://forecast.weather.gov/MapClick.php?lat=33.689&amp;lon=-78.887" rel="noopener">the National Weather Service forecast</a>.</p></noscript>
</section>
<h2>Before you get in the water</h2>
<ul>
<li>Check the <a href="https://www.weather.gov/ilm/" rel="noopener">National Weather Service Wilmington office</a> for the surf zone forecast and rip current risk. Rip currents are the main danger for swimmers on this coast, even on sunny days.</li>
<li>Look for the lifeguard flags where you swim, and ask a lifeguard about the day's conditions. Lifeguard coverage is seasonal and differs by beach.</li>
<li>Leave the water at the first sound of thunder. Lightning risk is highest on summer afternoons.</li>
<li>Our <a href="/plan/beach-rules-and-safety/">beach rules and safety</a> page covers flags, rip currents and local rules, and <a href="/plan/hurricane-season-basics/">hurricane season basics</a> covers storm planning.</li>
</ul>
<p class="foot-small">Data: <a href="https://tidesandcurrents.noaa.gov/" rel="noopener">NOAA Tides &amp; Currents</a> and <a href="https://www.weather.gov/" rel="noopener">National Weather Service</a>, both public-domain U.S. government sources. Predictions and forecasts can change and are not a substitute for posted warnings or lifeguard instructions.</p>
<script src="/assets/conditions.js" defer></script>`)
  );
  await write(
    "terms/index.html",
    simplePage("Terms of use and disclaimer", `Terms of use and disclaimer for ${config.siteName}: accuracy of listings, links to other sites and trademarks.`, "/terms/",
      `<h1>Terms of use and disclaimer</h1>
<p>Last updated November 16, 2026.</p>
<p>${esc(config.siteName)} is an independent, free guide to things to do on the Grand Strand. By using the site you agree to the points below.</p>
<h2>Information may change</h2>
<p>Hours, prices, phone numbers, tour schedules and even whether a business is open can change without notice, and many places in this area keep seasonal schedules. We take details from each business's own website or an official source and note when we last checked, but we cannot guarantee that anything is current or complete. Please confirm with the business before you travel or buy tickets. <a href="/editorial-policy/">How we research and update this guide</a>.</p>
<h2>No endorsement</h2>
<p>A listing is not an endorsement, recommendation or guarantee of quality, safety or availability. We are not owned by, paid by or affiliated with the businesses listed, and we do not sell placement.${hasAffiliate ? " Some listings have a partner link to a ticket or tour seller, which may pay us a commission if you book; it does not affect which places are listed." : ""} Activities such as boating, swimming, zip-lining and driving carry risks. Follow each operator's safety rules, posted beach flags and local guidance.</p>
<h2>Links to other sites</h2>
<p>Listings link to business websites, maps and social media pages that we do not control. We are not responsible for their content, availability or privacy practices. Social media links point to profiles the business publishes for itself or to an official page for it.</p>
<h2>Names, logos and trademarks</h2>
<p>Business names are used only to identify the places we describe. They belong to their owners. Descriptions, guides and artwork on this site are original unless noted. Please do not copy them without permission. The illustrations are drawn for this site and are not photographs of the businesses.</p>
<h2>Corrections and removal</h2>
<p>If you own or manage a listed business and something is wrong, or you would like it changed or removed, <a href="/contact/">contact us</a> and we will review it promptly. See also the <a href="/privacy/">privacy policy</a>.</p>`)
  );
}

async function buildHome() {
  const coverArt = (c) => {
    const item = c.items.find((i) => i.name === c.cover) || c.items[0];
    if (!item) return "";
    return item.photo
      ? `<img src="${esc(item.photo.src)}" alt="" loading="lazy">`
      : `<img src="/art/${c.slug}/${item.slug}.svg?v=${artStamp}" alt="" width="400" height="240" loading="lazy">`;
  };
  const cards = categories
    .map(
      (c) => `<li class="cat-card" style="--band-a:${c.theme.a};--band-b:${c.theme.b}">
  <a href="/${c.slug}/">
    <span class="cat-card-media" aria-hidden="true">${coverArt(c)}</span>
    <span class="cat-card-body">
      <span class="cat-card-title">${esc(c.title)}</span>
      <span class="cat-card-blurb">${esc(c.blurb || "")}</span>
      <span class="cat-card-count">${plural(c.items.length, c.noun)} <span aria-hidden="true">→</span></span>
    </span>
  </a>
</li>`
    )
    .join("");
  const total = categories.reduce((n, c) => n + c.items.length, 0);
  const areaTotals = Object.fromEntries(
    areaNames.map((a) => [a, categories.reduce((n, c) => n + c.items.filter((i) => i.area === a).length, 0)])
  );
  const soon = config.comingSoon?.length
    ? `<section class="soon"><h2>Coming soon</h2><p>${config.comingSoon.map(esc).join(", ").replace(/, ([^,]*)$/, " and $1")}. Each one gets checked against the business or an official visitor guide before it goes up.</p></section>`
    : "";
  const hero = `
<section class="hero">
  <div class="hero-text">
    <h1>Sixty miles of beach. <em>Here's what to do</em> between swims.</h1>
    <p>A local guide to the Grand Strand, from Little River down to Georgetown.</p>
    <a class="btn btn-go" href="/plan-my-day/">Plan my day</a> <a class="btn" href="#categories">Browse ${total} places</a>
  </div>
  <div class="hero-map"><p class="map-hint">Tap a city to see what's there.</p>
  ${coastline({ counts: areaTotals, linkBase: "/areas/", id: "coast-home" }).replace(/href="\/areas\/\?area=([a-z0-9-]+)"/g, 'href="/areas/$1/"')}</div>
</section>`;
  const guideLinks = guides
    .map((g) => ({ g, n: allItems.filter((r) => g.test(r.c, r.i)).length }))
    .filter((x) => x.n)
    .map(({ g, n }) => `<li><a href="/guides/${g.slug}/"><strong>${esc(g.title)}</strong><span>${n} places</span></a></li>`)
    .join("");
  const areaHub = areaNames
    .map((a) => ({ a, n: allItems.filter((r) => r.i.area === a).length }))
    .filter((x) => x.n)
    .map(({ a, n }) => `<li><a href="/areas/${slugify(a)}/"><strong>${esc(a)}</strong><span>${n} places</span></a></li>`)
    .join("");
  const soonest = upcomingEvents().slice(0, 4);
  const comingUp = soonest.length
    ? `<section class="home-plan">
  <h2>Coming up</h2>
  <ul class="hub-list">${soonest.map((e) => `<li><a href="/events/"><strong>${esc(e.name)}</strong><span>${esc(e.when)} ${esc(e.where)}</span></a></li>`).join("")}</ul>
  <p class="foot-small"><a href="/events/">All the dates we are tracking</a> · <a href="/day-cost/">What a day costs for your group</a></p>
</section>`
    : "";
  // The six listings whose hours and prices were confirmed most recently, one per category.
  const seenCat = new Set();
  const fresh = allItems
    .filter((r) => r.i.detailsChecked && (r.i.price || r.i.week))
    .sort((a, b) => String(b.i.detailsChecked).localeCompare(String(a.i.detailsChecked)) || a.i.name.localeCompare(b.i.name))
    .filter((r) => !seenCat.has(r.c.slug) && seenCat.add(r.c.slug))
    .slice(0, 6);
  const recentlyChecked = fresh.length
    ? `<section class="home-plan">
  <h2>Recently checked</h2>
  <p>Listings whose hours or prices we last confirmed with the business's own site.</p>
  <ul class="hub-list">${fresh.map(({ c, i }) => `<li><a href="/${c.slug}/${i.slug}/"><strong>${esc(i.name)}</strong><span>${esc(areaLabel(i.area))} · checked ${esc(fmtDate(i.detailsChecked))}</span></a></li>`).join("")}</ul>
</section>`
    : "";
  const body = `
<section class="home-search">
  <form action="/search/" method="get" role="search">
    <label class="search"><span class="visually-hidden">Search all listings</span><input type="search" name="q" placeholder="Search ${allItems.length} places: pirates, dolphins, brewery, rooftop" autocomplete="off"></label>
    <button class="btn btn-go" type="submit">Search</button>
  </form>
</section>
<section class="cat-grid-wrap" id="categories" aria-labelledby="cat-grid-title">
  <h2 id="cat-grid-title">Pick your kind of fun</h2>
  <ul class="cat-grid">${cards}</ul>
</section>
${sceneStrip("home")}
${comingUp}
<section class="home-plan home-intro">
  <h2>A local guide to the Grand Strand</h2>
  <p>The Grand Strand is about sixty miles of beach in South Carolina, from Little River in the north to Georgetown in the south, with Myrtle Beach in the middle. This guide gathers ${total} things to do in ${categories.length} categories, from mini golf, golf and boat tours to museums, state parks, live shows and craft breweries. Each page gives directions, hours and prices when the business publishes them, and a short description written for this site.</p>
  <p>It is an independent project, not owned by or paid for by any of the businesses listed. <a href="/editorial-policy/">Read how we research and update it</a>, or send a correction from the <a href="/contact/">contact page</a>.</p>
</section>
<section class="home-plan">
  <h2>Plan your trip</h2>
  <p>Itineraries and planning notes for families, couples, groups and rainy days, with the places mentioned linked to their listings.</p>
  <ul class="hub-list">${planPages.filter((p) => ["three-days-with-kids", "long-weekend-for-two", "rainy-weekend", "friends-weekend", "golf-weekend", "month-by-month"].includes(p.slug)).map((p) => `<li><a href="/plan/${p.slug}/"><strong>${esc(p.title)}</strong><span>${esc(p.summary || "")}</span></a></li>`).join("")}</ul>
  <p class="foot-small"><a href="/plan/">All ${planPages.length + 2} planning pages</a> · <a href="/compare/">Compare prices</a></p>
</section>
${recentlyChecked}
<section class="home-hubs">
  <div><h2>Guides</h2><ul class="hub-list">${guideLinks}</ul></div>
  <div><h2>Browse by area</h2><ul class="hub-list">${areaHub}</ul></div>
</section>
${soon}`;
  await write(
    "index.html",
    layout({
      title: `Things to do in Myrtle Beach, SC${brandSuffix}`,
      description: config.description,
      canonical: "/",
      hero,
      body,
      jsonLd: [
        { "@context": "https://schema.org", "@type": "WebSite", name: config.siteName, url: origin },
        { "@context": "https://schema.org", "@type": "Organization", name: config.siteName, url: origin, logo: `${origin}/og.png`, ...(config.contactEmail ? { email: config.contactEmail } : {}) },
      ],
    })
  );
}

async function buildCategory(cat) {
  const counts = Object.fromEntries(areaNames.map((a) => [a, cat.items.filter((i) => i.area === a).length]));
  const filterGroups = cat.filters
    .map((flt) => {
      const values = [...new Set(cat.items.flatMap((i) => asList(i.raw[flt.field])))].sort();
      if (!values.length) return "";
      return `<fieldset class="chips" data-filter="${esc(flt.field)}">
  <legend>${esc(flt.label)}</legend>
  ${values.map((v) => `<button type="button" class="chip" data-value="${esc(v)}" aria-pressed="false">${esc(v)}</button>`).join("")}
</fieldset>`;
    })
    .join("");

  const list = cat.items
    .map((item) => {
      const filterData = cat.filters
        .map((flt) => `data-f-${slugify(flt.field)}="${esc(asList(item.raw[flt.field]).join("|"))}"`)
        .join(" ");
      const searchText = [item.name, item.subtitle, item.area, item.description, ...cat.tags.flatMap((t) => asList(item.raw[t]))]
        .join(" ")
        .toLowerCase();
      return `<li class="listing" data-area="${esc(item.area)}"${item.week ? " data-has-hours" : ""} ${filterData} data-search="${esc(searchText)}">
  <a class="listing-media" href="/${cat.slug}/${item.slug}/" tabindex="-1" aria-hidden="true">${photoOrPlate(item, "card", cat)}</a>
  <div class="listing-body">
    <p class="listing-area">${esc(item.area)}</p>
    ${metaLine(item, "listing-meta")}
    <h2 class="listing-name"><a href="/${cat.slug}/${item.slug}/">${esc(item.name)}</a></h2>
    ${ticketTag(item)}
    ${item.subtitle ? `<p class="listing-sub">${esc(item.subtitle)}</p>` : ""}
    <p class="listing-desc">${esc(item.description)}</p>
    ${tagList(cat, item)}
  </div>
</li>`;
    })
    .join("\n");

  const hero = `
<section class="cat-head">
  <div class="cat-head-text">
    <h1>${esc(cat.title)} on the Grand Strand</h1>
    <p>${esc(cat.intro)}</p>
  </div>
  <div class="cat-head-map">
    <p class="map-hint" id="map-hint">Tap an area to narrow the list.</p>
    ${coastline({ counts, interactive: true, id: "coast-filter" })}
  </div>
</section>`;
  const body = `
<section class="finder" data-noun-one="${esc(cat.noun.one)}" data-noun-many="${esc(cat.noun.many)}">
  <div class="finder-controls">
    <label class="search">
      <span class="visually-hidden">Search ${esc(cat.noun.many)}</span>
      <input type="search" id="q" placeholder="${esc(cat.searchHint || "Search a name or theme, like pirates")}" autocomplete="off">
    </label>
    ${filterGroups}
    ${cat.items.some((i) => i.week) ? `<div class="chips chips-open"><button type="button" class="chip chip-open" id="open-now" aria-pressed="false">Open now</button></div>` : ""}
  </div>
  <p class="result-count" id="count" aria-live="polite">${plural(cat.items.length, cat.noun)}</p>
  <ul class="listings" id="listings">
${list}
  </ul>
  <div class="empty" id="empty" hidden>
    <p>No ${esc(cat.noun.many)} match all of those choices.</p>
    <button type="button" class="btn" id="reset">Clear filters</button>
  </div>
</section>`;
  await write(
    `${cat.slug}/index.html`,
    layout({
      title: fit(`${cat.title} in Myrtle Beach, SC${brandSuffix}`, `${cat.title} in Myrtle Beach, SC`, cat.title),
      description: trimDesc(`${plural(cat.items.length, cat.noun)} along the Grand Strand: ${(cat.blurb || "").replace(/\.$/, "").replace(/^./, (ch) => ch.toLowerCase())}. Directions, phone numbers and details.`, 158),
      canonical: `/${cat.slug}/`,
      body: body + sceneStrip(`cat:${cat.slug}`) + categoryEssayHtml(cat.slug),
      hero,
      heroClass: "hero-cat",
      theme: cat.theme,
      active: cat.slug,
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: `${cat.title} on the Grand Strand`,
        itemListElement: cat.items.map((it, i) => ({
          "@type": "ListItem",
          position: i + 1,
          url: `${origin}/${cat.slug}/${it.slug}/`,
          name: it.name,
        })),
      },
    })
  );
}

async function buildDetail(cat, item) {
  if (!item.photo) await write(`art/${cat.slug}/${item.slug}.svg`, process.env.ART_STYLE === "tiles" ? tileSvg(item, cat) : artSvg(item, cat.slug));
  const hoursBlock =
    item.week || item.hoursNote
      ? `<section class="hours"><h2>Hours</h2>${
          item.week
            ? `<table class="hours-table"><tbody>${weekRows(item.week)
                .map((r) => `<tr data-day="${r.index}"><th scope="row"><abbr title="${r.long}">${r.day}</abbr></th><td>${esc(r.text)}</td></tr>`)
                .join("")}</tbody></table>`
            : ""
        }${item.hoursNote ? `<p class="hours-note">${esc(item.hoursNote)}</p>` : ""}</section>`
      : "";
  const facts = cat.details
    .map((d) => {
      const v = asList(item.raw[d.field]);
      const shown = v.length ? v.map(esc).join(", ") : d.empty ? esc(d.empty) : "";
      return shown ? `<div><dt>${esc(d.label)}</dt><dd>${shown}</dd></div>` : "";
    })
    .join("");
  const introFirst = ([].concat(areaIntros[item.area] || [""])[0]).split(/(?<=\.)\s/)[0] || "";
  const hashN = [...item.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const others = allItems.filter((r) => r.c.slug !== cat.slug && r.i.area === item.area);
  const around = others.length ? Array.from({ length: Math.min(4, others.length) }, (_, k) => others[(hashN + k * 7) % others.length]).filter((r, k, a) => a.findIndex((q) => q.i.id === r.i.id) === k) : [];
  const here = geo[item.name];
  const shape = DETAIL_SHAPE[cat.slug] || { facts: "Details", compare: "Similar places near here", order: ["story", "stats", "facts", "hours", "gtk"], look: "lined" };
  const rivals = cat.items
    .filter((i) => i.id !== item.id && i.name !== item.name)
    .map((i) => ({ i, d: here && geo[i.name] ? milesBetween(here, geo[i.name]) : i.area === item.area ? 50 : 999 }))
    .filter((x) => x.d < 999)
    .sort((a, b) => a.d - b.d)
    .slice(0, 4);
  const cell = (i) => `<td>${esc(i.price || priceWords[i.priceLevel] || "Not posted")}</td>`;
  const compareHtml = rivals.length >= 2
    ? `<section class="rivals"><h2>${esc(shape.compare)}</h2><div class="rivals-scroll"><table><thead><tr><th scope="col">Place</th><th scope="col">How far</th><th scope="col">Posted price</th></tr></thead><tbody>${rivals
        .map(({ i, d }) => `<tr><th scope="row"><a href="/${cat.slug}/${i.slug}/">${esc(i.name)}</a></th><td>${d < 50 ? (d < 0.1 ? "next door" : `${d.toFixed(1)} mi`) : esc(i.area)}</td>${cell(i)}</tr>`)
        .join("")}</tbody></table></div><p class="foot-small">Distances are straight lines from address data &copy; <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap contributors</a>.</p></section>`
    : "";
  const close = here
    ? allItems
        .filter((r) => r.i.id !== item.id && r.i.name !== item.name && geo[r.i.name])
        .map((r) => ({ r, d: milesBetween(here, geo[r.i.name]) }))
        .filter((x) => x.r.c.slug !== cat.slug && x.d > 0.02 && x.d <= 6)
        .sort((a, b) => a.d - b.d)
        .filter((x, k, arr) => arr.findIndex((y) => y.r.i.name === x.r.i.name) === k)
        .slice(0, 5)
    : [];
  const closeHtml = close.length >= 3
    ? `<section class="nearby"><h2>Walk or drive next</h2><ul>${close.map(({ r, d }) => `<li><a href="/${r.c.slug}/${r.i.slug}/">${esc(r.i.name)}</a><span>${d < 0.1 ? "steps away" : d.toFixed(1) + " mi"} &middot; ${esc(r.i.subtitle || r.c.title)}</span></li>`).join("")}</ul><p class="foot-small">Straight-line distances from address data &copy; <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap contributors</a>. Driving time is longer; check directions.</p></section>`
    : "";
  const aroundHtml = closeHtml || (around.length
    ? `<section class="nearby"><h2>Also in ${esc(areaLabel(item.area))}</h2><ul>${around.map((r) => `<li><a href="/${r.c.slug}/${r.i.slug}/">${esc(r.i.name)}</a><span>${esc(r.i.subtitle || r.c.title)}</span></li>`).join("")}</ul><p class="foot-small"><a href="/areas/${slugify(item.area)}/">All of ${esc(areaLabel(item.area))}</a></p></section>`
    : "");
  const social = cat.slug === "beaches" ? {} : socialData[item.name] || {};
  const socialHtml = Object.keys(social).length
    ? `<p class="follow"><span>Follow ${esc(item.name)}:</span> ${Object.entries(social)
        .filter(([net]) => SOCIAL_LABELS[net])
        .map(([net, url]) => `<a href="${esc(url)}" target="_blank" rel="noopener nofollow">${SOCIAL_LABELS[net]}</a>`)
        .join("")}</p>`
    : "";
  const conditionsHtml = cat.slug === "beaches" || /pier|cruise|dolphin|kayak|fishing|watersports|paddle/i.test(`${item.name} ${item.subtitle}`)
    ? `<p class="cond-link"><a href="/conditions/">Check today's tides and forecast</a> before you go.</p>`
    : "";
  const featuredIn = plansByPlace.get(item.name) || [];
  const featuredHtml = featuredIn.length
    ? `<section class="featured-in"><h2>Featured in our guides</h2><ul class="hub-list">${featuredIn.slice(0, 3).map((p) => `<li><a href="/plan/${p.slug}/"><strong>${esc(p.title)}</strong><span>${esc(p.summary || "")}</span></a></li>`).join("")}</ul></section>`
    : "";
  const extra = detailsFor(cat.slug, item.name);
  const factRows = `${item.address ? `<div><dt>Address</dt><dd>${esc(item.address)}</dd></div>` : ""}${item.phone ? `<div><dt>Phone</dt><dd><a href="${telHref(item.phone)}">${esc(item.phone)}</a></dd></div>` : ""}${item.price || item.priceLevel ? `<div><dt>Price</dt><dd>${esc(item.price || priceWords[item.priceLevel] || "")}${item.price && item.priceLevel ? ` <span class="price-level">${esc(item.priceLevel)}</span>` : ""}</dd></div>` : ""}${facts}`;
  const blocks = {
    stats: extra?.stats?.length ? `<dl class="stat-tiles">${extra.stats.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>` : "",
    story: (extra?.sections || []).map((x) => `<section class="story"><h2>${esc(x.h)}</h2>${(x.p || []).map((t) => `<p>${esc(t)}</p>`).join("")}${x.list ? `<ul>${x.list.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}</section>`).join("") +
      (extra?.source ? `<p class="foot-small">Written from <a href="${esc(extra.source)}" target="_blank" rel="noopener">${esc(new URL(extra.source).hostname.replace(/^www\./, ""))}</a>${extra.checked ? `, read ${esc(fmtDate(extra.checked))}` : ""}.</p>` : ""),
    facts: factRows ? `<section class="fact-block"><h2>${esc(shape.facts)}</h2><dl class="facts facts-${shape.look}">${factRows}</dl></section>` : "",
    hours: hoursBlock,
    gtk: item.goodToKnow.length ? `<section class="gtk"><h2>Good to know</h2><ul class="gtk-list">${item.goodToKnow.map((g) => `<li>${esc(g)}</li>`).join("")}</ul></section>` : "",
  };

  const hero = `
<section class="detail-band">
  <p class="crumbs"><a href="/${cat.slug}/"><span aria-hidden="true">←</span> ${esc(cat.title)}</a></p>
  <header class="detail-head">
    <h1>${esc(item.name)}</h1>
    <p class="detail-where">${esc(item.subtitle)}${item.subtitle && item.area ? " in " : ""}${esc(item.area)}</p>
    ${metaLine(item, "detail-meta")}
    ${actionButtons(item)}
    <button type="button" class="btn btn-share" data-share data-title="${esc(item.name)}">Share</button>
    ${item.affiliateUrl ? `<p class="affiliate-note">“Check Ticket Availability” is a partner link: we may earn a commission if you book through it, at no extra cost to you.</p>` : ""}
  </header>
</section>`;
  const body = `
<article class="detail detail--${cat.slug}">
  <figure class="detail-media" data-area="${esc(item.area)}">
    ${photoOrPlate(item, "hero", cat)}
    ${item.photo && item.photoCredit ? `<figcaption>${item.photoCaption ? `${esc(item.photoCaption)}. ` : ""}${item.photoPage ? `<a href="${esc(item.photoPage)}" rel="noopener">${esc(item.photoCredit)}</a>` : esc(item.photoCredit)}</figcaption>` : ""}
  </figure>
  ${item.morePhotos.length ? `<div class="scenes">${item.morePhotos.map((p) => `<figure><img src="${esc(p.src)}" alt="Photo from ${esc(item.name)}" width="${p.w}" height="${p.h}" loading="lazy"><figcaption>${esc(item.photoCredit)}</figcaption></figure>`).join("")}</div>` : ""}
  <div class="detail-body">
    <p class="detail-desc">${esc(item.description)}</p>
    ${config.placesApiKey && placeIds[item.name] ? `<p class="g-rating" hidden data-pid="${esc(placeIds[item.name])}" data-key="${esc(config.placesApiKey)}"></p><script src="/assets/ratings.js" defer></script>` : ""}
    ${conditionsHtml}
    ${shape.order.map((k) => blocks[k]).join("\n    ")}
    ${item.detailsChecked || item.detailsSource ? `<p class="checked">${item.week || item.price ? "Hours and prices" : "Details"}${item.detailsChecked ?` checked ${esc(fmtDate(item.detailsChecked))}` : ""}${item.detailsSource ? ` from <a href="${esc(item.detailsSource)}" target="_blank" rel="noopener">${esc(new URL(item.detailsSource).hostname.replace(/^www\./, ""))}</a>` : ""}. They can change, so check before you go.</p>` : ""}
    ${socialHtml}
    ${featuredHtml}
  </div>
  <aside class="detail-map" aria-label="Where it is on the Grand Strand">
    ${geo[item.name] ? "" : coastline({ highlight: item.area, linkBase: "/areas/", id: "coast-detail" }).replace(/href="\/areas\/\?area=([a-z0-9-]+)"/g, 'href="/areas/$1/"')}
    ${geo[item.name] ? `<div class="osm-map" role="img" aria-label="Map showing the location of ${esc(item.name)}" data-lat="${geo[item.name].lat}" data-lon="${geo[item.name].lon}" data-name="${esc(item.name)}"></div>
    <p class="foot-small">Approximate pin from the street address. <a href="/map/">See all places on one map</a>.</p>
    ${item.area ? `<p class="foot-small"><a href="/areas/${slugify(item.area)}/">More in ${esc(areaLabel(item.area))}</a></p>` : ""}
    ${LEAFLET_TAGS}` : ""}
  </aside>
  ${compareHtml}
  ${aroundHtml}
</article>`;

  const detailDescription = (cat, item) => {
    const base = trimDesc(item.description, 155);
    if (base.length >= 90) return base;
    const extra = ` ${item.name}${inPlace(item)}: directions, phone and details.`;
    return trimDesc(`${base}${base && !/[.!?]$/.test(base) ? "." : ""}${extra}`, 158);
  };
  const ld = {
    "@context": "https://schema.org",
    "@type": schemaTypes(cat, item),
    name: item.name,
    description: item.description,
    url: `${origin}/${cat.slug}/${item.slug}/`,
  };
  if (item.address) ld.address = postalAddress(item.address);
  if (item.phone) ld.telephone = item.phone;
  {
    const same = [item.website, ...Object.values(social)].filter(Boolean);
    if (same.length) ld.sameAs = same.length === 1 ? same[0] : same;
  }
  if (item.photo) ld.image = item.photo.src.startsWith("http") ? item.photo.src : `${origin}${item.photo.src}`;
  if (item.week) ld.openingHoursSpecification = openingSpec(item.week);
  if (item.priceLevel && item.priceLevel !== "Free") ld.priceRange = item.priceLevel;
  if (item.priceLevel === "Free") ld.isAccessibleForFree = true;
  if (!item.photo) ld.image = `${origin}/art/${cat.slug}/${item.slug}.svg`;
  if (item.maps) ld.hasMap = item.maps;
  if (geo[item.name]) ld.geo = { "@type": "GeoCoordinates", latitude: geo[item.name].lat, longitude: geo[item.name].lon };
  ld.containedInPlace = { "@type": "Place", name: item.area ? `${item.area}, SC` : "Grand Strand, SC" };
  const crumbs = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${origin}/` },
      { "@type": "ListItem", position: 2, name: cat.title, item: `${origin}/${cat.slug}/` },
      { "@type": "ListItem", position: 3, name: item.name },
    ],
  };

  await write(
    `${cat.slug}/${item.slug}/index.html`,
    layout({
      title: fit(
        `${item.name} | ${catKeyword[cat.slug] || cat.title}${inPlace(item)}${brandSuffix}`,
        `${item.name} | ${catKeyword[cat.slug] || cat.title}${inPlace(item)}`,
        `${item.name} | ${catKeyword[cat.slug] || cat.title}`,
        item.name
      ),
      description: detailDescription(cat, item),
      canonical: `/${cat.slug}/${item.slug}/`,
      noindex: isThin(cat, item),
      body,
      hero,
      heroClass: "hero-detail",
      theme: cat.theme,
      active: cat.slug,
      jsonLd: [ld, crumbs],
    })
  );
}

let compareUrls = [];
async function buildExtras() {
  const urls = ["/", "/areas/", "/guides/", "/plan/", ...compareUrls, "/plan/when-to-visit/", "/plan/getting-around/", ...planPages.map((p) => `/plan/${p.slug}/`), "/about/", "/editorial-policy/", "/contact/", "/add-your-business/", "/privacy/", "/terms/", "/conditions/", "/map/", "/plan-my-day/", "/day-cost/", ...(upcomingEvents().length ? ["/events/"] : []), ...areaNames.filter((a) => allItems.some((r) => r.i.area === a)).map((a) => `/areas/${slugify(a)}/`), ...guides.filter((g) => allItems.some((r) => g.test(r.c, r.i))).map((g) => `/guides/${g.slug}/`), ...categories.flatMap((c) => [`/${c.slug}/`, ...c.items.filter((i) => !isThin(c, i)).map((i) => `/${c.slug}/${i.slug}/`)])];
  await write(
    "sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${origin}${u}</loc><lastmod>${buildDate}</lastmod></url>`)
      .join("\n")}\n</urlset>\n`
  );
  await write("robots.txt", `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
  await write("CNAME", `${config.domain}\n`);
  await write(".nojekyll", "");
  if (adsensePub) await write("ads.txt", `google.com, ${adsensePub}, DIRECT, f08c47fec0942fa0\n`);
  const first = categories[0];
  await write(
    "404.html",
    layout({
      title: `Page not found | ${config.siteName}`,
      description: config.description,
      canonical: "/404.html",
      noindex: true,
      body: `<section class="notfound"><h1>That page isn't here.</h1><p>It may have moved, or the place may have closed.</p><p><a class="btn btn-go" href="/">Go to the home page</a>${first ? ` <a class="btn" href="/${first.slug}/">Browse ${esc(first.title.toLowerCase())}</a>` : ""}</p></section>`,
    })
  );
}

// ---------- run ----------
await fs.rm(dist, { recursive: true, force: true });
await fs.mkdir(dist, { recursive: true });
await copyDir(path.join(root, "public"), dist);
await buildHome();
for (const cat of categories) {
  await buildCategory(cat);
  for (const item of cat.items) await buildDetail(cat, item);
}
await buildExtraPages();
compareUrls = await buildCompare({ categories, areas: areaNames, write, layout, esc, fmtDate, areaLabel, siteName: config.siteName });
await buildEvents({ allItems, write, layout, esc, siteName: config.siteName });
await buildDayCost({ allItems, write, layout, esc, areaLabel, siteName: config.siteName, assetVersion });
await buildExtras();
const total = categories.reduce((n, c) => n + c.items.length, 0);
console.log(`Built ${total} listings across ${categories.length} categor${categories.length === 1 ? "y" : "ies"} into dist/`);
