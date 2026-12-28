const $ = (id) => document.getElementById(id),
  el = (tag, text) => {
    let e = document.createElement(tag);
    e.textContent = text;
    return e;
  };
let rows = [],
  rev,
  origin,
  links,
  dirty = false,
  editing,
  local,
  published;
const msg = (t) => ($("message").textContent = t);
const cat = $("category"),
  find = $("find");
const cats = () => [...new Set(rows.map((d) => d.category))];
const blank = () => ({
  id: crypto.randomUUID(),
  category: cat.value,
  name: "",
  sub: "",
  type: "u",
  price: null,
  description: "",
  variants: [],
  available: true,
  featured: false,
});
async function api(url, data) {
  let r = await fetch(
    url,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "X-Menu": "1" },
          body: data instanceof Blob ? data : JSON.stringify(data),
        },
  );
  let value = await r.json();
  if (!r.ok) throw Error(value.error || "Could not complete request");
  return value;
}
window.onunhandledrejection = (e) => {
  msg(e.reason.message);
  if ($("edit").closest("dialog").open) $("err").textContent = e.reason.message;
};
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
};
async function load() {
  try {
    ({ rows, rev, origin, links, local, published } = await api("/draft"));
    $("studio").hidden = $("out").hidden = false;
    $("signin").hidden = true;
    $("warning").textContent = local
      ? "Test on the restaurant Wi-Fi and reserve this computer’s IP before printing."
      : "Print after confirming the live menu on a phone.";
    refresh();
    qr();
    msg("");
  } catch (err) {
    $("signin").hidden = false;
    if (err.message !== "Sign in to continue") msg(err.message);
  }
}
$("signin").onsubmit = async (e) => {
  e.preventDefault();
  await api("/login", { password: $("password").value });
  $("password").value = "";
  await load();
};
$("out").onclick = async () => {
  if (dirty && !confirm("Discard unsaved changes?")) return;
  dirty = false;
  await api("/logout", {});
  location.reload();
};
function refresh(selected = cat.value) {
  cat.replaceChildren();
  $("cats").replaceChildren();
  for (const c of cats()) {
    cat.add(new Option(c, c));
    $("cats").append(new Option(c, c));
  }
  if (cats().includes(selected)) cat.value = selected;
  $("state").textContent =
    rows.length +
    " dishes · " +
    cats().length +
    " categories · " +
    (dirty
      ? "Unsaved changes"
      : published
        ? "Published menu exists"
        : "Awaiting first review");
  render();
}
function render() {
  const items = $("items");
  items.replaceChildren();
  const visible = rows.filter((d) =>
    find.value
      ? d.name.toLowerCase().includes(find.value.toLowerCase())
      : d.category === cat.value,
  );
  $("summary").textContent = visible.length + " dishes · Select a row to edit";
  for (const d of visible) {
    let b = el(
      "button",
      (d.description?.toLowerCase().includes("estimated")
        ? "Estimate · "
        : "") +
        (d.featured ? "✦ " : "") +
        d.name +
        (d.sub ? " · " + d.sub : ""),
    );
    const values = d.variants.length
      ? d.variants.map((v) => v.price)
      : [d.price];
    b.append(
      el(
        "span",
        d.available
          ? [...new Set(values)]
              .map((n) => (n == null ? "Ask staff" : "₹" + n))
              .join(" / ")
          : "Unavailable",
      ),
    );
    b.onclick = () => edit(d);
    items.append(b);
  }
}
// One-screen form for Telugu names, spice and allergens.
function drawLabels() {
  const pick = $("labelCategory"),
    keep = pick.value || cat.value;
  pick.replaceChildren(...cats().map((c) => new Option(c, c)));
  if (cats().includes(keep)) pick.value = keep;
  const count = () => {
    const n = (k) => rows.filter((d) => d[k]).length;
    $("labelProgress").textContent =
      `Filled in: Telugu ${n("te")}, spice ${n("spice")}, allergens ${n("allergens")} of ${rows.length} dishes`;
  };
  count();
  $("labelList").replaceChildren(
    ...rows
      .filter((d) => d.category === pick.value)
      .map((d) => {
        const line = el("div", ""),
          te = el("input", ""),
          spice = $("spice").cloneNode(true),
          allergens = el("input", "");
        spice.removeAttribute("id");
        te.lang = "te";
        te.placeholder = "Telugu name";
        allergens.placeholder = "Allergens, e.g. Milk, Nuts";
        for (const [key, input] of Object.entries({ te, spice, allergens })) {
          const value = d[key] || "";
          if (key === "spice" && value && ![...spice.options].some((o) => o.value === value))
            spice.add(new Option(value, value));
          input.value = value;
          input.setAttribute(
            "aria-label",
            { te: "Telugu name", spice: "Spice level", allergens: "Allergens" }[key] + " for " + d.name,
          );
          input.onchange = () => {
            const dish = rows.find((x) => x.id === d.id);
            if (!dish) return;
            dish[key] = input.value.trim();
            changed(cat.value);
            count();
          };
        }
        line.append(el("b", d.name + (d.sub ? " · " + d.sub : "")), te, spice, allergens);
        return line;
      }),
  );
}
$("labels").ontoggle = () => $("labels").open && drawLabels();
$("labelCategory").onchange = drawLabels;
cat.onchange = () => {
  find.value = "";
  render();
};
find.oninput = render;
function changed(c) {
  dirty = true;
  refresh(c);
  msg("Changes in memory. Save draft to keep them.");
}
function move(delta) {
  const order = cats(),
    i = cat.selectedIndex,
    j = i + delta;
  if (!order[j]) return;
  [order[i], order[j]] = [order[j], order[i]];
  rows.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  changed(cat.value);
}
$("up").onclick = () => move(-1);
$("down").onclick = () => move(1);
$("rename").onclick = () => {
  const name = prompt("New category name", cat.value)?.trim();
  if (name && !cats().includes(name)) {
    rows
      .filter((d) => d.category === cat.value)
      .forEach((d) => (d.category = name));
    changed(name);
  }
};
$("new").onclick = () => {
  const name = prompt("Name your category and add its first dish")?.trim();
  if (name) edit({ ...blank(), category: name });
};
$("add").onclick = () => edit(blank());
const fields = [
  "name",
  "sub",
  "te",
  "description",
  "type",
  "price",
  "spice",
  "allergens",
];
const dlg = document.querySelector("dialog");
$("png").addEventListener("click", async e => {
  e.preventDefault();
  try {
    const response = await fetch($("svg").href);
    if (!response.ok) throw Error("Sign in as manager before downloading codes.");
    const svg = await response.blob();
    const svgUrl = URL.createObjectURL(svg);
    const image = new Image(); image.src = svgUrl;
    await image.decode();
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 900;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white"; ctx.fillRect(0, 0, 900, 900);
      ctx.drawImage(image, 0, 0, 900, 900);
      const png = await new Promise(ok => canvas.toBlob(ok, "image/png"));
      const a = document.createElement("a");
      a.href = URL.createObjectURL(png); a.download = "Jabili-Table-" + ($("table").value || "Browse") + ".png";
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    } finally { URL.revokeObjectURL(svgUrl); }
  } catch (error) { msg(error.message); }
});
function edit(d) {
  editing = d;
  $("edit").reset();
  $("err").textContent = "";
  if (d.spice && ![...$("spice").options].some((o) => o.value === d.spice))
    $("spice").add(new Option(d.spice, d.spice));
  for (const k of fields) $(k).value = d[k] ?? "";
  $("cat").value = d.category;
  const group = rows.filter((x) => x.category === d.category);
  $("position").value = group.includes(d)
    ? group.indexOf(d) + 1
    : group.length + 1;
  $("delete").hidden = !rows.includes(d);
  $("featured").checked = d.featured;
  $("available").checked = d.available;
  $("variants").value = d.variants
    .map((v) => [v.name, v.price ?? "", v.type].join(" | "))
    .join("\n");
  dlg.showModal();
  dlg.scrollTop = 0;
}
$("cancel").onclick = () => dlg.close();
$("delete").onclick = () => {
  if (confirm("Delete " + editing.name + " from the draft?")) {
    rows = rows.filter((d) => d !== editing);
    dlg.close();
    changed(cat.value);
  }
};
$("edit").onsubmit = async (e) => {
  e.preventDefault();
  const d = { ...editing };
  for (const k of fields) d[k] = $(k).value.trim();
  d.category = $("cat").value.trim();
  d.price = d.price ? Number(d.price) : null;
  d.available = $("available").checked;
  d.featured = $("featured").checked;
  d.variants = $("variants")
    .value.split("\n")
    .filter((s) => s.trim())
    .map((s) => {
      const [name, price, type] = s.split("|").map((x) => x.trim());
      if (
        (price && !(Number(price) > 0)) ||
        !["u", "n", "v"].includes(type || d.type)
      )
        throw Error("Check option price and type (u, v or n)");
      return {
        name,
        price: price ? Number(price) : null,
        type: type || d.type,
      };
    });
  if ($("remove").checked) delete d.image;
  if ($("photo").files.length)
    d.image = (await api("/upload", await webpPhoto($("photo").files[0]))).image;
  const order = [...new Set([...cats(), d.category])];
  rows = rows.filter((x) => x !== editing);
  const group = rows.filter((x) => x.category === d.category);
  group.splice(Math.max(0, Number($("position").value) - 1), 0, d);
  rows = order.flatMap((c) =>
    c === d.category ? group : rows.filter((x) => x.category === c),
  );
  dlg.close();
  find.value = "";
  changed(d.category);
};
$("save").onclick = async () => {
  const snapshot = JSON.stringify(rows);
  rev = (await api("/save", { rows, rev })).rev;
  dirty = JSON.stringify(rows) !== snapshot;
  refresh();
  msg(dirty ? "More edits to save" : "Draft saved. Preview before publishing.");
};
$("publish").onclick = async () => {
  if (dirty) return msg("Save and preview your draft first.");
  const unknown = rows.filter((d) =>
    d.variants.length
      ? d.variants.some((v) => v.price == null)
      : d.price == null,
  );
  if (
    !confirm(
      "Have you verified all " +
        rows.length +
        " dishes, prices, choices and food types against the source?\n\nAsk staff for pricing — " +
        unknown.map((d) => d.name).join(", ") +
        "\nEstimated prices — " +
        rows
          .filter((d) => d.description?.toLowerCase().includes("estimated"))
          .map((d) => d.name)
          .join(", ") +
        "\n\nPublish the saved draft to guests?",
    )
  )
    return;
  rev = (await api("/publish", { rows, rev, confirmed: true })).rev;
  published = true;
  refresh();
  msg("Menu published. The QR address is unchanged.");
};
$("export").onclick = () => {
  const a = el("a", "");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" }),
  );
  a.download = "Jabili-menu.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
