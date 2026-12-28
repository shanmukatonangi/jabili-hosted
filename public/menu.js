const $ = (q) => document.querySelector(q),
  $$ = (q) => [...document.querySelectorAll(q)];
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const money = (n) =>
  n == null
    ? "Ask staff"
    : "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const types = {
  v: "Vegetarian",
  n: "Non-vegetarian",
  m: "Veg & non-veg options",
  u: "",
};
const mark = (t) =>
  t === "u"
    ? ""
    : '<span class="mark ' +
      t +
      '" role="img" aria-label="' +
      types[t] +
      '"></span>';
const dlg = $("dialog"),
  panel = $("#panel"),
  nav = $("nav"),
  book = $("#book"),
  query = $("#query");
let rows = [],
  filter = "all",
  cart = [],
  groups = [],
  active = -1,
  sections = [],
  focusBefore;
function options(d) {
  return d.variants.filter(
    (v) => filter === "all" || d.type !== "m" || v.type === filter,
  );
}
function price(d) {
  const vals = options(d)
    .map((v) => v.price)
    .filter((n) => n != null);
  if (!vals.length)
    return d.description?.includes("Seasonal") ? "Seasonal" : money(d.price);
  const min = Math.min(...vals),
    max = Math.max(...vals);
  return min === max
    ? (vals.length < options(d).length ? "Full " : "") + money(min)
    : money(min) + " – " + money(max);
}
const short = (s) =>
  ({
    "Dum - Ka - Kitchen": "Dum Ka Kitchen",
    "Tandoori Appetizer": "Tandoori",
    "Our Indian Bread": "Indian Breads",
    "Selection of Pulao": "Pulao",
  })[s] || s;
// At a table, a dish with no set price has to be agreed with staff first.
const askOnly = (d) =>
  !!seat &&
  (d.variants.length ? options(d).every((v) => v.price == null) : d.price == null);
// Dish names in Telugu come from the menu; these cover its headings.
const teluguHeadings = {
  Soups: "సూప్స్",
  "Andhra Special": "ఆంధ్రా స్పెషల్",
  "Dum - Ka - Kitchen": "దమ్ కా కిచెన్",
  "Tandoori Appetizer": "తందూరి",
  "Chinese Appetizers": "చైనీస్ స్టార్టర్స్",
  "Main Course": "మెయిన్ కోర్స్",
  "Selection of Pulao": "పులావ్",
  "Fried Rice & Noodles": "ఫ్రైడ్ రైస్ & నూడుల్స్",
  "Our Indian Bread": "రోటీలు & నాన్‌లు",
  "The Accompaniments": "సైడ్ డిషెస్",
  Milkshakes: "మిల్క్‌షేక్స్",
  Desserts: "డెజర్ట్స్",
  Mocktails: "మాక్‌టెయిల్స్",
  "Ice Creams": "ఐస్‌క్రీమ్స్",
  Veg: "వెజ్",
  "Non-Veg": "నాన్-వెజ్",
  Chicken: "చికెన్",
  Mutton: "మటన్",
  Prawns: "రొయ్యలు",
  Fish: "చేపలు",
  Crab: "పీతలు",
  "Single Scoop of Premium Icecream": "ప్రీమియం ఐస్‌క్రీమ్ (సింగిల్ స్కూప్)",
  "Special Premium Icecream": "స్పెషల్ ప్రీమియం ఐస్‌క్రీమ్",
};
let telugu = false;
try {
  telugu = localStorage.getItem("jabiliNames") === "te";
} catch {}
const heading = (s) => (telugu && teluguHeadings[s]) || short(s);
const dishName = (d) => (telugu && d.te) || d.name;
let popular = [];
const tags = (d) => {
  const heat = { mild: 1, medium: 2, hot: 3, "extra hot": 3 };
  const html =
    (popular.includes(d.id) ? '<span class="tag liked">Popular</span>' : "") +
    (d.spice
      ? '<span class="tag spice"><span aria-hidden="true">' +
        "🌶".repeat(heat[d.spice.toLowerCase()] || 1) +
        "</span> " +
        esc(d.spice) +
        "</span>"
      : "");
  return html ? '<span class="tags">' + html + "</span>" : "";
};
let refs = {},
  embedded = {},
  compact = false;
try {
  compact = sessionStorage.getItem("compact") === "yes";
} catch {}
// The version changes when the photo files do, because browsers keep them for a day.
const photo = (d) =>
  d.image || embedded[d.id] || "/dishes/" + d.id + ".webp?v=2";
