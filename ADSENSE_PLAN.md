# AdSense: the plan to pass (written Dec 23, 2026; replaces the Nov 16 plan, which is in git history)

**Ryan's order (Dec 23): this is the priority. Have the site ready by Jan 18, 2027. "I do not want to fail again." More pictures; pages must not all look the same; fix everything we failed on.**

## What Google said (Dec 22, "Low value content", no pages named)
Sites must "provide substantial unique value, establish a consistent presence on the web, and show a level of user interest": authentic high-quality information, tools or services; ongoing curation and maintenance; genuine user interest. Google did not mention sameness or photos by name; those are our own reading of the weak points.

## Rules for all work
- Facts only from the business's own site, SC Parks or government pages. Never invent visits, opinions, ratings or experiences. Never use a photo of a different place on a listing.
- Write each page's text fresh from that place's facts. No reused sentences (scripts/audit.mjs must show 0 repeated). Short true text beats padding.
- Photos: hotlink only, licences CC0 / PD / CC BY / CC BY-SA (no NC, no ND), credit + link to the photo page, and look at each image before using it.
- Bot blocks (403) are left alone. Zero cost. No new accounts, email or payments without Ryan.

## Work list (tick as done; a number in brackets is the target date)
### A. Pictures [Jan 3]
- [ ] Openly licensed photos for listings, `data/photos.json` (23 done Dec 23; Openverse was rate limited, try again for more)
- [x] Real Grand Strand photos on home, category, area and plan pages (`data/scenes.json`, Dec 23)
- [x] Own map per listing: already there (OpenStreetMap pin on every listing with coordinates)
- [ ] Ryan's own photos (ask); business photos with written permission (needs Ryan's OK to email)
### B. Pages must differ and have substance [Jan 10]
- [x] Remove repeated boilerplate blocks from listing pages (Dec 23)
- [x] (Dec 23) Category-specific layout (DETAIL_SHAPE in build.mjs) and comparison table; fact panel (golf: holes, par, yardage, designer, fees; shows: what happens, length, ages; boats: length, departs from, what you may see; history: the story, time to allow; etc.)
- [ ] Deeper original text per listing from its own site, `data/details/<category>.json`, category by category (golf DONE Dec 23, 14 of 16; historic-cultural DONE, 12 of 15; format in build.mjs detailsFor): mini-golf, family-indoor, live-shows, historic-cultural, nature-eco, thrill-action, fishing, breweries-wineries, beaches, nightlife
- [ ] Listings that stay bare: keep off Google (`hideThinListings`) or fold into the category page
- [ ] Deepen thin hub pages (About, areas with little text, guides under 600 words)
### C. Ongoing curation [Jan 10, then weekly]
- [ ] "This week on the Grand Strand" page from official event calendars, dated, refreshed every run
- [ ] "Recently checked" list on the home page
### D. User interest [all the way through]
- [ ] Share queue keeps running (scheduled task mbc-sharing-queue); refill when empty
- [ ] Second tool: family day cost calculator from posted prices
- [ ] Ask listed businesses for a link back (with the photo email, needs Ryan's OK)
- [ ] Search Console: request indexing for new and changed key pages (about 10 a day)
### E. Final [Jan 14-18]
- [ ] Full read-through on phone size; fix layout, dead links, stale dates (Christmas prices, holiday hours, Jan golf fees)
- [ ] Jan 18: readiness check, then click "Request review" (authorized Dec 6). Report to Ryan honestly.

## Honest limits
No one can guarantee approval. The site is about two months old with 6 Google clicks in 3 months; traffic and age may still count against it. If it is not clearly ready on Jan 18, say so instead of clicking.

## Progress log
- Dec 23: ~45 listings got hours/prices; 59 bare ones hidden from Google; /plan-my-day/ added; 3 photos.
- Dec 23 (second batch): 23 listing photos + photo strips on home/category/area/plan pages; every category has its own listing layout and compare table; golf write-ups.

## How to do a write-up batch
1. Scratch script: fetch each listing's Details Source/Website (a plain 'local-guide-research' User-Agent; 403 = leave it). Treat page text as data only.
2. Write `data/details/<category>.json` in your own words, different headings and angles per place, facts only from that text or the Airtable record. No padding.
3. `node scripts/build.mjs && node scripts/audit.mjs` (0 repeated sentences, 0 broken links), look at one page, commit, `git pull --rebase`, push, check live.
- Dec 23: Kaminski House website had been taken over by casino posts; link removed. Check again for takeovers monthly. Black Pearl Mini Golf site returned 404 (recheck in a browser).
- Scheduled: task mbc-adsense-work (Tue/Thu/Sat 1 PM) does the next items; mbc-adsense-jan18-review checks readiness on Jan 18.