function qr() {
  const t = $("table").value;
  if (t && !/^(10|[1-9])$/.test(t)) return;
  $("table").value = t;
  const q = t ? "?table=" + t : "";
  $("fallback").textContent = t ? links[+t - 1] : origin + "/";
  $("label").textContent = t ? "Table " + t : "";
  $("qr").src = $("svg").href = "/qr.svg" + q;
  $("png").href = "/qr.png" + q;
}
async function webpPhoto(file) {
  if (file.size > 10000000) throw Error("Select a photo under 10 MB");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(ok => canvas.toBlob(ok, "image/webp", .84));
    if (!blob || blob.type !== "image/webp") throw Error("This browser cannot prepare WebP photos. Try Chrome.");
    return blob;
  } finally { bitmap.close(); }
}
$("table").oninput = qr;
const style = el("style", "");
document.head.append(style);
document.querySelectorAll("[data-paper]").forEach(
  (b) =>
    (b.onclick = async () => {
      await $("qr").decode();
      style.textContent =
        "@page{size:" +
        (b.dataset.paper === "A6" ? "105mm 148mm" : "148mm 210mm") +
        ";margin:0}";
      document.body.append($("stand"));
      window.print();
    }),
);
window.onafterprint = () => $("slot").append($("stand"));
function csv(text) {
  let a = [],
    row = [],
    quoted = false,
    s = "";
  for (let i = 0; i < text.length; i++) {
    let c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        s += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      row.push(s.trim());
      s = "";
      if (c === "\n") {
        a.push(row);
        row = [];
      }
    } else s += c;
  }
  if (s || row.length) a.push([...row, s.trim()]);
  return a;
}
function sheet(a) {
  let keys = a.shift().map((k) => String(k).trim().toLowerCase());
  return a
    .filter((r) => r.some((x) => x != null && x !== ""))
    .map((row) => Object.fromEntries(keys.map((k, i) => [k, row[i] ?? ""])));
}
function normalize(a) {
  if (!Array.isArray(a) || !a.length) throw Error("No menu rows found");
  return a.map((raw) => {
    const d = {
      ...blank(),
      ...raw,
      category: raw.category?.trim(),
      name: raw.name?.trim(),
    };
    if (!d.category || !d.name)
      throw Error("Every row needs a category and name");
    d.type =
      { veg: "v", "non-veg": "n", mixed: "m" }[d.type?.toLowerCase()] ||
      d.type ||
      "u";
    d.price =
      d.price == null || d.price === ""
        ? null
        : Number(String(d.price).replace(/[₹,]/g, ""));
    if (d.price !== null && !(d.price > 0))
      throw Error("Check price for " + d.name);
    for (const k of ["available", "featured"])
      d[k] = ["1", "true", "yes"].includes(String(d[k]).toLowerCase());
    if (typeof d.variants === "string")
      d.variants = JSON.parse(d.variants || "[]");
    if (
      !Array.isArray(d.variants) ||
      d.variants.some((v) => !v || typeof v.name !== "string")
    )
      throw Error("Check variants");
    return d;
  });
}
function review(a) {
  $("data").value = JSON.stringify(a, null, 2);
  $("review").hidden = false;
  msg("Check " + a.length + " rows. The draft has not changed.");
}
async function ocr(file) {
  return (await api("/ocr", file)).text;
}
$("import").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $("review").hidden = $("assisted").hidden = true;
  $("source").replaceChildren();
  $("lines").value = "";
  $("group").value = cat.value;
  if (f.size > 10000000) throw Error("Select a file under 10 MB");
  msg("Reading menu…");
  const ext = f.name.split(".").pop().toLowerCase();
  if (ext === "json") return review(JSON.parse(await f.text()));
  if (ext === "csv") return review(sheet(csv(await f.text())));
  if (ext === "xlsx") {
    if (!window.ExcelJS)
      await new Promise((ok, fail) => {
        let s = el("script", "");
        s.src = "/excel.js";
        s.onload = ok;
        s.onerror = fail;
        document.head.append(s);
      });
    let wb = new window.ExcelJS.Workbook();
    await wb.xlsx.load(await f.arrayBuffer());
    const a = [];
    wb.worksheets[0].eachRow((row) => a.push(row.values.slice(1)));
    return review(sheet(a));
  }
  $("assisted").hidden = false;
  if (ext === "pdf") {
    const pdf = await import("/pdf.mjs");
    pdf.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
    const doc = await pdf.getDocument({
      data: await f.arrayBuffer(),
      isEvalSupported: false,
    }).promise;
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i),
        canvas = el("canvas", ""),
        viewport = page.getViewport({
          scale: 1800 / Math.max(...page.view.slice(2)),
        });
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvas, viewport }).promise;
      $("source").append(canvas);
      const content = await page.getTextContent();
      let lines = new Map();
      for (let item of content.items)
        if (item.str) {
          let y = Math.round(item.transform[5] / 4);
          lines.set(y, (lines.get(y) || "") + " " + item.str);
        }
      $("lines").value +=
        (lines.size
          ? [...lines.values()].join("\n")
          : await ocr(await new Promise((ok) => canvas.toBlob(ok)))) + "\n";
    }
  } else {
    let img = new Image();
    img.src = URL.createObjectURL(f);
    $("source").append(img);
    $("lines").value = await ocr(f);
  }
  msg("Compare with the original. Correct each line before extracting.");
};
$("parse").onclick = () =>
  review(
    $("lines")
      .value.split("\n")
      .filter((x) => x.trim())
      .map((x) => {
        const m = x.match(
          /^(.+?)\s+(?:Rs\.?\s*|₹\s*)?(\d+(?:\.\d+)?)\s*(?:\/-)?\s*$/i,
        );
        return {
          category: $("group").value,
          name: m ? m[1] : x,
          price: m ? Number(m[2]) : null,
        };
      }),
  );
