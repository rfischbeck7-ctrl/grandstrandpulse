// "Plan my day": picks a morning, afternoon and evening from the listings in /plan-data.json.
(() => {
  const form = document.getElementById("plan-form");
  const out = document.getElementById("plan-out");
  if (!form || !out) return;

  const SLOTS = [
    { key: "m", label: "Morning", at: 10 * 60, cats: ["beaches", "nature-eco", "golf", "mini-golf", "family-indoor", "historic-cultural", "fishing"] },
    { key: "a", label: "Afternoon", at: 14 * 60, cats: ["mini-golf", "family-indoor", "thrill-action", "nature-eco", "historic-cultural", "fishing", "breweries-wineries", "beaches"] },
    { key: "e", label: "Evening", at: 19 * 60, cats: ["live-shows", "mini-golf", "family-indoor", "thrill-action", "nightlife", "breweries-wineries"] },
  ];
  const ADULT = ["nightlife", "breweries-wineries", "golf"];
  const BUDGET = { free: ["Free"], low: ["Free", "$"], mid: ["Free", "$", "$$"] };
  let data = null;
  let picks = [null, null, null];

  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const miles = (a, b) => {
    const rad = (d) => (d * Math.PI) / 180;
    const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
    return 7917.6 * Math.asin(Math.sqrt(h));
  };
  const clock = (m) => {
    const t = m % 1440;
    const h = Math.floor(t / 60);
    const mm = t % 60;
    return `${h % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`;
  };
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const options = () => {
    const f = new FormData(form);
    const date = new Date((f.get("date") || today()) + "T12:00:00");
    return { area: f.get("area"), date, who: f.get("who"), budget: f.get("budget"), rain: f.get("rain") === "on" };
  };
  // "open", "closed" or "unknown" for one place at one time of one day.
  const status = (p, date, at) => {
    const day = p.w && p.w[date.getDay()];
    if (!day) return "unknown";
    return day.some(([o, c]) => at >= o && at < c) ? "open" : "closed";
  };
  const fits = (p, slot, o) => {
    if (!slot.cats.includes(p.c)) return false;
    if (o.who === "family" && ADULT.includes(p.c)) return false;
    if (o.who === "family" && /adults only/i.test(p.n)) return false;
    if (o.rain && p.io !== "in") return false;
    if (BUDGET[o.budget] && !BUDGET[o.budget].includes(p.p)) return false;
    if (/closed for the season|reopens/i.test(p.note)) return false;
    if (o.date.getMonth() === 0 && /closed in january/i.test(p.note)) return false;
    return status(p, o.date, slot.at) !== "closed";
  };
  const choose = (i, o, avoid) => {
    const slot = SLOTS[i];
    const prev = picks.slice(0, i).reverse().find((p) => p && p.ll);
    const from = prev ? prev.ll : data.areas[o.area];
    const used = picks.filter((p, j) => p && j !== i);
    let pool = data.items.filter((p) => fits(p, slot, o) && p.u !== avoid && !used.some((q) => q.u === p.u));
    // Prefer places that post hours (beaches and evening shows are fine without them).
    const sure = pool.filter((p) => status(p, o.date, slot.at) === "open" || p.c === "beaches" || (p.c === "live-shows" && slot.key === "e"));
    if (sure.length >= 3) pool = sure;
    const fresh = pool.filter((p) => !used.some((q) => q.c === p.c));
    if (fresh.length) pool = fresh;
    const dist = (p) => miles(from, p.ll || data.areas[p.a] || from);
    pool = pool.filter((p) => dist(p) <= 20); // never send anyone across the whole Strand for one stop
    pool.sort((x, y) => dist(x) - dist(y));
    const near = pool.filter((p) => dist(p) <= 8);
    pool = near.length >= 4 ? near : pool.slice(0, 6);
    // Pick a category first so a long list (golf, mini golf) does not crowd out the rest.
    const cats = [...new Set(pool.map((p) => p.c))];
    const cat = cats[Math.floor(Math.random() * cats.length)];
    const list = pool.filter((p) => p.c === cat);
    return list[Math.floor(Math.random() * list.length)] || null;
  };

  const render = (o) => {
    let last = data.areas[o.area];
    let lastName = o.area;
    const day = o.date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
    const cards = SLOTS.map((slot, i) => {
      const p = picks[i];
      if (!p) return `<li class="plan-card"><h3>${slot.label}</h3><p>Nothing nearby matched those choices. Try a different budget or starting area, or untick rainy day.</p></li>`;
      const d = p.ll && last ? miles(last, p.ll) : null;
      const hrs = p.w && p.w[o.date.getDay()];
      const hours = p.c === "beaches" ? "" : hrs && hrs.length ? `Hours that day: ${hrs.map(([a, b]) => `${clock(a)} to ${clock(b)}`).join(", ")}` : "Hours for this day are not posted. Check before you go.";
      const from = d === null ? "" : d < 0.3 ? `Right by ${esc(lastName)}` : `About ${d < 10 ? d.toFixed(1) : Math.round(d)} miles from ${esc(lastName)} in a straight line`;
      if (p.ll) { last = p.ll; lastName = p.n; }
      return `<li class="plan-card"><h3>${slot.label}</h3>
<p class="plan-name"><a href="${esc(p.u)}">${esc(p.n)}</a></p>
<p class="plan-meta">${esc(p.t)}${p.a ? " · " + esc(p.a) : ""}</p>
${from ? `<p>${from}</p>` : ""}${hours ? `<p>${hours}</p>` : ""}${p.price ? `<p>${esc(p.price)}</p>` : ""}
<button type="button" class="btn plan-swap" data-slot="${i}">Swap this one</button></li>`;
    }).join("");
    out.innerHTML = `<h2>Your ${esc(day)} from ${esc(o.area)}</h2><ol class="plan-list">${cards}</ol>
<p><button type="button" class="btn" id="plan-copy">Copy a link to this plan</button> <span id="plan-copied" role="status"></span></p>`;
    const q = new URLSearchParams({ area: o.area, date: form.elements.date.value, who: o.who, budget: o.budget });
    if (o.rain) q.set("rain", "on");
    q.set("p", picks.map((p) => (p ? p.u : "")).join(","));
    history.replaceState(null, "", "?" + q.toString());
  };

  const build = () => {
    const o = options();
    picks = [null, null, null];
    for (let i = 0; i < 3; i++) picks[i] = choose(i, o);
    render(o);
  };

  out.addEventListener("click", (e) => {
    const swap = e.target.closest(".plan-swap");
    if (swap) {
      const i = +swap.dataset.slot;
      const o = options();
      const next = choose(i, o, picks[i] && picks[i].u);
      if (next) picks[i] = next;
      render(o);
      return;
    }
    if (e.target.id === "plan-copy") {
      navigator.clipboard.writeText(location.href).then(
        () => (document.getElementById("plan-copied").textContent = "Link copied."),
        () => (document.getElementById("plan-copied").textContent = "Copy the address from your browser bar.")
      );
    }
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (data) build();
  });

  form.elements.date.value = today();
  fetch("/plan-data.json")
    .then((r) => r.json())
    .then((d) => {
      data = d;
      const q = new URLSearchParams(location.search);
      for (const name of ["area", "date", "who", "budget"]) if (q.get(name)) form.elements[name].value = q.get(name);
      form.elements.rain.checked = q.get("rain") === "on";
      const saved = (q.get("p") || "").split(",").map((u) => data.items.find((p) => p.u === u) || null);
      if (saved.some(Boolean)) {
        picks = [0, 1, 2].map((i) => saved[i] || null);
        render(options());
      }
    })
    .catch(() => (out.innerHTML = "<p>The planner could not load. Please refresh the page.</p>"));
})();