const hasRef = (d) => Object.hasOwn(refs, d.id) && refs[d.id] === d.name;
const hasPhoto = (d) =>
  !(d.type === "m" && filter === "n") && (d.image || hasRef(d));
function thumb(d) {
  if (!hasPhoto(d) || (d.type === "m" && filter === "n")) return "";
  return (
    '<img class="thumb" loading="lazy" decoding="async" width="90" height="76" src="' +
    photo(d) +
    '" alt="">'
  );
}
function picture(d, full = false) {
  if (!hasPhoto(d) || (d.type === "m" && filter === "n")) return "";
  const note = d.image ? "" : "AI illustration";
  return `<span class="frame"><img loading="${full ? "eager" : "lazy"}" decoding="async" src="${photo(d)}" alt="${esc(dishName(d))}">${note ? "<small>" + note + (full ? " · Serving may vary" : "") + "</small>" : ""}</span>`;
}
function gallery(matches) {
  const dishes = matches
    .filter((d) => d.available && hasPhoto(d))
    .sort((a, b) => Number(b.featured) - Number(a.featured));
  if (!dishes.length) return;
  const picks = ["J1", "J26", "J43", "J81", "J108", "J118", "J136", "J128"];
  dishes.sort(
    (a, b) =>
      (a.featured ? -1 : picks.includes(a.id) ? picks.indexOf(a.id) : 99) -
      (b.featured ? -1 : picks.includes(b.id) ? picks.indexOf(b.id) : 99),
  );
  // Once enough guests have ordered, their favourites lead the shelf.
  const rank = (d) => (popular.includes(d.id) ? popular.indexOf(d.id) : 99);
  const favourites = dishes.filter((d) => popular.includes(d.id)).length > 2;
  if (favourites) dishes.sort((a, b) => rank(a) - rank(b));
  dishes.splice(8);
  const shelf = document.createElement("aside");
  shelf.className = "shelf";
  shelf.setAttribute("aria-label", "Photo menu");
  shelf.innerHTML = `<div class="shelfTitle"><span>${favourites ? "Popular at Jabili" : "From our kitchen"}</span><button id="mode" aria-controls="plates"></button><button id="backPlate" aria-label="Previous dish">‹</button><button id="forwardPlate" aria-label="Next dish">›</button></div><div id="plates">${dishes.map((d) => `<button class="plate" data-id="${d.id}">${picture(d)}<span class="caption">${mark(d.type === "m" && filter !== "all" ? filter : d.type)}<span>${esc(dishName(d))}</span><b>${price(d)}</b></span></button>`).join("")}</div>`;
  book.prepend(shelf);
  const plates = $("#plates");
  const visibility = () => {
    book.classList.toggle("textOnly", compact);
    $("#mode").textContent = compact ? "Show photos" : "Hide photos";
    $("#mode").setAttribute("aria-expanded", String(!compact));
    plates.hidden =
      $("#backPlate").hidden =
      $("#forwardPlate").hidden =
        compact;
  };
  visibility();
  $("#mode").onclick = () => {
    compact = !compact;
    visibility();
    try {
      sessionStorage.setItem("compact", compact ? "yes" : "no");
    } catch {}
  };
  const shift = (direction) => {
    const width =
      plates.querySelector(".plate:not([hidden])")?.offsetWidth || 0;
    const max = plates.scrollWidth - plates.clientWidth;
    plates.scrollTo({
      left:
        direction > 0 && plates.scrollLeft >= max - 2
          ? 0
          : direction < 0 && plates.scrollLeft <= 2
            ? max
            : plates.scrollLeft + direction * (width + 16),
    });
  };
  $("#backPlate").onclick = () => shift(-1);
  $("#forwardPlate").onclick = () => shift(1);
}

// Search: every word must match, in any order. Spelling slips are only
// considered for longer words that match nothing as typed.
const fold = (s) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u200b-\u200d]/g, "")
    .replace(/non[\s-]*veg(etarian)?/g, "nonveg")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .replace(/(\p{L})\1+/gu, "$1")
    .trim();
