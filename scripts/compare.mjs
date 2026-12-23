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
    tips: [["Reading a mini golf price", ["Check whether the figure buys one round, two rounds or unlimited play until closing. The difference matters more than a dollar or two between courses.", "Ask what age counts as a child, whether the youngest play free, and what happens to your ticket if a storm closes the course partway round."]]],
    title: "Myrtle Beach mini golf prices",
    summary: "What a round costs, course by course",
    description: "Mini golf prices in Myrtle Beach side by side, taken from each course's own website, with the date each one was checked.",
    intro: "Prices are per person unless a line says otherwise, and many courses add tax. A lot of courses also sell an all-day pass, which is usually worth working out if your group wants to play more than once.",
    test: (c) => c.slug === "mini-golf",
    byArea: true,
  },
  {
    slug: "rain-or-shine-prices",
    tips: [["Before a wet-day outing", ["Some places charge by the hour, some by the game and some once at the door, so compare the time you get, not only the number.", "Trampoline and play venues may require their own grip socks or a signed waiver for children. Signing online ahead of time saves a queue when everyone else has had the same idea."]]],
    title: "Rainy day activities and what they cost",
    summary: "Indoor and rain-or-shine places with prices",
    description: "Indoor and rain-or-shine things to do on the Grand Strand with prices side by side, from each business's own website.",
    intro: "These places are indoors or listed as rain or shine. Wet days fill them up, so book ahead where a place offers it.",
    test: (c, i) => c.slug === "family-indoor" || i.goodToKnow.includes("Rain or shine"),
  },
  {
    slug: "water-tour-prices",
    tips: [["Questions to ask a boat or rental operator", ["Is the price for one person, one machine or one boat, and how many may ride? Is there a fuel charge or deposit on top?", "Find out the minimum age to ride and to drive, any weight limit, and whether you get your money back or a new date if weather cancels the trip."]]],
    title: "Dolphin tour, kayak and watersports prices",
    summary: "Time on the water, compared",
    description: "Prices for dolphin cruises, kayak tours, parasailing and jet skis around Myrtle Beach, from each operator's own website.",
    intro: "Some prices are per person and others are per boat, craft or flight, so read the whole line before comparing. Weather and season decide what runs.",
    test: (c, i) => WATER.includes(i.name),
  },
  {
    slug: "attraction-prices",
    tips: [["Spending less at the big attractions", ["Look for combination tickets if two places you want are run by the same company, and ask about military, senior and resident rates at the window.", "A ticket bought online for a set time is often the simplest way to skip the line. For your own group total, use our day-cost calculator."]]],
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
${body}${missing}${(p.tips || []).map(([h, ps]) => `<h2>${esc(h)}</h2>${ps.map((t) => `<p>${esc(t)}</p>`).join("")}`).join("")}`)
    );
    built.push(p);
  }
  await write(
    "compare/index.html",
    page("Compare prices", "Side by side prices for mini golf, rainy day activities, water tours and attractions on the Grand Strand.", "/compare/",
      `<h1>Compare prices</h1>
<p>Prices side by side, so you can budget a day without opening a dozen websites.</p>
<ul class="hub-list">${built.map((p) => `<li><a href="/compare/${p.slug}/"><strong>${esc(p.title)}</strong><span>${esc(p.summary)}</span></a></li>`).join("")}</ul>
<h2>Which page to use</h2>
<p>Use these tables to see which places charge less for the same kind of outing. When you already know where you want to go and need the total for your party, the <a href="/day-cost/">day-cost calculator</a> works it out from each person's age.</p>
<h2>How the prices get here</h2>
<p>Each figure was read from the business's own website, or from South Carolina State Parks, and carries the date of that check. A place with no posted price is left out instead of estimated. Taxes, booking fees and parking are often extra, and prices move with the season, so confirm before you pay.</p>`)
  );
  return ["/compare/", ...built.map((p) => `/compare/${p.slug}/`)];
}
