// "What a day costs" (/day-cost/): adds up admission for a group, from data/costs.json.
// Each entry remembers the price text it was worked out from. If the price on the listing
// changes, the entry drops off this page until the numbers are checked again.
import { readFileSync } from "node:fs";

const GROUPS = [
  ["mini-golf", "Mini golf"],
  ["family-indoor", "Indoor"],
  ["nature-eco", "Animals, gardens, parks and boats"],
  ["historic-cultural", "History"],
  ["thrill-action", "Rides"],
  ["fishing", "Piers"],
];

const read = () => {
  try {
    return JSON.parse(readFileSync(new URL("../data/costs.json", import.meta.url), "utf8"));
  } catch (e) {
    return {};
  }
};

export const priceFor = (entry, age) => {
  const band = entry.bands.find(([lo, hi]) => age >= lo && age <= hi);
  return band ? band[2] : entry.adult;
};

const money = (n) => (n === 0 ? "Free" : `$${n.toFixed(2).replace(/\.00$/, "")}`);

export async function buildDayCost({ allItems, write, layout, esc, areaLabel, siteName, assetVersion }) {
  const costs = read();
  const rows = [];
  const dropped = [];
  for (const [name, entry] of Object.entries(costs)) {
    const found = allItems.find((r) => r.i.name === name);
    if (!found || found.i.price !== entry.was) {
      dropped.push(name);
      continue;
    }
    rows.push({ ...entry, name, url: `/${found.c.slug}/${found.i.slug}/`, cat: found.c.slug, area: areaLabel(found.i.area) });
  }
  if (dropped.length) console.warn(`day-cost: left out until rechecked: ${dropped.join(", ")}`);

  const sample = rows
    .map((r) => {
      const parts = [r.adult, r.adult, priceFor(r, 6), priceFor(r, 11)];
      return parts.includes(null) ? null : { ...r, total: parts.reduce((s, p) => s + p, 0) };
    })
    .filter(Boolean)
    .sort((a, b) => a.total - b.total);

  const version = await assetVersion("assets/cost.js");
  await write("cost-data.json", JSON.stringify(rows.map(({ name, url, cat, area, adult, bands, note }) => ({ name, url, cat, area, adult, bands, note }))));

  const choices = GROUPS.map(([slug, label]) => {
    const list = rows.filter((r) => r.cat === slug).sort((a, b) => a.name.localeCompare(b.name));
    return list.length
      ? `<fieldset class="cost-group"><legend>${esc(label)}</legend>${list.map((r) => `<label><input type="checkbox" name="place" value="${esc(r.name)}"> <span>${esc(r.name)} <small>${esc(r.area)} · adult ${money(r.adult)}</small></span></label>`).join("")}</fieldset>`
      : "";
  }).join("");

  const table = `<table class="compare sums"><thead><tr><th scope="col">Place</th><th scope="col">Family of four</th><th scope="col">What the number covers</th></tr></thead><tbody>${sample
    .map((r) => `<tr><th scope="row"><a href="${r.url}">${esc(r.name)}</a><span>${esc(r.area)}</span></th><td>${money(r.total)}</td><td>${esc(r.note || "Admission for each person.")}</td></tr>`)
    .join("")}</tbody></table>`;

  await write(
    "day-cost/index.html",
    layout({
      title: `What a day costs in Myrtle Beach | ${siteName}`,
      description: "Add up admission for your own group at Grand Strand mini golf, parks, gardens, cruises and indoor spots, and see what a family of four pays at each.",
      canonical: "/day-cost/",
      body: `<section class="page-text">
<h1>What a day costs</h1>
<p>Ticket prices here are posted per person, so it is hard to see what a whole group will pay. Enter your group, tick the places you are thinking about, and the total adds itself up. Every price comes from the business's own site or South Carolina State Parks.</p>
<form id="cost-form" class="plan-form">
<label>Adults<input type="number" name="adults" min="0" max="20" value="2" inputmode="numeric"></label>
<label>Children's ages<input type="text" name="ages" value="6, 11" inputmode="numeric" placeholder="for example 4, 9"></label>
</form>
<div id="cost-total" class="cost-total" aria-live="polite"><p>Tick a place below to start a total.</p></div>
<div id="cost-places">${choices}</div>
<noscript><p>The adding-up needs JavaScript. The table below shows the sums for a family of four.</p></noscript>
<h2>A family of four at each place</h2>
<p>Two adults with children aged 6 and 11, one visit each, cheapest first. Age cut-offs matter: several places charge an 11-year-old the adult price and several do not.</p>
${table}
<h2>Ways to pay less</h2>
<ul>
<li>If your group likes mini golf, look at all-day passes before buying two single rounds.</li>
<li>Several places take a dollar or more off tickets bought on their own website.</li>
<li>Military, senior and first-responder discounts are common but usually need ID at the desk.</li>
<li>Beaches, the oceanfront boardwalk and the MarshWalk cost nothing to walk. See <a href="/guides/free-things-to-do/">free things to do</a>.</li>
</ul>
<h2>Before you rely on a total</h2>
<p>These are admission prices only. Tax, booking fees, parking, food, arcade cards and tips are extra unless a line says otherwise. Prices change with the season and special events, so check the listing and the business's site on the day. Places that price by the boat, the hour, the court or a rider's height are left out because one number would mislead; you'll find those on the <a href="/compare/">price comparison pages</a> and their own listings.</p>
</section>
<script defer src="/assets/cost.js?v=${version}"></script>`,
    })
  );
  return ["/day-cost/"];
}
