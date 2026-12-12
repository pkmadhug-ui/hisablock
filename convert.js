/* Screen logic for the converter pages.  The page says which one with data-tool. */
(function () {
  var $ = function (i) { return document.getElementById(i); };
  var tool = $("tool").dataset.tool, url = null, busy = false;
  if (window.pdfjsLib) pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
  function say(m, bad) { var o = $("out"); o.textContent = m; o.className = "msg" + (bad ? " bad" : ""); }
  function hide() { if ($("dl")) $("dl").classList.add("hidden"); if ($("preview")) $("preview").classList.add("hidden"); }
  function offer(bytes, name, type) {
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(new Blob([bytes], { type: type }));
    var a = $("dl"); a.href = url; a.download = name; a.classList.remove("hidden");
    return Math.max(1, Math.round(bytes.length / 1024)) + " KB";
  }
  function stem(name) { return name.replace(/\.[^.]+$/, "") || "hisablock"; }

  async function openPdf(file) { return pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise; }
  async function picture(page, limit) {
    var v = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(limit / Math.max(v.width, v.height), 4) });
    var c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    var g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport: vp, intent: "print" }).promise;
    var blob = await new Promise(function (r) { c.toBlob(r, "image/jpeg", 0.9); });
    c.width = c.height = 0;
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), w: v.width, h: v.height };
  }
  async function textLines(page) {
    var vp = page.getViewport({ scale: 1 }), tc = await page.getTextContent();
    return HL.layout(tc.items.filter(function (it) { return it.str; }).map(function (it) {
      var p = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
      return { s: it.str, x: p[0], y: p[1], w: it.width, h: Math.hypot(it.transform[2], it.transform[3]) || it.height || 10 };
    }));
  }
  function progress(i, n) { say(hlText("Working on page ", "पन्ना बन रहा है ") + i + " / " + n); }

  var fromPdf = {
    "pdf-to-jpg": async function (doc, name) {
      var files = [];
      for (var i = 1; i <= doc.numPages; i++) { progress(i, doc.numPages); files.push([name + "-" + i + ".jpg", (await picture(await doc.getPage(i), 2000)).jpeg]); }
      var size = files.length === 1 ? offer(files[0][1], files[0][0], "image/jpeg") : offer(HL.zip(files), name + "-jpg.zip", "application/zip");
      return files.length + hlText(" JPG ready", " JPG तैयार") + (files.length > 1 ? " (ZIP)" : "") + ", " + size;
    },
    "pdf-to-word": async function (doc, name) {
      var pages = [], words = 0;
      for (var i = 1; i <= doc.numPages; i++) { var p = HL.paragraphs(await textLines(await doc.getPage(i))); words += p.length; pages.push(p); }
      if (!words) return null;
      return hlText("Word file ready, ", "Word फ़ाइल तैयार, ") + offer(HL.docx(pages), name + ".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    },
    "pdf-to-excel": async function (doc, name) {
      var sheets = [], rows = 0;
      for (var i = 1; i <= doc.numPages; i++) { var t = HL.table(await textLines(await doc.getPage(i))); rows += t.length; sheets.push(t); }
      if (!rows) return null;
      return hlText("Excel file ready, ", "Excel फ़ाइल तैयार, ") + offer(HL.xlsx(sheets), name + ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    },
    "pdf-to-powerpoint": async function (doc, name) {
      var slides = [];
      for (var i = 1; i <= doc.numPages; i++) { progress(i, doc.numPages); slides.push(await picture(await doc.getPage(i), 1600)); }
      return slides.length + hlText(" slides ready, ", " स्लाइड तैयार, ") + offer(HL.pptx(slides), name + ".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation");
    }
  };

  /* to PDF: show the document, then the browser's own "Save as PDF" makes the file */
  var CSS = "body{font-family:Calibri,'Segoe UI','Noto Sans','Noto Sans Devanagari',Arial,sans-serif;font-size:11pt;color:#000;background:#fff;margin:16px;overflow-wrap:break-word}" +
    "p{margin:0 0 6pt;line-height:1.35}h1{font-size:18pt;margin:8pt 0}h2{font-size:15pt;margin:8pt 0}h3{font-size:13pt;margin:8pt 0}p.li{margin-left:18pt;text-indent:-10pt}p.li:before{content:'• '}" +
    "img{max-width:100%;height:auto}table{border-collapse:collapse;max-width:100%;margin:6pt 0}td{border:1px solid #999;padding:3px 6px;vertical-align:top}td p{margin:0}" +
    "table.sheet{font-size:10pt}td.n{text-align:right;white-space:nowrap}@media print{body{margin:0}tr{break-inside:avoid}table{-webkit-print-color-adjust:exact;print-color-adjust:exact}}";
  function show(body, title, wide) {
    /* the preview runs no scripts and loads nothing from the internet */
    $("frame").srcdoc = '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'"><title>' + HL.escape(title) + "</title><style>@page{size:A4" + (wide ? " landscape" : "") + ";margin:14mm}" + CSS + "</style></head><body>" + body + "</body></html>";
    $("preview").classList.remove("hidden");
  }

  var toPdf = {
    "word-to-pdf": async function (file, bytes) { show(await HL.docxToHtml(bytes), stem(file.name)); },
    "excel-to-pdf": async function (file, bytes) {
      var sheets = /\.csv$/i.test(file.name) ? [{ name: "CSV", widths: [], rows: HL.csvRows(new TextDecoder().decode(bytes)).map(function (r) { return r.map(function (c) { return { text: c }; }); }) }] : await HL.xlsxRead(bytes);
      var wide = sheets.some(function (s) { var cols = s.rows.reduce(function (m, r) { return Math.max(m, r ? r.length : 0); }, 0), px = 0; for (var i = 0; i < cols; i++) px += (s.widths[i] || 9) * 7; return px > 680; });
      show(HL.sheetsHtml(sheets), stem(file.name), wide);
    },
    "html-to-pdf": async function (file, bytes) {
      var doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), "text/html");
      doc.querySelectorAll("script,iframe,object,embed,meta,link,base,title").forEach(function (e) { e.remove(); });
      var styles = Array.from(doc.querySelectorAll("style")).map(function (s) { return s.outerHTML; }).join("");
      doc.querySelectorAll("style").forEach(function (e) { e.remove(); });
      show(styles + doc.body.innerHTML, stem(file.name));
    }
  };

  async function convert(file) {
    hide();
    if (!file) return say(hlText("Choose a file first.", "पहले फ़ाइल चुनें।"), true);
    say(hlText("Working…", "काम चल रहा है…"));
    try {
      if (fromPdf[tool]) {
        var msg = await fromPdf[tool](await openPdf(file), stem(file.name));
        if (msg === null) return say(hlText("This PDF has no text to copy. It looks like a scan or a photo.", "इस PDF में कॉपी करने लायक text नहीं है। यह स्कैन या फ़ोटो लगती है।"), true);
        say(msg);
      } else {
        await toPdf[tool](file, new Uint8Array(await file.arrayBuffer()));
        say(hlText("Ready. Press Save as PDF, then choose \"Save as PDF\" as the printer.", "तैयार। \"PDF सेव करें\" दबाएँ, फिर प्रिंटर में \"Save as PDF\" चुनें।"));
      }
    } catch (e) {
      console.error(e);
      say(hlText("This file could not be opened. Check the file type, and that it has no password.", "यह फ़ाइल नहीं खुली। फ़ाइल का प्रकार देखें और यह कि उस पर पासवर्ड न हो।"), true);
    }
  }

  $("go").onclick = async function () {
    if (busy) return;
    var file = $("f").files[0], code = $("code");
    if (!file && code && code.value.trim()) file = new File([code.value], "page.html", { type: "text/html" });
    busy = true; $("go").disabled = true;
    try { await convert(file); } finally { busy = false; $("go").disabled = false; }
  };
  $("f").onchange = function () { $("out").className = "msg hidden"; hide(); };
  if ($("print")) $("print").onclick = function () { var w = $("frame").contentWindow; w.focus(); w.print(); };
})();