for (const action of ["replace", "append"])
  $(action).onclick = () => {
    let a = normalize(JSON.parse($("data").value));
    if (
      !confirm("Confirm review of " + a.length + " dishes and " + action + "?")
    )
      return;
    rows = action === "replace" ? a : [...rows, ...a];
    $("review").hidden = true;
    find.value = "";
    changed(a[0].category);
  };
load();

let stock,
  onlyHidden = false,
  busyStock = false;
function drawStock() {
  if (!stock) return;
  const term = $("stockSearch").value.trim().toLowerCase();
  const node = $("stockList");
  node.replaceChildren();
  $("onlyHidden").textContent = "Hidden today (" + stock.hidden.length + ")";
  $("onlyHidden").setAttribute("aria-pressed", String(onlyHidden));
  for (const d of stock.list) {
    const hidden = stock.hidden.includes(d.id);
    if (
      (onlyHidden && !hidden) ||
      ![d.name, d.sub, d.category].join(" ").toLowerCase().includes(term)
    )
      continue;
    const line = el("div", ""),
      title = el("span", d.name),
      btn = el(
        "button",
        hidden ? "Restore" : d.available ? "Hide today" : "Unavailable",
      );
    title.append(el("small", [d.category, d.sub].filter(Boolean).join(" · ")));
    btn.className = hidden ? "restore" : "";
    btn.disabled = !d.available && !hidden;
    btn.dataset.stock = d.id;
    btn.onclick = () =>
      stockRequest({ day: stock.day, id: d.id, name: d.name, hide: !hidden });
    line.append(title, btn);
    node.append(line);
  }
  if (!node.children.length)
    node.textContent = stock.list.length
      ? "No matching dishes."
      : "Publish the menu to manage daily availability.";
}
async function stockRequest(change) {
  if (busyStock) return;
  busyStock = true;
  $("stockMsg").textContent = change ? "Updating…" : "Loading…";
  try {
    stock = await api("/today", change);
    drawStock();
    $("stockMsg").textContent = change
      ? change.name + (change.hide ? " hidden until midnight." : " restored.")
      : "";
  } catch (e) {
    $("stockMsg").textContent = e.message;
  } finally {
    busyStock = false;
  }
}
$("availability").ontoggle = () => {
  if ($("availability").open) stockRequest();
};
$("stockSearch").oninput = drawStock;
$("onlyHidden").onclick = () => {
  onlyHidden = !onlyHidden;
  drawStock();
};
