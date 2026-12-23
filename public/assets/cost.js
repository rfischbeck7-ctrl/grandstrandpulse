// "What a day costs": adds up admission for the group typed into the form, from /cost-data.json.
(() => {
  const form = document.getElementById("cost-form");
  const out = document.getElementById("cost-total");
  const places = document.getElementById("cost-places");
  if (!form || !out || !places) return;

  let data = [];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const money = (n) => `$${n.toFixed(2)}`;
  const ages = () => (form.elements.ages.value.match(/\d+/g) || []).map(Number).filter((a) => a < 18).slice(0, 20);
  const priceFor = (p, age) => {
    const band = p.bands.find(([lo, hi]) => age >= lo && age <= hi);
    return band ? band[2] : p.adult;
  };

  function paint() {
    const adults = Math.max(0, Math.min(20, parseInt(form.elements.adults.value, 10) || 0));
    const kids = ages();
    const picked = [...places.querySelectorAll("input:checked")].map((box) => data.find((p) => p.name === box.value)).filter(Boolean);
    if (!picked.length) {
      out.innerHTML = "<p>Tick a place below to start a total.</p>";
      return;
    }
    if (!adults && !kids.length) {
      out.innerHTML = "<p>Add at least one person to see a total.</p>";
      return;
    }
    let total = 0;
    const lines = picked.map((p) => {
      let sum = adults * p.adult;
      const unknown = [];
      for (const age of kids) {
        const price = priceFor(p, age);
        if (price === null) unknown.push(age);
        else sum += price;
      }
      total += sum;
      const warn = unknown.length ? ` <em>Not counted: age ${unknown.join(", ")} (no price posted).</em>` : "";
      return `<li><a href="${p.url}">${esc(p.name)}</a> <strong>${money(sum)}</strong><span>${esc(p.note)}${warn}</span></li>`;
    });
    const people = `${adults} adult${adults === 1 ? "" : "s"}${kids.length ? ` and ${kids.length} child${kids.length === 1 ? "" : "ren"}` : ""}`;
    out.innerHTML = `<p class="cost-sum">${money(total)} <span>for ${people}, ${picked.length} place${picked.length === 1 ? "" : "s"}</span></p><ul>${lines.join("")}</ul>`;
  }

  fetch("/cost-data.json")
    .then((r) => r.json())
    .then((d) => {
      data = d;
      form.addEventListener("input", paint);
      form.addEventListener("submit", (e) => e.preventDefault());
      places.addEventListener("change", paint);
      paint();
    })
    .catch(() => {
      out.innerHTML = "<p>The prices didn't load. The table below shows the sums for a family of four.</p>";
    });
})();
