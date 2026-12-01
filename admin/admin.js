/* GATE SUPERMARKET — owner dashboard. Talks to Supabase (table "products", bucket "product-images"). */
(() => {
  "use strict";
  const CFG = window.GATE_CONFIG || {};
  const BUCKET = "product-images";
  const CATS = [
    ["household", "Household"], ["personal-care", "Personal Care"], ["beverages", "Beverages"],
    ["snacks", "Snacks"], ["cooking-oils", "Cooking Oils"], ["pantry", "Pantry"],
    ["sauces-spices", "Sauces & Spices"], ["coffee-tea-sugar", "Coffee, Tea & Sugar"],
    ["baby", "Baby"], ["dairy-bakery", "Dairy & Bakery"], ["kitchenware", "Kitchenware"], ["fresh", "Fresh"],
  ];
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const slugify = (s) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const catLabel = (id) => (CATS.find((c) => c[0] === id) || [id, id])[1];
  const FIELDS = ["name", "price", "was_price", "unit", "category", "in_stock", "active"];
  const recovering = /type=recovery/.test(location.hash);

  let sb = null;
  let rows = [];            // database rows (id/slug, image, sort ...)
  let form = {};            // slug -> what is currently typed on screen
  let base = {};            // slug -> what is saved in the database
  let photoSlug = null;     // product whose photo is being replaced
  let addFile = null;       // photo chosen in the "Add product" window
  let saving = false;

  /* ---------- small helpers ---------- */
  let toastTimer;
  function toast(msg, kind = "") {
    const t = $("#toast");
    t.textContent = msg; t.className = "toast show " + kind;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = "toast"), kind === "err" ? 6000 : 2800);
  }
  function show(id) { ["vLogin", "vRecover", "vDenied", "vApp"].forEach((v) => ($("#" + v).hidden = v !== id)); }
  const numStr = (v) => (v === null || v === undefined || v === "" ? "" : String(Number(v)));
  const toForm = (r) => ({ name: r.name || "", price: numStr(r.price), was_price: numStr(r.was_price), unit: r.unit || "", category: r.category || "pantry", in_stock: r.in_stock !== false, active: r.active !== false });
  const parseMoney = (s) => { const t = String(s).replace(/[,\s]/g, "").replace(/^ksh\.?/i, ""); if (t === "") return null; const n = Number(t); return Number.isFinite(n) && n >= 0 ? n : NaN; };
  const isDirty = (slug) => !!form[slug] && FIELDS.some((f) => form[slug][f] !== base[slug][f]);
  const dirtySlugs = () => rows.map((r) => r.slug).filter(isDirty);

  /* ---------- sign in / out ---------- */
  function setBusy(btn, on, txt) { btn.disabled = on; if (txt) btn.dataset.t = btn.dataset.t || btn.textContent; btn.textContent = on ? txt : btn.dataset.t || btn.textContent; }
  function showErr(el, msg) { el.textContent = msg; el.hidden = !msg; }

  async function signIn(e) {
    e.preventDefault();
    const email = $("#loginEmail").value.trim(), password = $("#loginPass").value;
    showErr($("#loginErr"), "");
    if (!email || !password) return showErr($("#loginErr"), "Enter your email and password.");
    setBusy($("#loginBtn"), true, "Signing in…");
    const { error } = await sb.auth.signInWithPassword({ email, password });
    setBusy($("#loginBtn"), false);
    if (error) return showErr($("#loginErr"), /invalid/i.test(error.message) ? "Wrong email or password." : error.message);
    $("#loginPass").value = "";
    boot();
  }
  async function forgot() {
    const email = $("#loginEmail").value.trim();
    if (!email) return showErr($("#loginErr"), "Type your email above first, then press “Forgot password?”.");
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + "/admin/" });
    const el = $("#loginErr");
    el.className = "notice " + (error ? "err" : "ok");
    showErr(el, error ? error.message : "If that email belongs to an owner, a reset link is on its way. Check your inbox.");
  }
  async function setNewPassword(e) {
    e.preventDefault();
    const p = $("#newPass").value;
    if (p.length < 8) return showErr($("#recoverErr"), "Use at least 8 characters.");
    const { error } = await sb.auth.updateUser({ password: p });
    if (error) return showErr($("#recoverErr"), error.message);
    history.replaceState(null, "", location.pathname);
    toast("Password saved", "ok"); boot();
  }
  async function signOut() {
    if (dirtySlugs().length && !confirm("You have unsaved changes. Sign out anyway?")) return;
    await sb.auth.signOut(); rows = []; form = {}; base = {}; show("vLogin");
  }

  /* ---------- load ---------- */
  async function boot() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return show("vLogin");
    const { data: ok, error: e1 } = await sb.rpc("is_admin");
    if (e1) { show("vLogin"); const el = $("#loginErr"); el.className = "notice err"; return showErr(el, "Could not check access: " + e1.message + ". Did you run 1-schema.sql in Supabase?"); }
    if (!ok) { $("#deniedWho").textContent = session.user.email; return show("vDenied"); }
    $("#whoAmI").textContent = session.user.email;
    const { data, error } = await sb.from("products").select("*").order("sort", { ascending: true }).order("name", { ascending: true }).limit(5000);
    if (error) { toast("Could not load products: " + error.message, "err"); return show("vLogin"); }
    rows = data; form = {}; base = {};
    rows.forEach((r) => { form[r.slug] = toForm(r); base[r.slug] = toForm(r); });
    show("vApp"); render();
  }

  /* ---------- list ---------- */
  function filtered() {
    const q = $("#q").value.trim().toLowerCase(), cat = $("#fCat").value, st = $("#fStatus").value;
    return rows.filter((r) => {
      const f = form[r.slug];
      if (cat && f.category !== cat) return false;
      if (q && !(f.name + " " + f.unit).toLowerCase().includes(q)) return false;
      if (st === "unsaved") return isDirty(r.slug);
      if (st === "oos") return !f.in_stock;
      if (st === "hidden") return !f.active;
      if (st === "noprice") return f.price === "";
      return true;
    });
  }
  function rowHTML(r) {
    const f = form[r.slug];
    const opts = CATS.map(([id, l]) => `<option value="${id}"${f.category === id ? " selected" : ""}>${esc(l)}</option>`).join("");
    return `<article class="prow${isDirty(r.slug) ? " dirty" : ""}${f.active ? "" : " off"}" data-slug="${esc(r.slug)}">
      <button class="thumb" type="button" data-act="photo" title="Change photo"><img ${r.image ? `src="${esc(r.image)}"` : ""} alt="" loading="lazy"><span>Change photo</span></button>
      <div class="f f-name"><label>Name</label><input data-f="name" value="${esc(f.name)}" maxlength="120"></div>
      <div class="f f-price"><label>Price (KSh)</label><input data-f="price" inputmode="decimal" value="${esc(f.price)}" placeholder="—"></div>
      <div class="f f-was"><label>Old price</label><input data-f="was_price" inputmode="decimal" value="${esc(f.was_price)}" placeholder="optional"></div>
      <div class="f f-unit"><label>Size / unit</label><input data-f="unit" value="${esc(f.unit)}" maxlength="40"></div>
      <div class="f f-cat"><label>Category</label><select data-f="category">${opts}</select></div>
      <div class="f f-tog">
        <label class="sw"><input type="checkbox" data-f="in_stock"${f.in_stock ? " checked" : ""}><i></i>In stock</label>
        <label class="sw"><input type="checkbox" data-f="active"${f.active ? " checked" : ""}><i></i>On website</label>
      </div>
      <button class="icon-btn" type="button" data-act="delete" title="Delete product" aria-label="Delete product"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5"/></svg></button>
    </article>`;
  }
  function render() {
    const list = filtered();
    $("#list").innerHTML = list.map(rowHTML).join("");
    $("#empty").hidden = list.length > 0;
    stats(); savebar();
  }
  function stats() {
    const vis = rows.filter((r) => form[r.slug].active).length;
    const oos = rows.filter((r) => form[r.slug].active && !form[r.slug].in_stock).length;
    const np = rows.filter((r) => form[r.slug].active && form[r.slug].price === "").length;
    $("#stats").innerHTML = `<div class="stat"><b>${rows.length}</b><span>Products</span></div><div class="stat"><b>${vis}</b><span>On the website</span></div><div class="stat"><b>${oos}</b><span>Out of stock</span></div><div class="stat${np ? " warn" : ""}"><b>${np}</b><span>Missing a price</span></div>`;
  }
  function savebar() {
    const n = dirtySlugs().length;
    $("#savebar").hidden = n === 0;
    $("#saveCount").textContent = n === 1 ? "1 unsaved change" : n + " unsaved changes";
  }

  /* typing / toggling — update state without re-rendering (keeps focus) */
  $("#list").addEventListener("input", (e) => {
    const f = e.target.dataset.f; if (!f) return;
    const rowEl = e.target.closest(".prow"), slug = rowEl.dataset.slug;
    form[slug][f] = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    rowEl.classList.toggle("dirty", isDirty(slug));
    rowEl.classList.toggle("off", !form[slug].active);
    rowEl.classList.remove("invalid");
    savebar(); stats();
  });
  $("#list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const slug = b.closest(".prow").dataset.slug;
    if (b.dataset.act === "photo") { photoSlug = slug; $("#photoInput").value = ""; $("#photoInput").click(); }
    if (b.dataset.act === "delete") removeProduct(slug);
  });
  ["q", "fCat", "fStatus"].forEach((id) => $("#" + id).addEventListener("input", render));

  /* ---------- save edits ---------- */
  async function save() {
    if (saving) return;
    const slugs = dirtySlugs(); if (!slugs.length) return;
    const payloads = {}; let bad = null;
    for (const slug of slugs) {
      const f = form[slug], el = $(`.prow[data-slug="${CSS.escape(slug)}"]`);
      const price = parseMoney(f.price), was = parseMoney(f.was_price);
      let msg = "";
      if (!f.name.trim()) msg = "A product needs a name.";
      else if (Number.isNaN(price)) msg = `“${f.name}”: the price must be a number.`;
      else if (Number.isNaN(was)) msg = `“${f.name}”: the old price must be a number.`;
      else if (was !== null && (price === null || was <= price)) msg = `“${f.name}”: the old price must be higher than the price (or leave it empty).`;
      if (msg) { if (el) el.classList.add("invalid"); bad = bad || { msg, el }; continue; }
      payloads[slug] = { name: f.name.trim(), price, was_price: was, unit: f.unit.trim(), category: f.category, in_stock: f.in_stock, active: f.active };
    }
    if (bad) { toast(bad.msg, "err"); if (bad.el) bad.el.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    saving = true; const btn = $("#saveBtn"); btn.disabled = true; btn.textContent = "Saving…";
    let ok = 0, failed = [];
    await Promise.all(Object.entries(payloads).map(async ([slug, p]) => {
      const { data, error } = await sb.from("products").update(p).eq("slug", slug).select("slug");
      if (error || !data || !data.length) failed.push(error ? error.message : "not allowed");
      else {
        ok++;
        const r = rows.find((x) => x.slug === slug); Object.assign(r, p);
        form[slug] = toForm(r); base[slug] = toForm(r);
        const el = $(`.prow[data-slug="${CSS.escape(slug)}"]`);
        if (el) { el.classList.remove("dirty", "invalid"); el.classList.toggle("off", !p.active); el.querySelectorAll("[data-f]").forEach((i) => { if (i.type !== "checkbox") i.value = form[slug][i.dataset.f]; }); }
      }
    }));
    saving = false; btn.disabled = false; btn.textContent = "Save changes";
    savebar(); stats();
    if (failed.length) toast(`Saved ${ok}, but ${failed.length} failed: ${failed[0]}`, "err");
    else toast(ok === 1 ? "Saved — live on the website" : `Saved ${ok} products — live on the website`, "ok");
  }
  $("#saveBtn").addEventListener("click", save);
  $("#discardBtn").addEventListener("click", () => { if (!confirm("Throw away all unsaved changes?")) return; rows.forEach((r) => (form[r.slug] = { ...base[r.slug] })); render(); });
  document.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && !$("#vApp").hidden) { e.preventDefault(); save(); } });
  window.addEventListener("beforeunload", (e) => { if (dirtySlugs().length) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- photos ---------- */
  async function prepareImage(file) {
    if (!file || !/^image\//.test(file.type)) throw new Error("Please choose a photo (JPG or PNG).");
    let src, w, h, cleanup = () => {};
    try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); w = src.width; h = src.height; }
    catch (_) {
      const url = URL.createObjectURL(file); cleanup = () => URL.revokeObjectURL(url);
      src = new Image(); src.src = url;
      try { await src.decode(); } catch (e) { cleanup(); throw new Error("This photo format can’t be opened here. Try a JPG or PNG."); }
      w = src.naturalWidth; h = src.naturalHeight;
    }
    const sc = Math.min(1, 1000 / Math.max(w, h)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(src, 0, 0, c.width, c.height);
    cleanup();
    const toBlob = (type, q) => new Promise((res) => c.toBlob(res, type, q));
    let blob = await toBlob("image/webp", 0.82);
    if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg", 0.86);
    if (!blob) throw new Error("Could not process that photo.");
    return blob;
  }
  async function uploadPhoto(file, slug) {
    const blob = await prepareImage(file);
    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const path = `${slug}-${Date.now().toString(36)}.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
    if (error) throw new Error(error.message);
    return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }
  $("#photoInput").addEventListener("change", async (e) => {
    const file = e.target.files[0], slug = photoSlug; if (!file || !slug) return;
    const el = $(`.prow[data-slug="${CSS.escape(slug)}"] .thumb`); if (el) el.classList.add("busy");
    try {
      const url = await uploadPhoto(file, slug);
      const { data, error } = await sb.from("products").update({ image: url }).eq("slug", slug).select("slug");
      if (error || !data.length) throw new Error(error ? error.message : "Not allowed to change this product.");
      rows.find((r) => r.slug === slug).image = url;
      if (el) el.querySelector("img").src = url;
      toast("Photo updated — live on the website", "ok");
    } catch (err) { toast(err.message, "err"); }
    if (el) el.classList.remove("busy");
  });

  /* ---------- delete ---------- */
  async function removeProduct(slug) {
    const r = rows.find((x) => x.slug === slug);
    if (!confirm(`Delete “${form[slug].name}” permanently?\n\nTip: to just hide it for now, switch off “On website” instead.`)) return;
    const { data, error } = await sb.from("products").delete().eq("slug", slug).select("slug");
    if (error || !data.length) return toast(error ? error.message : "Not allowed to delete.", "err");
    rows = rows.filter((x) => x !== r); delete form[slug]; delete base[slug];
    render(); toast("Product deleted", "ok");
  }

  /* ---------- add product ---------- */
  function openAdd() {
    $("#addForm").reset(); addFile = null; $("#addPrev").hidden = true; $("#addDropTxt").hidden = false; showErr($("#addErr"), "");
    $("#addModal").hidden = false; setTimeout(() => $("#aName").focus(), 30);
  }
  const closeAdd = () => ($("#addModal").hidden = true);
  $("#addBtn").addEventListener("click", openAdd);
  $("#addModal").addEventListener("click", (e) => { if (e.target.id === "addModal" || e.target.closest("[data-close]")) closeAdd(); });
  $("#addDrop").addEventListener("click", () => { $("#addPhotoInput").value = ""; $("#addPhotoInput").click(); });
  $("#addPhotoInput").addEventListener("change", (e) => {
    const f = e.target.files[0]; if (!f) return;
    addFile = f; const p = $("#addPrev"); p.src = URL.createObjectURL(f); p.hidden = false; $("#addDropTxt").hidden = true;
  });
  $("#addForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const name = $("#aName").value.trim(), price = parseMoney($("#aPrice").value), was = parseMoney($("#aWas").value), err = $("#addErr");
    if (!name) return showErr(err, "Enter the product name.");
    if (price === null || Number.isNaN(price)) return showErr(err, "Enter a price (numbers only).");
    if (Number.isNaN(was) || (was !== null && was <= price)) return showErr(err, "The old price must be a number higher than the price, or leave it empty.");
    showErr(err, ""); const btn = $("#addSubmit"); btn.disabled = true; btn.textContent = "Adding…";
    try {
      const taken = new Set(rows.map((r) => r.slug)); let slug = slugify(name) || "product", n = slug;
      for (let i = 2; taken.has(slug); i++) slug = `${n}-${i}`;
      const image = addFile ? await uploadPhoto(addFile, slug) : "";
      const sort = (rows.length ? Math.min(...rows.map((r) => r.sort || 0)) : 0) - 10;
      const rec = { slug, name, price, was_price: was, unit: $("#aUnit").value.trim(), category: $("#aCat").value, in_stock: true, active: true, image, sort };
      const { data, error } = await sb.from("products").insert(rec).select("*");
      if (error || !data || !data.length) throw new Error(error ? error.message : "Not allowed to add products.");
      rows.unshift(data[0]); form[slug] = toForm(data[0]); base[slug] = toForm(data[0]);
      $("#q").value = ""; $("#fCat").value = ""; $("#fStatus").value = "all";
      closeAdd(); render(); window.scrollTo({ top: 0, behavior: "smooth" });
      const el = $(`.prow[data-slug="${CSS.escape(slug)}"]`); if (el) { el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 2500); }
      toast(image ? "Product added — live on the website" : "Added — tip: tap its picture to add a photo", "ok");
    } catch (ex) { showErr(err, ex.message); }
    btn.disabled = false; btn.textContent = "Add product";
  });

  /* ---------- start ---------- */
  function init() {
    $("#fCat").innerHTML = '<option value="">All categories</option>' + CATS.map(([id, l]) => `<option value="${id}">${esc(l)}</option>`).join("");
    $("#aCat").innerHTML = CATS.map(([id, l]) => `<option value="${id}">${esc(l)}</option>`).join("");
    if (!CFG.url || !CFG.key || !window.supabase) { $("#setupMsg").hidden = !!(window.supabase && CFG.url && CFG.key); if (!window.supabase) { $("#setupMsg").textContent = "Could not load the Supabase library. Check your internet connection and refresh."; } show("vLogin"); $("#loginBtn").disabled = true; return; }
    sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
    sb.auth.onAuthStateChange((ev) => { if (ev === "PASSWORD_RECOVERY") show("vRecover"); if (ev === "SIGNED_OUT") { rows = []; show("vLogin"); } });
    $("#loginForm").addEventListener("submit", signIn);
    $("#forgotBtn").addEventListener("click", forgot);
    $("#recoverForm").addEventListener("submit", setNewPassword);
    $("#signOut").addEventListener("click", signOut);
    $("#deniedOut").addEventListener("click", signOut);
    if (recovering) show("vRecover"); else boot();
  }
  init();
})();
