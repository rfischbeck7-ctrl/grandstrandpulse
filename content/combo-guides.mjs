// Combination guides, written ahead of time and HELD until AdSense approves the site.
// To publish: set showComboGuides to true in site.config.mjs. The build then adds them to
// /guides/, the home page and the sitemap. A guide with fewer than 4 matching places is skipped.
// No prices or hours in this text: they live on the listing pages.

const boatType = /dolphin|eco tour|boat|cruise/i;
const onBoats = (c) => c.slug === "nature-eco" || c.slug === "thrill-action";

export default [
  {
    slug: "murrells-inlet-boat-and-dolphin-tours",
    title: "Boat and dolphin tours in Murrells Inlet",
    intro: "Murrells Inlet puts salt marsh, river and open ocean within a short drive of each other. These are the boat trips that start there.",
    more: "Pick by the water you want to see. For dolphins, look at the cruises that leave from the MarshWalk and head toward the ocean, remembering that no one can promise a sighting. For a slower trip, the marsh eco tours concentrate on birds and sea life, and Plantation River Tours goes inland from Wacca Wache Marina to the Waccamaw River, with history along the way. If someone in your group would rather drive than ride, Seakart Adventure lets you steer your own craft behind a guide boat. Most boat schedules thin out in the colder months, so check the operator's page before you drive down, and bring a layer even on warm days because it is cooler on the water.",
    test: (c, i) => onBoats(c) && i.area === "Murrells Inlet" && boatType.test(i.subtitle),
  },
  {
    slug: "dolphin-cruises-little-river-north-myrtle-beach",
    title: "Dolphin cruises from Little River and North Myrtle Beach",
    intro: "At the north end of the Strand, the boats leave from Little River and North Myrtle Beach and work along the Intracoastal Waterway toward the ocean.",
    more: "The main choice is pace. Some boats are fast and narrated, running out through the jetty to look for bottlenose dolphins. Others are larger or slower, with more room to move around. A few trips add a stop at a barrier island, which suits people who want to hunt for shells as well as watch the water. PonTiki is a different thing, a party cruise on the waterway, so it is the one to choose for music and a group outing and not for wildlife. Dolphins are wild, so ask about each company's policy if you see none. Departure points differ, even for boats run by the same company, so confirm the dock address on your ticket.",
    test: (c, i) => onBoats(c) && (i.area === "Little River" || i.area === "North Myrtle Beach") && /dolphin|cruise/i.test(i.subtitle),
  },
  {
    slug: "dinner-shows",
    title: "Dinner shows in Myrtle Beach",
    intro: "A dinner show folds the meal and the evening's entertainment into one ticket, which is why they are a favorite for family nights and rainy ones.",
    more: "Choose by mood. For big arena action with horses, Medieval Times does jousting and a meal eaten by hand, while Pirates Voyage stages ship battles and acrobatics with two crews to cheer for. For island dancing and fire knives, there is the Polynesian Fire Luau. If your group likes to join in, the two murder mystery dinners ask the audience to play detective. Think about who is coming: very young children may do better at the shows with constant movement than at a mystery that depends on listening. Popular nights sell out in summer and around holidays, so book ahead, and check what is served if anyone has a food allergy.",
    test: (c, i) => c.slug === "live-shows" && /dinner show/i.test(i.subtitle),
  },
  {
    slug: "escape-rooms",
    title: "Escape rooms on the Grand Strand",
    intro: "An hour, a locked room and a pile of clues: escape rooms are an easy plan for a wet afternoon or an evening after the beach.",
    more: "Start with the theme your group will enjoy, since the rooms range from pirates, space and old Westerns to haunted houses and horror. Then check two things on the company's booking page. The first is whether your booking is private, because some places may add other players to a small group. The second is the age rule, since some require an adult for younger players. First-timers should pick a game described as easier and ask for hints without embarrassment. Arrive a little early for the briefing. Most of the choices are in the middle of Myrtle Beach, with one on Main Street in North Myrtle Beach.",
    test: (c, i) => c.slug === "family-indoor" && /escape/i.test(i.subtitle),
  },
  {
    slug: "parasailing-and-jet-skis",
    title: "Parasailing and jet skis",
    intro: "For a faster day on the water, these operators offer parasailing, jet ski rentals or guided jet ski trips from North Myrtle Beach down to Murrells Inlet.",
    more: "Decide first between riding above the water and driving on it. Parasailing boats leave from the oceanfront or a marina, and the ride itself is short, so most of the outing is the boat trip. Jet skis come as free rentals on a set stretch of water or as guided tours that go looking for dolphins; first-time riders usually find the guided version easier. South Carolina has boating safety rules that depend on a rider's age, and companies set their own minimums, so read them before you book. Wind and swell can cancel trips, which makes a morning booking and a flexible second day good ideas. Most of these businesses are seasonal.",
    test: (c, i) => c.slug === "thrill-action" && /parasail|jet ski/i.test(i.subtitle),
  },
];
