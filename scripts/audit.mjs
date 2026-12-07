// Quality check to run after a build: node scripts/audit.mjs
// Reports broken internal links, duplicate titles and meta descriptions, sentences repeated
// across listings, placeholder text and short listing descriptions. Changes nothing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const dataDir = path.join(root, "data");
const SHORT = 40; // words

if (!fs.existsSync(dist)) {
  console.error("No dist/ folder. Run: node scripts/build.mjs");
  process.exit(1);
}

const pages = fs
  .readdirSync(dist, { recursive: true })
  .filter((p) => p.endsWith(".html"))
  .map((p) => path.join(dist, p));

const exists = (url) => {
  const clean = decodeURIComponent(url.split("#")[0].split("?")[0]);
  if (!clean) return true;
  let file = path.join(dist, clean);
  if (clean.endsWith("/")) file = path.join(file, "index.html");
  return fs.existsSync(file);
};

const broken = new Map();
const titles = new Map();
const metas = new Map();
const placeholders = [];
const add = (map, key, value) => map.set(key, [...(map.get(key) || []), value]);

for (const page of pages) {
  const html = fs.readFileSync(page, "utf8");
  const name = path.relative(dist, page);
  for (const m of html.matchAll(/(?:href|src)="(\/(?:[^"/][^"]*)?)"/g)) {
    if (!exists(m[1])) add(broken, m[1], name);
  }
  if (/name="robots" content="noindex/.test(html)) continue;
  add(titles, html.match(/<title>([^<]*)/)?.[1], name);
  add(metas, html.match(/name="description" content="([^"]*)/)?.[1], name);
  const text = html.replace(/<script[\s\S]*?<\/script>/g, "");
  if (/\bundefined\b|\bNaN\b|\[object Object\]|lorem ipsum|>None listed<|coming soon/i.test(text)) placeholders.push(name);
}

const sentences = new Map();
const short = [];
let listings = 0;
for (const file of fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : []) {
  if (!file.endsWith(".airtable.json")) continue;
  const json = JSON.parse(fs.readFileSync(path.join(dataDir, file), "utf8"));
  for (const record of json.records || json) {
    const fields = record.fields || record;
    if (!fields.Published) continue;
    listings++;
    const desc = (fields["Short Description"] || "").trim();
    const words = desc ? desc.split(/\s+/).length : 0;
    if (words < SHORT) short.push(`${fields.Name} (${words})`);
    for (const s of desc.split(/(?<=[.!?])\s+/)) {
      if (s.length > 25) add(sentences, s, fields.Name);
    }
  }
}

const report = (label, rows) => {
  console.log(`${label}: ${rows.length}`);
  for (const row of rows.slice(0, 15)) console.log(`  ${row}`);
};
const dups = (map) => [...map].filter(([, v]) => v.length > 1).map(([k, v]) => `${k} | ${v.join(", ")}`);

console.log(`pages: ${pages.length}, published listings: ${listings}`);
report("broken internal links", [...broken].map(([k, v]) => `${k} <- ${v[0]} (${v.length})`));
report("duplicate titles", dups(titles));
report("duplicate meta descriptions", dups(metas));
report("sentences repeated across listings", dups(sentences));
report("pages with placeholder text", placeholders);
report(`descriptions under ${SHORT} words`, short);