const synonyms = {
  shrimp: "prawn",
  shrimps: "prawn",
  fries: "fry",
  szechuan: "schezwan",
  sichuan: "schezwan",
  parota: "paratha",
  porota: "paratha",
};
// Fewest edits (including swapped letters) turning q into the start of word.
function slips(q, word) {
  let before = [],
    prev = Array.from({ length: word.length + 1 }, (_, j) => j);
  for (let i = 1; i <= q.length; i++) {
    const now = [i];
    for (let j = 1; j <= word.length; j++) {
      now[j] = Math.min(
        prev[j] + 1,
        now[j - 1] + 1,
        prev[j - 1] + (q[i - 1] === word[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && q[i - 1] === word[j - 2] && q[i - 2] === word[j - 1])
        now[j] = Math.min(now[j], before[j - 2] + 1);
    }
    before = prev;
    prev = now;
  }
  return Math.min(...prev);
}
function find(list, term) {
  const wanted = fold(term).split(" ").filter(Boolean);
  if (!wanted.length) return { matches: list, close: false };
  const index = list.map(
    (d) =>
      new Set(
        fold(
          [
            d.name,
            d.te,
            d.category,
            d.sub,
            d.description,
            { v: "veg", n: "non-veg", m: "veg non-veg" }[d.type],
            ...options(d).map((v) => v.name),
          ].join(" "),
        ).split(" "),
      ),
  );
  const vocabulary = [...new Set(index.flatMap((words) => [...words]))];
  let close = false;
  const hits = wanted.map((typed) => {
    const w = synonyms[typed] || typed;
    const exact = vocabulary.filter(
      (v) => v.startsWith(w) || (w.length > 3 && v.includes(w)),
    );
    if (exact.length || w.length < 5) return exact;
    const similar = vocabulary.filter(
      (v) => v[0] === w[0] && slips(w, v) <= (w.length > 6 ? 2 : 1),
    );
    if (similar.length) close = true;
    return similar;
  });
  return {
    matches: list.filter((_, i) =>
      hits.every((words) => words.some((w) => index[i].has(w))),
    ),
    close,
  };
}

function render() {
  const term = query.value.trim();
  const { matches, close } = find(
    rows.filter(
      (d) =>
        filter === "all" ||
        d.type === filter ||
        (d.type === "m" && options(d).length),
    ),
    term,
  );
  groups = [...new Set(matches.map((d) => d.category))];
  nav.innerHTML = groups
    .map((g, i) => `<button data-go="${i}">${esc(heading(g))}</button>`)
    .join("");
  active = -1;
  book.innerHTML =
    groups
      .map((g, i) => {
        let last = "",
          html = "",
          words = esc(telugu ? heading(g) : g).split(" "),
          end = words.pop();
        for (const d of matches.filter((d) => d.category === g)) {
          if (last !== d.sub) {
            if (last) html += "</div>";
            last = d.sub;
            if (last)
              html += '<div class="subgroup"><h3>' + esc(heading(last)) + "</h3>";
          }
          const opts = options(d),
            desc = d.description || opts.map((v) => v.name).join(" · ");
          html += `<article class="${d.featured ? "feature" : ""}"><button class="dish" data-id="${d.id}">${thumb(d)}${mark(d.type === "m" && filter !== "all" ? filter : d.type)}<span class="details">${d.featured ? "<small>✦ &nbsp; Jabili Special</small>" : ""}${telugu && d.te ? '<span class="teName" lang="te">' + esc(d.te) + '</span><span class="enName">' + esc(d.name) + "</span>" : esc(d.name)}${desc ? "<em>" + esc(desc) + "</em>" : ""}${tags(d)}</span><span class="cost">${d.available ? price(d) : "Unavailable"}</span></button>${d.available && !askOnly(d) ? '<button class="plus" aria-label="Add ' + esc(d.name) + ' to selection" data-add="' + d.id + '"><span>+</span></button>' : ""}</article>`;
        }
        if (last) html += "</div>";
        return `<section><div class="chapter caps">Menu &nbsp; / &nbsp; ${String(i + 1).padStart(2, "0")}</div><h2>${words.join(" ")} <i>${end}</i></h2><div class="columns">${html}</div></section>`;
      })
      .join("") ||
    '<div class="empty">No dishes found.<br><button class="primary" id="reset">Clear filters</button></div>';
  sections = $$("section");
  if (!term) gallery(matches);
  const overview = document.createElement("div");
  overview.className = "menu-overview";
  overview.innerHTML = `<div><span class="eyebrow">Find your favourite</span><h2>${term ? (close && matches.length ? "Close matches" : "Search results") : "Our menu"}</h2><p>${matches.length} ${matches.length === 1 ? "dish" : "dishes"} · ${groups.length} ${groups.length === 1 ? "category" : "categories"}</p></div><label class="category-jump">Browse a category<select aria-label="Jump to category"><option value="">Choose a category</option>${groups.map((g, i) => `<option value="${i}">${esc(heading(g))} (${matches.filter(d => d.category === g).length})</option>`).join("")}</select></label>`;
  overview.querySelector("select").onchange = (e) => { if (e.target.value !== "") jump(Number(e.target.value)); };
  book.prepend(overview);
  update();
  sync();
}
function sync() {
  const y = $(".sticky").offsetHeight + 18;
  let i = sections.findLastIndex((s) => s.getBoundingClientRect().top <= y);
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2)
    i = sections.length - 1;
  i = Math.max(i, 0);
  if (active === i || !sections.length) return;
  active = i;
  nav.querySelector("[aria-current]")?.removeAttribute("aria-current");
  const tab = nav.children[i];
  tab.setAttribute("aria-current", "true");
  nav.scrollLeft = tab.offsetLeft - (nav.clientWidth - tab.offsetWidth) / 2;
}
addEventListener("scroll", sync, { passive: true });
function jump(i) {
  if (dlg.open) dlg.close();
  if (sections[i])
    scrollTo(
      0,
      scrollY +
        sections[i].getBoundingClientRect().top -
        $(".sticky").offsetHeight,
    );
}
function search() {
  render();
  if (
    scrollY > $(".sticky").offsetTop ||
    $(".sticky").getBoundingClientRect().top <= 1
  )
    scrollTo(0, $("header").offsetHeight + $(".bar").offsetHeight);
}
query.oninput = search;
$("#prev").onclick = () => nav.scrollBy(-nav.clientWidth * 0.72, 0);
$("#next").onclick = () => nav.scrollBy(nav.clientWidth * 0.72, 0);
function show(title, html) {
  if (!dlg.open) focusBefore = document.activeElement;
  panel.innerHTML = '<h2 id="title">' + esc(title) + "</h2>" + html;
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
$("#close").onclick = () => dlg.close();
dlg.onclose = () => focusBefore?.focus({ preventScroll: true });
dlg.onclick = (e) => {
  if (
    e.target === dlg &&
    (e.clientY < dlg.getBoundingClientRect().top ||
      e.clientX < dlg.getBoundingClientRect().left ||
      e.clientX > dlg.getBoundingClientRect().right)
  )
    dlg.close();
};
let start;
dlg.ontouchstart = (e) =>
  (start = dlg.scrollTop === 0 ? e.touches[0].clientY : null);
dlg.ontouchend = (e) => {
  if (start != null && e.changedTouches[0].clientY - start > 95) dlg.close();
};
$(".hero-link").onclick = (e) => {
  e.preventDefault();
  scrollTo({
    top:
      scrollY + book.getBoundingClientRect().top - $(".sticky").offsetHeight,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });
};
$("#index").onclick = () =>
  show(
    "Menu index",
    groups
      .map(
        (g, i) =>
          `<button class="line" data-go="${i}">${esc(telugu ? heading(g) : g)}<span>↗</span></button>`,
      )
      .join("") || "Clear your search to see categories.",
  );
function detail(d) {
  const opts = options(d),
    first = Math.max(
      opts.findIndex((v) => v.price != null),
      0,
    ),
    priced = opts.some((v) => v.price != null),
    unlisted = [
      !d.spice && d.type !== "u" && "spice level",
      !d.allergens && "allergens",
    ].filter(Boolean);
  show(
    dishName(d),
    `${picture(d, true)}<p>${mark(d.type)} ${types[d.type]} · ${esc(d.category)} ${esc(d.sub)}</p>
${tags(d)}
${[telugu ? d.te && d.name : d.te, d.description, d.allergens && "Allergens: " + d.allergens, unlisted.length && "Please ask our staff about " + unlisted.join(" and ") + "."]
  .filter(Boolean)
  .map((v) => "<p>" + esc(v) + "</p>")
  .join("")}
${opts.length ? opts.map((v, i) => `<label class="line${priced && v.price == null ? " unpriced" : ""}"><input type="radio" name="choice" value="${i}" ${i === first ? "checked" : ""} ${priced && v.price == null ? "disabled" : ""}>${esc(v.name)}<strong>${money(v.price)}</strong></label>`).join("") : "<h3>" + price(d) + "</h3>"}
${!d.available ? "<p>Temporarily unavailable</p>" : askOnly(d) ? "<p>Please ask our staff for today’s price and to order this dish.</p>" : '<button class="primary" id="choose">Add to order</button>'}`,
  );
  // Small originals are shown at their own size rather than stretched.
  const img = $("#panel .frame img");
  if (img) {
    const fit = () =>
      img.parentElement.classList.toggle(
        "small",
        img.naturalWidth > 0 && img.naturalWidth < 250,
      );
    img.complete ? fit() : (img.onload = fit);
  }
  if ($("#choose"))
    $("#choose").onclick = () => {
      add(d, opts[$("input[name=choice]:checked")?.value]);
      dlg.close();
    };
}
function add(d, v) {
  if (pending) return;
  let c = cart.find((c) => c.id === d.id && c.option === (v?.name || ""));
  if (c) c.qty = Math.min(99, c.qty + 1);
  else cart.push({ id: d.id, option: v?.name || "", qty: 1 });
  update();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
    $("#dock").animate(
      [
        { transform: "translateY(5px)" },
        { transform: "translateY(-3px)" },
        { transform: "translateY(0)" },
      ],
      { duration: 240 },
    );
}
let seat,
  notes = "",
  sending = false,
  historyList = [],
  pending = null;
const token = new URLSearchParams(location.search).get("t") || "";
const scope = "jabili-" + token;
// Guests who scanned a table code get a shorter header on phones.
if (token) document.documentElement.classList.add("scanned");
function remember() {
  try {
    sessionStorage.setItem(
      scope,
      JSON.stringify({ cart, notes, historyList, pending }),
    );
  } catch {}
}
let intakeOpen = true;
const visitText = (data) =>
  "Table " +
  seat +
  (!data.open
    ? " · Orders paused"
    : data.preview
      ? " · Trial service"
      : " · Dine in");
const needsStaff = () =>
  snapshot().some((c) => c.price == null || c.estimated);
const submitText = () =>
  intakeOpen
    ? "Place order · Table " + seat
    : "Orders paused · Please ask staff";
function syncSubmit() {
  const b = $("#submitOrder");
  if (!b) return;
  b.disabled = needsStaff() || !intakeOpen;
  b.textContent = submitText();
}
function restore(data) {
  intakeOpen = data.open !== false;
  seat = data.seat || 0;
  try {
    const saved = JSON.parse(sessionStorage.getItem(scope) || "{}");
    cart = Array.isArray(saved.cart) ? saved.cart : [];
    notes = typeof saved.notes === "string" ? saved.notes : "";
    historyList = Array.isArray(saved.historyList) ? saved.historyList : [];
    pending = saved.pending || null;
  } catch {}
  if (seat) {
    document.body.classList.add("dining");
    $("#welcome").textContent = "Table " + seat;
    $("#list").innerHTML = 'Order <b id="count">0</b>';
    $("#visit").hidden = false;
    $("#visit").textContent = visitText(data);
    statusBar();
    $("#callStaff").hidden = false;
    askStaff("/calls").catch(() => {});
    poll();
    setInterval(poll, 2500);
  } else if (data.preview) {
    $("#visit").hidden = false;
    $("#visit").textContent = "Menu preview · Ordering opens after manager review";
  } else if (token) {
    $("#visit").hidden = false;
    $("#visit").textContent =
      "Invalid table code · Scan the code on your table again";
  }
}
function snapshot() {
  return cart.map((c) => {
    const d = rows.find((d) => d.id === c.id);
    const price = c.option
      ? d.variants.find((v) => v.name === c.option).price
      : d.price;
    return {
      ...c,
      name: d.name,
      te: d.te,
      price,
      sub: d.sub,
      category: d.category,
      estimated:
        /estimated/i.test(d.description || "") &&
        (!c.option || c.option === "Half"),
    };
  });
}
const sum = (items) =>
  items.reduce((s, c) => s + Math.round(c.price * 100) * c.qty, 0) / 100;
function lineName(c) {
  return (
    esc(dishName(c)) +
    (c.option ? " · " + esc(c.option) : "") +
    (c.sub && ["Milkshakes", "Ice Creams"].includes(c.category)
      ? " · " + esc(c.sub)
      : c.category === "Milkshakes"
        ? " · Milkshake"
        : "")
  );
}
async function post(path, data) {
  const ctrl = new AbortController(),
    timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "X-Menu": "1", "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: ctrl.signal,
    });
    const result = await response.json();
    if (!response.ok) {
      const e = Error(result.error || "Unable to confirm the order");
      e.code = response.status;
      throw e;
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
}
function update() {
  const count = cart.reduce((a, c) => a + c.qty, 0);
  $("#count").textContent = count;
  const dock = $("#dock");
  dock.hidden = !count && !pending;
  const items = snapshot();
  const label = items.some((i) => i.price == null || i.estimated)
    ? "Review"
    : money(sum(items));
  dock.innerHTML = pending
    ? "Check pending order →"
    : "<span>" +
      count +
      (count === 1 ? " item" : " items") +
      " · " +
      label +
      "</span><span>" +
      (seat ? "Review order" : "My Selection") +
      " &nbsp; →</span>";
  document.body.classList.toggle("shortlisted", !dock.hidden);
  remember();
  for (const b of $$("[data-add]")) {
    const n = cart
      .filter((c) => c.id === b.dataset.add)
      .reduce((a, c) => a + c.qty, 0);
    b.firstChild.textContent = n || "+";
    b.classList.toggle("picked", !!n);
  }
}
function selection() {
  if (pending) {
    pendingView();
    return;
  }
  const items = snapshot();
  const blocked = items.filter((c) => c.price == null || c.estimated);
  const lines = items
    .map(
      (c, i) =>
        `<div class="line"><span>${lineName(c)}<br><small>${money(c.price == null ? null : c.price * c.qty)}</small></span><button aria-label="Remove one" data-minus="${i}">−</button>${c.qty}<button aria-label="Add one" data-more="${i}">+</button></div>`,
    )
    .join("");
  show(
    seat ? "Order for table " + seat : "My Selection",
    items.length
      ? `
 ${lines}
 <h3>Estimated subtotal &nbsp; ${money(sum(items))}</h3>
 ${blocked.length ? "<p>Ask staff for the final price of " + blocked.map(lineName).join(", ") + ". Remove these items to send the rest.</p>" : ""}
 ${
   seat
     ? `<label class="memo">Note for the kitchen (optional)<textarea id="note" maxlength="180" rows="2" placeholder="Any requests?">${esc(notes)}</textarea></label><small>Pay at the restaurant. Tell staff directly about any allergies.</small>
 <button class="primary" id="submitOrder" ${blocked.length || !intakeOpen ? "disabled" : ""}>${submitText()}</button>`
     : "<p>Scan your table code to order, or show this list to staff.</p>"
 }
 <button id="clear">Clear selection</button>`
      : "<p>Your list is empty. Tap + beside a dish to add it.</p>",
  );
  if ($("#note"))
    $("#note").oninput = (e) => {
      notes = e.target.value;
      remember();
    };
  if ($("#submitOrder"))
    $("#submitOrder").onclick = () => {
      if (sending || pending) return;
      const receipt = Array.from(
        crypto.getRandomValues(new Uint8Array(24)),
        (b) => b.toString(16).padStart(2, "0"),
      ).join("");
      pending = { receipt, items, token, note: notes };
      remember();
      sendTicket();
    };
}
function pendingView() {
  show(
    "Table " + seat,
    `<p role="status">${sending ? "Sending your order…" : "The kitchen has not confirmed this order yet. Retry to check the same ticket."}</p>
 ${pending.items.map((c) => "<p>" + c.qty + " × " + lineName(c) + "</p>").join("")}
 <button class="primary" id="retry" ${sending ? "disabled" : ""}>Check or retry</button>`,
  );
  $("#retry").onclick = sendTicket;
}
async function sendTicket() {
  if (!pending || sending) return;
  sending = true;
  pendingView();
  try {
    const t = await post("/order", pending);
    historyList.unshift({ ...t, receipt: pending.receipt });
    pending = null;
    cart = [];
    notes = "";
    update();
    statusBar();
    showOrders();
  } catch (e) {
    if (e.code >= 400 && e.code < 500) {
      pending = null;
      remember();
      selection();
      panel.prepend(
        Object.assign(document.createElement("p"), {
          className: "warn",
          textContent: e.message,
        }),
      );
    } else {
      sending = false;
      pendingView();
      update();
    }
  } finally {
    sending = false;
  }
}
const labelFor = {
  New: "Sent to kitchen",
  Preparing: "Cooking",
  Ready: "Ready to serve",
  Served: "Served",
  Declined: "Declined · please speak to staff",
};
const activeTicket = (t) => !["Declined", "Served"].includes(t.state);
function statusBar() {
  const b = $("#tracker");
  b.hidden = !historyList.length;
  if (b.hidden) return;
  const t = historyList.find(activeTicket) || historyList[0];
  b.textContent =
    "#" + t.id + " · " + ({ New: "Sent", Ready: "Ready" }[t.state] || labelFor[t.state]) + "  ↗";
}
function showOrders() {
  show(
    "Table " + seat + " · Orders",
    '<div id="tickets"></div><button id="backMenu" class="primary">Back to menu</button>',
  );
  $("#backMenu").onclick = () => dlg.close();
  drawHistory();
}
function drawHistory() {
  if (!$("#tickets")) return;
  $("#tickets").innerHTML = historyList
    .map(
      (t) =>
        `<div class="receipt"><strong>#${t.id} · ${labelFor[t.state]}</strong>${t.items.map((i) => "<div>" + i.qty + " × " + lineName(i) + "</div>").join("")}<small>${esc(t.note)}</small><b>${money(t.total)}</b></div>`,
    )
    .join("");
}
// Waiter and bill requests
let calls = [],
  callProblem = "",
  staffClock = 0;
const isWaiting = (kind) => calls.some((c) => c.kind === kind && !c.done);
const justAnswered = () =>
  calls.some((c) => c.done > Date.now() + staffClock - 90000);
async function askStaff(path, kind) {
  const result = await post(path, { token, kind });
  staffClock = result.now - Date.now();
  calls = result.calls;
  drawCalls();
}
function drawCalls() {
  const text = isWaiting("Bill")
    ? "Bill requested"
    : isWaiting("Waiter")
      ? "Waiter called"
      : justAnswered()
        ? "Staff on the way"
        : "Call staff";
  if ($("#callStaff").textContent !== text) $("#callStaff").textContent = text;
  if (!$("#callSheet")) return;
  for (const b of $$("#callSheet [data-call]")) {
    const kind = b.dataset.call,
      waiting = isWaiting(kind);
    b.disabled = waiting;
    b.textContent =
      kind === "Bill"
        ? waiting
          ? "Bill requested"
          : "Request the bill"
        : waiting
          ? "Waiter called"
          : "Call a waiter";
  }
  $("#callNote").textContent = callProblem
    ? callProblem
    : isWaiting("Bill") || isWaiting("Waiter")
      ? "Our staff can see your request. Please stay at your table."
      : justAnswered()
        ? "A member of staff is on the way."
        : "";
}
function serviceSheet() {
  callProblem = "";
  const mine = historyList.filter((t) => t.state !== "Declined");
  show(
    "How can we help?",
    `<div id="callSheet"><button class="primary" data-call="Waiter"></button><button class="primary second" data-call="Bill"></button>
 <p id="callNote" role="status"></p>${mine.length ? "<p>Ordered from this phone: " + mine.length + (mine.length === 1 ? " order" : " orders") + " · " + money(sum(mine.map((t) => ({ price: t.total, qty: 1 })))) + "<br><small>Your final bill comes from our staff and may include other orders from your table.</small></p>" : ""}</div>`,
  );
  drawCalls();
  for (const b of $$("#callSheet [data-call]"))
    b.onclick = async () => {
      b.disabled = true;
      callProblem = "";
      try {
        await askStaff("/call", b.dataset.call);
      } catch (e) {
        callProblem = e.code
          ? e.message
          : "We could not reach our staff screen. Please ask in person.";
        drawCalls();
      }
    };
}
$("#callStaff").onclick = serviceSheet;

let checking = false;
async function poll() {
  if (checking || document.hidden) return;
  checking = true;
  try {
    if (calls.some((c) => !c.done) || justAnswered()) await askStaff("/calls");
    else drawCalls();
    await Promise.all(
      historyList.filter(activeTicket).map(async (t) => {
        const fresh = await post("/track", { token, receipt: t.receipt });
        if (fresh.state !== t.state) {
          Object.assign(t, fresh);
          remember();
          drawHistory();
        }
      }),
    );
    statusBar();
  } catch {
    $("#tracker").textContent = "Reconnecting · View last update";
  } finally {
    checking = false;
  }
}
$("#lang").onclick = () => {
  telugu = !telugu;
  try {
    localStorage.setItem("jabiliNames", telugu ? "te" : "en");
  } catch {}
  const at = active,
    inMenu = scrollY > book.offsetTop - $(".sticky").offsetHeight;
  showLanguage();
  render();
  if (inMenu) jump(at);
};
function showLanguage() {
  const b = $("#lang");
  b.textContent = telugu ? "English" : "తెలుగు";
  b.lang = telugu ? "en" : "te";
  b.setAttribute(
    "aria-label",
    telugu ? "Show dish names in English" : "Show dish names in Telugu",
  );
}
showLanguage();
$("#tracker").onclick = showOrders;
$("#list").onclick = $("#dock").onclick = selection;

document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const { go, id, add: plus, filter: f, more, minus } = b.dataset;
  if (go != null) jump(+go);
  if (f || b.id === "reset") {
    filter = f || "all";
    if (!f) query.value = "";
    $$("[data-filter]").forEach((x) =>
      x.setAttribute("aria-pressed", x.dataset.filter === filter),
    );
    search();
  }
  if (id || plus) {
    if (pending) return pendingView();
    const d = rows.find((d) => d.id === (id || plus));
    if (plus && !d.variants.length) add(d);
    else detail(d);
  }
  if (more != null || minus != null || b.id === "clear") {
    if (b.id === "clear") {
      cart = [];
      notes = "";
    } else {
      const c = cart[more ?? minus];
      c.qty = Math.min(99, c.qty + (more != null ? 1 : -1));
      cart = cart.filter((c) => c.qty);
    }
    update();
    selection();
  }
});
document.addEventListener(
  "error",
  (e) => {
    if (e.target.tagName === "IMG") {
      const wrapper = e.target.closest(".frame");
      (wrapper?.closest(".plate") || wrapper || e.target).hidden = true;
    }
  },
  true,
);
fetch("/menu" + location.search)
  .then((r) => r.json())
  .then((data) => {
    if (data.version && !new URLSearchParams(location.search).has("preview")) {
      let checkingMenu = false;
      async function checkMenu() {
        if (
          document.hidden ||
          checkingMenu ||
          pending ||
          sending ||
          (dlg.open && $("#tickets"))
        )
          return;
        checkingMenu = true;
        try {
          const r = await fetch("/changes");
          if (!r.ok || (await r.json()).version === data.version) return;
          const fresh = await (await fetch("/menu" + location.search)).json();
          if (!fresh.rows || pending || sending || (dlg.open && $("#tickets")))
            return;
          intakeOpen = fresh.open !== false;
          data.version = fresh.version;
          if (seat) $("#visit").textContent = visitText(fresh);
          if (JSON.stringify(fresh.rows) === JSON.stringify(rows)) {
            // Only ordering was paused or resumed: leave the guest where they are.
            syncSubmit();
            return;
          }
          const lost = cart.filter(
            (c) =>
              !fresh.rows.some(
                (d) =>
                  d.id === c.id &&
                  d.available &&
                  (!d.variants.length
                    ? !c.option
                    : d.variants.some((v) => v.name === c.option)),
              ),
          );
          const names = lost
            .map((c) => rows.find((d) => d.id === c.id)?.name)
            .join(", ");
          cart = cart.filter((c) => !lost.includes(c));
          rows = fresh.rows;
          refs = fresh.references;
          popular = fresh.popular || [];
          const review = dlg.open;
          if (review) dlg.close();
          render();
          if (!rows.length)
            book.innerHTML =
              '<p class="empty">Please ask staff about today’s menu.</p>';
          if (review || lost.length)
            show(
              "Menu updated",
              "<p>" +
                (lost.length
                  ? esc(names) +
                    " removed from your selection because it is unavailable."
                  : "Please review the latest menu before sending.") +
                "</p><button class='primary' id='reviewNew'>" +
                (cart.length ? "Review selection" : "Back to menu") +
                "</button>",
            );
          if ($("#reviewNew"))
            $("#reviewNew").onclick = () =>
              cart.length ? selection() : dlg.close();
        } catch {
        } finally {
          checkingMenu = false;
        }
      }
      setInterval(checkMenu, 12000);
      document.addEventListener("visibilitychange", checkMenu);
      window.addEventListener("online", checkMenu);
    }
    rows = data.rows;
    restore(data);
    refs = data.references || {};
    popular = data.popular || [];
    embedded = data.embedded || {};
    cart = cart.filter(
      (c) =>
        c &&
        Number.isInteger(c.qty) &&
        c.qty > 0 &&
        c.qty <= 99 &&
        rows.some(
          (d) =>
            d.available &&
            d.id === c.id &&
            (d.variants.length
              ? d.variants.some((v) => v.name === c.option)
              : !c.option),
        ),
    );
    if (!rows.length) {
      update();
      book.innerHTML =
        '<p class="empty">The menu is being prepared. Please ask our staff.</p>';
      return;
    }
    if (data.preview)
      $("#status").textContent = "Menu preview · Awaiting review";
    render();
  })
  .catch(
    () =>
      (book.innerHTML =
        '<p class="empty">Menu could not load. <a href="">Try again</a></p>'),
  );
