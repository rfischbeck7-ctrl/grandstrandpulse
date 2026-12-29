// "What's coming up" (/events/), from data/events.json. An event drops off the day after it ends,
// so the nightly build keeps the page current. Every entry links to the organizer's own page.
import { readFileSync } from "node:fs";

const read = () => {
  try {
    return JSON.parse(readFileSync(new URL("../data/events.json", import.meta.url), "utf8"));
  } catch (e) {
    return [];
  }
};

// Today in Myrtle Beach, as YYYY-MM-DD.
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

export const upcomingEvents = () => {
  const now = today();
  return read()
    .filter((e) => e.end >= now)
    .sort((a, b) => (a.start < b.start ? -1 : 1));
};

const monthName = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export async function buildEvents({ allItems, write, layout, esc, siteName }) {
  const events = upcomingEvents();
  if (!events.length) return [];
  const now = today();

  const linkFor = ([name, label]) => {
    const found = allItems.find((r) => r.i.name === name);
    return found ? `<a href="/${found.c.slug}/${found.i.slug}/">${esc(label)}</a>` : "";
  };
  const card = (e) => {
    const near = (e.links || []).map(linkFor).filter(Boolean);
    return `<article class="event">
<h3>${esc(e.name)}</h3>
<dl>
<dt>When</dt><dd>${esc(e.when)}</dd>
<dt>Where</dt><dd>${esc(e.where)}</dd>
<dt>Cost</dt><dd>${esc(e.cost)}</dd>
</dl>
${[].concat(e.about).map((p) => `<p>${esc(p)}</p>`).join("")}
<p class="event-links"><a href="${esc(e.source)}" rel="noopener nofollow" target="_blank">Organizer's page</a>${near.length ? ` · In this guide: ${near.join(", ")}` : ""}</p>
</article>`;
  };

  const groups = [];
  for (const e of events) {
    const label = e.start <= now ? "On now" : monthName(e.start);
    const group = groups.find((g) => g.label === label);
    if (group) group.list.push(e);
    else groups.push({ label, list: [e] });
  }

  await write(
    "events/index.html",
    layout({
      title: `Myrtle Beach events coming up | ${siteName}`,
      description: "Holiday lights, festivals, races and baseball on the Grand Strand, with dates, costs and practical notes, each linked to the organizer's own page.",
      canonical: "/events/",
      active: "events",
      body: `<section class="page-text">
<h1>What's coming up</h1>
<p>The bigger dates on the Grand Strand calendar, from holiday lights to the spring festivals. Each one was checked against its organizer or the city, and disappears from this page once it is over.</p>
${groups.map((g) => `<h2>${esc(g.label)}</h2>\n${g.list.map(card).join("\n")}`).join("\n")}
<h2>Before you go</h2>
<p>Organizers change times, move venues and cancel for weather, so open the organizer's page on the day. For the forecast and tide times, see <a href="/conditions/">conditions</a>. Know of an event we are missing? <a href="/contact/">Tell us</a>.</p>
</section>`,
    })
  );
  return ["/events/"];
}
