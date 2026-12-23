/* Shipping label crop: ready presets for Flipkart, Meesho and Amazon, plus manual. */
(function () {
  var $ = function (i) { return document.getElementById(i); };
  var MM4 = { "a4-4": [595.28, 841.89, 2, 2], "a4-2": [595.28, 841.89, 2, 1], "a4-1": [595.28, 841.89, 1, 1], "4x6": [288, 432, 1, 1], "size": null };
  pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
  var files = [], manual = null, shown = null, outUrl = null, busy = false;
  var base = document.createElement("canvas"), c = $("c");

  function load(k, d) { try { return localStorage.getItem(k) || d; } catch (e) { return d; } }
  function keep(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var platform = document.querySelector(".pick").dataset.default || load("hl.label.platform", "flipkart");

  function say(m, bad) { var o = $("out"); o.textContent = m; o.className = "msg" + (bad ? " bad" : ""); }
  function hideOutput() { $("result").classList.add("hidden"); }

  /* text of one page, joined into lines, with the top of each line as a fraction of the page */
  async function lines(page, vp) {
    var tc = await page.getTextContent(), rows = {};
    tc.items.forEach(function (it) {
      if (!it.str.trim()) return;
      var p = vp.convertToViewportPoint(it.transform[4], it.transform[5]), size = Math.hypot(it.transform[2], it.transform[3]) * vp.scale;
      var key = Math.round(p[1] / 4);
      var row = rows[key] || (rows[key] = { text: "", top: 1 });
      row.text += " " + it.str;
      row.top = Math.min(row.top, (p[1] - size) / vp.height);
    });
    return Object.keys(rows).map(function (k) { return rows[k]; });
  }

  async function render(page, width) {
    var v = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: width / Math.max(v.width, v.height) });
    var cv = document.createElement("canvas");
    cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    var g = cv.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: g, viewport: vp, intent: "print" }).promise;
    return { canvas: cv, vp: vp };
  }

  /* smallest box around everything printed inside the region (fractions) */
  function trim(canvas, r) {
    var x0 = Math.floor(r[0] * canvas.width), y0 = Math.floor(r[1] * canvas.height);
    var w = Math.max(1, Math.floor(r[2] * canvas.width)), h = Math.max(1, Math.floor(r[3] * canvas.height));
    var d = canvas.getContext("2d").getImageData(x0, y0, w, h).data, l = w, t = h, rr = -1, b = -1;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var i = (y * w + x) * 4;
      if (d[i] + d[i + 1] + d[i + 2] < 690) { if (x < l) l = x; if (x > rr) rr = x; if (y < t) t = y; if (y > b) b = y; }
    }
    if (rr < 0) return null;
    var pad = 4;
    l = Math.max(0, l - pad); t = Math.max(0, t - pad); rr = Math.min(w - 1, rr + pad); b = Math.min(h - 1, b + pad);
    return [(x0 + l) / canvas.width, (y0 + t) / canvas.height, (rr - l + 1) / canvas.width, (b - t + 1) / canvas.height];
  }

  /* the topmost invoice heading on a page, if there is one */
  function invoiceHead(text) {
    return text.filter(function (row) { return /tax\s*invoice|bill of supply|cash memo/i.test(row.text); })
      .sort(function (a, b) { return a.top - b.top; })[0];
  }

  /* pages that are only an invoice (heading at the very top); empty when the file has nothing else */
  async function invoicePages(doc) {
    var list = [];
    for (var n = 1; n <= doc.numPages; n++) {
      var page = await doc.getPage(n), head = invoiceHead(await lines(page, page.getViewport({ scale: 1 })));
      if (head && head.top < 0.2) list.push(n);
    }
    return list.length === doc.numPages ? [] : list;
  }

  /* which marketplace made this file?  null when the text does not say */
  async function detect(doc) {
    var all = "";
    for (var n = 1; n <= Math.min(4, doc.numPages); n++) (await (await doc.getPage(n)).getTextContent()).items.forEach(function (it) { all += " " + it.str; });
    if (/amazon\s*(seller|retail)|amazon\.in/i.test(all)) return "amazon";
    if (/flipkart|e-?kart\s*logistics/i.test(all)) return "flipkart";
    if (/meesho|check the payable amount|if undelivered, return to/i.test(all) && /purchase order no/i.test(all)) return "meesho";
    return null;
  }

  /* where is the label on this page?  null means: no label here (invoice page or blank) */
  async function findLabel(page, mode) {
    if (mode === "manual") return { box: manual || [0, 0, 1, 0.5] };
    var r = await render(page, 900), text = await lines(page, r.vp), invoice = invoiceHead(text);
    var box, guess = false;
    if (mode === "flipkart") {
      /* label sits in the upper middle of an A4 page, invoice below */
      var portrait = r.vp.height > r.vp.width * 1.2;
      box = portrait ? [0.30, 0.02, 0.40, 0.435] : trim(r.canvas, [0, 0, 1, 1]);
    } else if (mode === "meesho") {
      /* everything above the TAX INVOICE heading */
      if (invoice && invoice.top > 0.2) box = trim(r.canvas, [0, 0, 1, invoice.top - 0.006]);
      else { guess = r.vp.height > r.vp.width * 1.2; box = trim(r.canvas, [0, 0, 1, guess ? 0.5 : 1]); }
    } else {
      /* Amazon: label and invoice come on separate pages */
      if (invoice && invoice.top < 0.35) return null;
      box = trim(r.canvas, [0, 0, 1, invoice ? invoice.top - 0.006 : 1]);
    }
    return box ? { box: box, guess: guess } : null;
  }

  function open(bytes) { return pdfjsLib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise; }

  function paint(box) {
    var g = c.getContext("2d"); g.drawImage(base, 0, 0); if (!box) return;
    var x = box[0] * c.width, y = box[1] * c.height, w = box[2] * c.width, h = box[3] * c.height;
    g.fillStyle = "rgba(23,19,58,.5)"; g.beginPath(); g.rect(0, 0, c.width, c.height); g.rect(x, y, w, h); g.fill("evenodd");
    g.strokeStyle = "#b08a45"; g.lineWidth = 4; g.strokeRect(x, y, w, h);
  }

  /* first page that has a label, with the box that will be cut */
  async function preview() {
    hideOutput(); shown = null;
    if (!files.length) { $("work").classList.add("hidden"); return; }
    var doc = files[0].view, page = null, found = null, n = 0;
    while (!found && n < doc.numPages) {
      if (files[0].invoices.indexOf(++n) >= 0) continue;
      page = await doc.getPage(n); found = await findLabel(page, platform);
    }
    var r = await render(page, 900);
    base.width = c.width = r.canvas.width; base.height = c.height = r.canvas.height;
    base.getContext("2d").drawImage(r.canvas, 0, 0);
    shown = found ? found.box : null;
    $("work").classList.remove("hidden"); paint(shown);
    $("auto").classList.toggle("hidden", !(manual && platform === "manual"));
  }

  function listFiles() {
    var box = $("list"); box.textContent = "";
    files.forEach(function (f, i) {
      var row = document.createElement("div"); row.className = "file";
      var name = document.createElement("span"); name.textContent = f.name + " (" + f.view.numPages + ")";
      var del = document.createElement("button"); del.type = "button"; del.textContent = "✕"; del.setAttribute("aria-label", "Remove");
      del.onclick = function () { files.splice(i, 1); listFiles(); preview(); };
      row.append(name, del); box.append(row);
    });
  }

  async function addFiles(list) {
    $("out").className = "msg hidden";
    for (var file of Array.from(list)) {
      try {
        var bytes = new Uint8Array(await file.arrayBuffer());
        var view = await open(bytes), from = files.length || platform === "manual" ? null : await detect(view);
        files.push({ name: file.name, bytes: bytes, view: view, invoices: await invoicePages(view) });
        if (from) choose(from);
      } catch (e) {
        say(file.name + ": " + hlText("could not open. It may be damaged or password protected.", "नहीं खुली। फ़ाइल ख़राब या पासवर्ड वाली हो सकती है।"), true);
      }
    }
    listFiles(); await preview();
  }

  $("f").onchange = async function () { var list = Array.from(this.files); this.value = ""; await addFiles(list); };
  var drop = $("drop");
  ["dragover", "dragenter"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("over"); }); });
  ["dragleave", "drop"].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove("over"); }); });
  drop.addEventListener("drop", function (e) { addFiles(e.dataTransfer.files); });

  function choose(p) {
    platform = p; keep("hl.label.platform", p);
    document.querySelectorAll("[data-platform]").forEach(function (b) { b.classList.toggle("on", b.dataset.platform === p); b.setAttribute("aria-pressed", b.dataset.platform === p); });
  }
  document.querySelectorAll("[data-platform]").forEach(function (b) { b.onclick = function () { manual = null; choose(b.dataset.platform); preview(); }; });
  choose(platform);

  $("lay").value = load("hl.label.layout", "size");
  if (!$("lay").value) $("lay").value = "size";
  $("lay").onchange = function () { keep("hl.label.layout", this.value); hideOutput(); };
  $("cut").onchange = hideOutput;
  $("auto").onclick = function () { manual = null; preview(); };

  /* drawing a box by hand switches to manual */
  var start = null;
  function at(e) { var r = c.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))]; }
  c.onpointerdown = function (e) { start = at(e); c.setPointerCapture(e.pointerId); };
  c.onpointermove = function (e) {
    if (!start) return; var p = at(e);
    var box = [Math.min(start[0], p[0]), Math.min(start[1], p[1]), Math.abs(p[0] - start[0]), Math.abs(p[1] - start[1])];
    if (box[2] < 0.05 || box[3] < 0.05) return;
    manual = shown = box; choose("manual"); $("auto").classList.remove("hidden"); hideOutput(); paint(box);
  };
  c.onpointerup = c.onpointercancel = function () { start = null; };

  async function build() {
    var L = MM4[$("lay").value], out = await PDFLib.PDFDocument.create();
    var n = 0, sheet = null, skipped = 0, guessed = 0;
    for (var f of files) {
      var src = await PDFLib.PDFDocument.load(f.bytes, { ignoreEncryption: true }), pages = src.getPages();
      for (var i = 0; i < pages.length; i++) {
        var view = await f.view.getPage(i + 1), found = f.invoices.indexOf(i + 1) >= 0 ? null : await findLabel(view, platform);
        if (!found) { skipped++; continue; }
        if (found.guess) guessed++;
        var vp = view.getViewport({ scale: 1 }), b = found.box;
        var p1 = vp.convertToPdfPoint(b[0] * vp.width, b[1] * vp.height), p2 = vp.convertToPdfPoint((b[0] + b[2]) * vp.width, (b[1] + b[3]) * vp.height);
        var cut = { left: Math.min(p1[0], p2[0]), right: Math.max(p1[0], p2[0]), bottom: Math.min(p1[1], p2[1]), top: Math.max(p1[1], p2[1]) };
        var emb = await out.embedPage(pages[i], cut);
        var w = cut.right - cut.left, h = cut.top - cut.bottom, rot = ((view.rotate % 360) + 360) % 360;
        var dw = rot % 180 ? h : w, dh = rot % 180 ? w : h, s, cx, cy;
        if (!L) { s = 1; sheet = out.addPage([dw, dh]); cx = dw / 2; cy = dh / 2; }
        else {
          var per = L[2] * L[3], cw = L[0] / L[2], ch = L[1] / L[3], pad = L[0] < 300 ? 4 : 10, k = n % per;
          if (!k) {
            sheet = out.addPage([L[0], L[1]]);
            if ($("cut").checked && per > 1) {
              var dash = { thickness: 0.6, color: PDFLib.rgb(0.55, 0.55, 0.55), dashArray: [4, 4] };
              for (var x = 1; x < L[2]; x++) sheet.drawLine(Object.assign({ start: { x: cw * x, y: 0 }, end: { x: cw * x, y: L[1] } }, dash));
              for (var y = 1; y < L[3]; y++) sheet.drawLine(Object.assign({ start: { x: 0, y: ch * y }, end: { x: L[0], y: ch * y } }, dash));
            }
          }
          /* turn a wide label sideways when that prints it clearly bigger */
          var fit = function (a, b) { return Math.min((cw - 2 * pad) / a, (ch - 2 * pad) / b); };
          if (fit(dh, dw) > fit(dw, dh) * 1.15) { rot = (rot + 90) % 360; var swap = dw; dw = dh; dh = swap; }
          s = fit(dw, dh);
          cx = (k % L[2]) * cw + cw / 2; cy = L[1] - Math.floor(k / L[2]) * ch - ch / 2;
        }
        var sw = w * s, sh = h * s;
        var at0 = { 0: [cx - sw / 2, cy - sh / 2], 90: [cx - sh / 2, cy + sw / 2], 180: [cx + sw / 2, cy + sh / 2], 270: [cx + sh / 2, cy - sw / 2] }[rot];
        sheet.drawPage(emb, { x: at0[0], y: at0[1], width: sw, height: sh, rotate: PDFLib.degrees(-rot) });
        n++;
        say(hlText("Cropping… ", "कट रहा है… ") + n);
      }
    }
    return { out: out, n: n, skipped: skipped, guessed: guessed };
  }

  $("go").onclick = async function () {
    if (busy) return;
    hideOutput();
    if (!files.length) return say(hlText("Choose a PDF first.", "पहले PDF चुनें।"), true);
    busy = true; $("go").disabled = true;
    try {
      var r = await build();
      if (!r.n) return say(hlText("No label found. Check that the right platform is chosen.", "कोई लेबल नहीं मिला। देखें कि सही प्लेटफ़ॉर्म चुना है।"), true);
      var bytes = await r.out.save();
      if (outUrl) URL.revokeObjectURL(outUrl);
      outUrl = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      $("dl").href = outUrl; $("open").href = outUrl;
      var first = await render(await (await open(bytes)).getPage(1), 800), pc = $("pc");
      pc.width = first.canvas.width; pc.height = first.canvas.height; pc.getContext("2d").drawImage(first.canvas, 0, 0);
      $("result").classList.remove("hidden");
      say(r.n + hlText(" labels ready on ", " लेबल तैयार, पन्ने: ") + r.out.getPageCount() + hlText(" page(s)", "") +
        (r.skipped ? " · " + r.skipped + hlText(" invoice page(s) left out", " इनवॉइस पन्ने छोड़े") : "") +
        (r.guessed ? " · " + hlText("Please check the preview: the invoice heading was not found.", "प्रीव्यू जाँच लें: इनवॉइस का शीर्षक नहीं मिला।") : ""));
    } catch (e) {
      console.error(e);
      say(hlText("Could not crop this PDF. It may be password protected.", "यह PDF कट नहीं पाई। यह पासवर्ड वाली हो सकती है।"), true);
    } finally { busy = false; $("go").disabled = false; }
  };
})();
