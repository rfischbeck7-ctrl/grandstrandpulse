// Price comparison pages (/compare/), built from the listing details already in the data.
// Only listings with a Price are compared; nothing here is typed in by hand except the wording.

const LEVELS = ["Free", "$", "$$", "$$$", ""];

// Water tours and rentals are picked by name: the categories mix them with other things.
const WATER = [
  "Express Watersports Dolphin Watch", "Getaway Adventures Dolphin Tour", "PonTiki Myrtle Beach",
  "Great Escapes Kayaking Expeditions", "Black River Outdoors Center", "Downwind Sails Parasailing",
  "Seakart Adventure SC", "Southern Shores Cruises", "Myrtle Beach Jet Ski Rental", "New Wave Watersports",
];

export const comparePages = [
  {
    slug: "mini-golf-prices",
    title: "Myrtle Beach mini golf prices",
    summary: "What a round costs, course by course",
    description: "Mini golf prices in Myrtle Beach side by side, taken from each course's own website, with the date each one was checked.",
    intro: "Prices are per person unless a line says otherwise, and many courses add tax. A lot of courses also sell an all-day pass, which is usually worth working out if your group wants to play more than once.",
    test: (c) => c.slug === "mini-golf",
    byArea: true,
  },
  {
    slug: "rain-or-shine-prices",
    title: "Rainy day activities and what they cost",
    summary: "Indoor and rain-or-shine places with prices",
    description: "Indoor and rain-or-shine things to do on the Grand Strand with prices side by side, from each business's own website.",
    intro: "These places are indoors or listed as rain or shine. Wet days fill them up, so book ahead where a place offers it.",
    test: (c, i) => c.slug === "family-indoor" || i.goodToKnow.includes("Rain or shine"),
  },
  {
    slug: "water-tour-prices",
    title: "Dolphin tour, kayak and watersports prices",
    summary: "Time on the water, compared",
    description: "Prices for dolphin cruises, kayak tours, parasailing and jet skis around Myrtle Beach, from each operator's own website.",
    intro: "Some prices are per person and others are per boat, craft or flight, so read the whole line before comparing. Weather and season decide what runs.",
    test: (c, i) => WATER.includes(i.name),
  },
  {
    slug: "attraction-prices",
    title: "Grand Strand attraction prices",
    summary: "Free, under $15, and up",
    description: "Admission and ticket prices for Grand Strand attractions, parks, museums and shows, grouped from free to higher priced.",
    intro: "Grouped by rough cost per person so you can plan around a budget. Ticket prices change with the season and special events.",
    test: (c) => !["mini-golf", "golf", "beaches"].includes(c.slug),
    byLevel: true,
  },
];

const LEVEL_HEADINGS = { Free: "Free", $: "Under about $15 per person", $$: "About $15 to $40 per person", $$$: "Over about $40 per person", "": "Other pricing" };

export async function buildCompare({ categories, areas, write, layout, esc, fmtDate, areaLabel, siteName }) {
  const all = categories.flatMap((c) => c.items.map((i) => ({ c, i })));
  const link = ({ c, i }) => `<a href="/${c.slug}/${i.slug}/">${esc(i.name)}</a>`;
  const table = (rows, showArea = true) =>
    `<table class="compare"><thead><tr><th scope="col">Place</th><th scope="col">Price</th><th scope="col">Checked</th></tr></thead><tbody>${rows
      .map((r) => `<tr><th scope="row">${link(r)}${showArea ? `<span>${esc(areaLabel(r.i.area))}</span>` : ""}</th><td>${esc(r.i.price)}</td><td>${r.i.detailsChecked ? esc(fmtDate(r.i.detailsChecked)) : ""}</td></tr>`)
      .join("")}</tbody></table>`;
  const page = (title, description, canonical, inner) =>
    layout({ title: `${title} | ${siteName}`, description, canonical, body: `<section class="page-text">\n${inner}\n</section>` });

  const built = [];
  for (const p of comparePages) {
    const rows = all.filter((r) => p.test(r.c, r.i));
    const priced = rows.filter((r) => r.i.price).sort((a, b) => a.i.name.localeCompare(b.i.name));
    if (priced.length < 4) continue;
    let body = "";
    if (p.byArea) {
      body = areas
        .map((a) => [a, priced.filter((r) => r.i.area === a)])
        .filter(([, list]) => list.length)
        .map(([a, list]) => `<h2>${esc(areaLabel(a))}</h2>${table(list, false)}`)
        .join("");
    } else if (p.byLevel) {
      body = LEVELS.map((l) => [l, priced.filter((r) => (r.i.priceLevel || "") === l)])
        .filter(([, list]) => list.length)
        .map(([l, list]) => `<h2>${esc(LEVEL_HEADINGS[l])}</h2>${table(list)}`)
        .join("");
    } else {
      body = table([...priced].sort((a, b) => LEVELS.indexOf(a.i.priceLevel) - LEVELS.indexOf(b.i.priceLevel)));
    }
    const rest = rows.filter((r) => !r.i.price);
    const missing = rest.length && p.byArea
      ? `<h2>No price posted</h2><p>We found no price on these courses' own sites, so call ahead: ${rest.map(link).join(", ")}.</p>`
      : "";
    await write(
      `compare/${p.slug}/index.html`,
      page(p.title, p.description, `/compare/${p.slug}/`,
        `<p class="crumbs"><a href="/compare/">Compare prices</a></p>
<h1>${esc(p.title)}</h1>
<p>${esc(p.intro)}</p>
<p>${priced.length} places below, each with a price from the business's own website (or South Carolina State Parks) and the date we checked it. Call before you drive over.</p>
${body}${missing}`)
    );
    built.push(p);
  }
  await write(
    "compare/index.html",
    page("Compare prices", "Side by side prices for mini golf, rainy day activities, water tours and attractions on the Grand Strand.", "/compare/",
      `<h1>Compare prices</h1>
<p>Prices side by side, so you can budget a day without opening a dozen websites.</p>
<ul class="hub-list">${built.map((p) => `<li><a href="/compare/${p.slug}/"><strong>${esc(p.title)}</strong><span>${esc(p.summary)}</span></a></li>`).join("")}</ul>`)
  );
  return ["/compare/", ...built.map((p) => `/compare/${p.slug}/`)];
}
