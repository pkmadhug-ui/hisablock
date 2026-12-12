/* Photo to PDF: camera, crop by corners, rotate and scanner looks.  Everything stays on the device. */
(function () {
  var $ = function (i) { return document.getElementById(i); };
  var items = [], look = "orig", url = null;
  var LOOKS = [["orig", "Original", "असली"], ["auto", "Magic color", "साफ़ रंगीन"], ["gray", "Gray", "ग्रे"], ["bw", "B&W", "काला-सफ़ेद"]];
  function say(m, bad) { var o = $("out"); o.textContent = m; o.className = "msg" + (bad ? " bad" : ""); }
  function stale() { $("dl").classList.add("hidden"); $("out").className = "msg hidden"; }
  function canvas(w, h) { var c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }
  function full() { return [[0, 0], [1, 0], [1, 1], [0, 1]]; }

  /* ---- image work ---- */
  function scaled(src, limit) {
    var k = Math.min(1, limit / Math.max(src.width, src.height)), c = canvas(src.width * k, src.height * k);
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  function turned(src, deg) {
    var r = deg * Math.PI / 180, cos = Math.abs(Math.cos(r)), sin = Math.abs(Math.sin(r));
    var c = canvas(src.width * cos + src.height * sin, src.width * sin + src.height * cos), g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.translate(c.width / 2, c.height / 2); g.rotate(r); g.drawImage(src, -src.width / 2, -src.height / 2);
    return c;
  }
  /* straighten the four chosen corners into a flat rectangle */
  function flatten(src, quad) {
    var p = quad.map(function (q) { return [q[0] * src.width, q[1] * src.height]; });
    function len(a, b) { return Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]); }
    var W = Math.max(8, Math.round(Math.max(len(0, 1), len(3, 2)))), H = Math.max(8, Math.round(Math.max(len(0, 3), len(1, 2))));
    var x0 = p[0][0], y0 = p[0][1], x1 = p[1][0], y1 = p[1][1], x2 = p[2][0], y2 = p[2][1], x3 = p[3][0], y3 = p[3][1];
    var dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    var det = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
    var a = x1 - x0 + g * x1, b = x3 - x0 + h * x3, d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
    var sw = src.width, sh = src.height, from = src.getContext("2d").getImageData(0, 0, sw, sh).data;
    var out = canvas(W, H), og = out.getContext("2d"), img = og.createImageData(W, H), to = img.data, o = 0;
    for (var j = 0; j < H; j++) {
      var v = (j + 0.5) / H;
      for (var i = 0; i < W; i++, o += 4) {
        var u = (i + 0.5) / W, z = g * u + h * v + 1;
        var x = Math.max(0, Math.min(sw - 1.001, (a * u + b * v + x0) / z - 0.5)), y = Math.max(0, Math.min(sh - 1.001, (d * u + e * v + y0) / z - 0.5));
        var xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, s = (yi * sw + xi) * 4, t = s + sw * 4;
        for (var k = 0; k < 3; k++) to[o + k] = (from[s + k] * (1 - fx) + from[s + 4 + k] * fx) * (1 - fy) + (from[t + k] * (1 - fx) + from[t + 4 + k] * fx) * fy;
        to[o + 3] = 255;
      }
    }
    og.putImageData(img, 0, 0);
    return out;
  }
  /* how bright the bare paper is in each part of the photo, so shadows can be removed */
  function paperLight(data, W, H) {
    var cell = Math.max(8, Math.round(Math.max(W, H) / 48)), cw = Math.ceil(W / cell), ch = Math.ceil(H / cell), grid = new Float32Array(cw * ch);
    for (var cy = 0; cy < ch; cy++) for (var cx = 0; cx < cw; cx++) {
      var hist = new Uint32Array(64), n = 0;
      for (var y = cy * cell; y < Math.min(H, (cy + 1) * cell); y += 2) for (var x = cx * cell; x < Math.min(W, (cx + 1) * cell); x += 2) {
        var i = (y * W + x) * 4; hist[(data[i] * 77 + data[i + 1] * 151 + data[i + 2] * 28) >> 10]++; n++;
      }
      var seen = 0, b = 63; while (b > 0 && (seen += hist[b]) < n * 0.15) b--;
      grid[cy * cw + cx] = b * 4 + 2;
    }
    /* dark patches (a big black photo or heading) borrow the light of their neighbours, then smooth */
    [1, 0, 0].forEach(function (useMax) {
      var next = new Float32Array(cw * ch);
      for (var y = 0; y < ch; y++) for (var x = 0; x < cw; x++) {
        var sum = 0, m = 0, max = 0;
        for (var j = -1; j <= 1; j++) for (var i = -1; i <= 1; i++) {
          var v = grid[Math.max(0, Math.min(ch - 1, y + j)) * cw + Math.max(0, Math.min(cw - 1, x + i))]; sum += v; m++; if (v > max) max = v;
        }
        next[y * cw + x] = useMax ? max : sum / m;
      }
      grid = next;
    });
    return function (x, y) {
      var gx = Math.max(0, Math.min(cw - 1.001, x / cell - 0.5)), gy = Math.max(0, Math.min(ch - 1.001, y / cell - 0.5)), i = gx | 0, j = gy | 0, fx = gx - i, fy = gy - j;
      var r = Math.min(cw - 1, i + 1), d = Math.min(ch - 1, j + 1);
      return (grid[j * cw + i] * (1 - fx) + grid[j * cw + r] * fx) * (1 - fy) + (grid[d * cw + i] * (1 - fx) + grid[d * cw + r] * fx) * fy;
    };
  }
  function styled(src, name) {
    if (name === "orig") return src;
    var W = src.width, H = src.height, out = canvas(W, H), g = out.getContext("2d");
    g.drawImage(src, 0, 0);
    var img = g.getImageData(0, 0, W, H), p = img.data, light = paperLight(p, W, H), o = 0;
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++, o += 4) {
      var k = 255 / Math.max(90, light(x, y)), r = p[o] * k, gr = p[o + 1] * k, b = p[o + 2] * k, l = r * 0.3 + gr * 0.59 + b * 0.11;
      if (name === "bw") r = gr = b = (l - 160) * 4;
      else {
        /* push paper to white and ink to dark */
        var curve = function (c) { return (c - 45) * 255 / 185; };
        if (name === "gray") r = gr = b = curve(l);
        else { var lc = curve(l); r = lc + (r - l) * 1.35; gr = lc + (gr - l) * 1.35; b = lc + (b - l) * 1.35; }
      }
      p[o] = r; p[o + 1] = gr; p[o + 2] = b;
    }
    g.putImageData(img, 0, 0);
    return out;
  }
  function render(it, limit) {
    var c = turned(scaled(it.src, limit), it.turn + it.fine);
    if (it.quad) c = flatten(c, it.quad);
    return styled(c, it.look);
  }
  /* a quarter turn keeps the chosen corners */
  function quarter(it, dir) {
    stale();
    it.turn = (it.turn + dir * 90 + 360) % 360;
    if (!it.quad) return;
    var q = it.quad.map(function (p) { return dir > 0 ? [1 - p[1], p[0]] : [p[1], 1 - p[0]]; });
    it.quad = dir > 0 ? [q[3], q[0], q[1], q[2]] : [q[1], q[2], q[3], q[0]];
  }

  /* ---- the list of photos ---- */
  function button(text, label, act) {
    var b = document.createElement("button"); b.type = "button"; b.textContent = text; b.setAttribute("aria-label", label); b.onclick = act; return b;
  }
  function card(it, n) {
    var box = document.createElement("div"); box.className = "shot";
    var pic = render(it, 600); pic.className = "thumb";
    var num = document.createElement("b"); num.textContent = n + 1;
    var row = document.createElement("div"); row.className = "acts";
    row.append(
      button("✂ " + hlText("Crop", "क्रॉप"), "Crop photo " + (n + 1), function () { edit(it); }),
      button("⟲", "Rotate left", function () { quarter(it, -1); redraw(it); }),
      button("⟳", "Rotate right", function () { quarter(it, 1); redraw(it); }),
      button("✕", "Remove photo", function () { items.splice(items.indexOf(it), 1); it.box.remove(); stale(); list(); }));
    box.append(num, pic, row);
    return box;
  }
  function redraw(it) { var box = card(it, items.indexOf(it)); it.box.replaceWith(box); it.box = box; }
  function list() {
    $("list").textContent = "";
    items.forEach(function (it, n) { it.box = card(it, n); $("list").append(it.box); });
    $("tools").classList.toggle("hidden", !items.length);
  }
  function add(img) {
    var it = { src: scaled(img, 2200), turn: 0, fine: 0, quad: null, look: look };
    items.push(it); it.box = card(it, items.length - 1); $("list").append(it.box); $("tools").classList.remove("hidden"); stale();
  }
  function chips(holder, chosen, pick) {
    holder.textContent = "";
    LOOKS.forEach(function (l) {
      var b = button(hlText(l[1], l[2]), l[1], function () { pick(l[0]); });
      b.className = l[0] === chosen ? "on" : ""; holder.append(b);
    });
  }
  function allLooks() { chips($("looks"), look, function (v) { look = v; items.forEach(function (it) { it.look = v; }); stale(); allLooks(); list(); }); }

  $("f").onchange = $("cf").onchange = async function () {
    for (var file of this.files) {
      try { var img = await createImageBitmap(file); add(img); img.close(); }
      catch (e) { say(hlText("Could not open ", "नहीं खुली: ") + file.name, true); }
    }
    this.value = "";
  };

  /* ---- full screen layers (camera, editor); the phone's back button closes them ---- */
  var layer = null;
  function open(id, closer) {
    layer = { el: $(id), close: closer }; layer.el.classList.remove("hidden"); document.body.style.overflow = "hidden";
    history.pushState({ layer: id }, "");
  }
  function shut() {
    if (!layer) return;
    var l = layer; layer = null; l.el.classList.add("hidden"); document.body.style.overflow = ""; l.close();
  }
  function close() { if (!layer) return; shut(); history.back(); }
  addEventListener("popstate", shut);

  /* ---- editor ---- */
  var cur = null, draft = null, base = null, view = null, grab = null;
  var stage = $("stage");
  function edit(it) {
    cur = it; draft = { src: it.src, turn: it.turn, fine: it.fine, look: it.look, quad: (it.quad || full()).map(function (p) { return p.slice(); }) };
    $("fine").value = draft.fine;
    open("editor", function () { cur = draft = base = view = null; });
    looksHere(); prepare();
  }
  function looksHere() { chips($("elooks"), draft.look, function (v) { draft.look = v; looksHere(); prepare(); }); }
  function prepare() {
    base = turned(scaled(draft.src, 900), draft.turn + draft.fine);
    view = styled(base, draft.look);
    draw();
  }
  function draw() {
    var box = $("fit"), pad = 18;
    var k = Math.min((box.clientWidth - 2 * pad) / view.width, (box.clientHeight - 2 * pad) / view.height);
    var w = view.width * k, h = view.height * k, dpr = window.devicePixelRatio || 1;
    stage.width = Math.round((w + 2 * pad) * dpr); stage.height = Math.round((h + 2 * pad) * dpr);
    stage.style.width = w + 2 * pad + "px"; stage.style.height = h + 2 * pad + "px";
    var g = stage.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.drawImage(view, pad, pad, w, h);
    var p = draft.quad.map(function (q) { return [pad + q[0] * w, pad + q[1] * h]; });
    function path() { p.forEach(function (q, i) { g[i ? "lineTo" : "moveTo"](q[0], q[1]); }); g.closePath(); }
    g.beginPath(); g.rect(pad, pad, w, h); path(); g.fillStyle = "rgba(10,8,30,.55)"; g.fill("evenodd");
    g.beginPath(); path(); g.strokeStyle = "#e0b860"; g.lineWidth = 2; g.stroke();
    p.forEach(function (q) { g.beginPath(); g.arc(q[0], q[1], 11, 0, 7); g.fillStyle = "#fff"; g.fill(); g.lineWidth = 3; g.stroke(); });
    draft.map = { pad: pad, w: w, h: h };
  }
  function point(e) { var r = stage.getBoundingClientRect(), m = draft.map; return [(e.clientX - r.left - m.pad) / m.w, (e.clientY - r.top - m.pad) / m.h]; }
  function clamp(v) { return Math.max(0, Math.min(1, v)); }
  stage.onpointerdown = function (e) {
    var at = point(e), m = draft.map, best = -1, near = 44;
    draft.quad.forEach(function (q, i) { var d = Math.hypot((q[0] - at[0]) * m.w, (q[1] - at[1]) * m.h); if (d < near) { near = d; best = i; } });
    grab = { corner: best, at: at, quad: draft.quad.map(function (p) { return p.slice(); }) };
    stage.setPointerCapture(e.pointerId);
  };
  stage.onpointermove = function (e) {
    if (!grab) return;
    var at = point(e), dx = at[0] - grab.at[0], dy = at[1] - grab.at[1];
    if (grab.corner >= 0) draft.quad[grab.corner] = [clamp(grab.quad[grab.corner][0] + dx), clamp(grab.quad[grab.corner][1] + dy)];
    else {
      var xs = grab.quad.map(function (p) { return p[0]; }), ys = grab.quad.map(function (p) { return p[1]; });
      dx = Math.max(-Math.min.apply(null, xs), Math.min(1 - Math.max.apply(null, xs), dx));
      dy = Math.max(-Math.min.apply(null, ys), Math.min(1 - Math.max.apply(null, ys), dy));
      draft.quad = grab.quad.map(function (p) { return [p[0] + dx, p[1] + dy]; });
    }
    draw();
  };
  stage.onpointerup = stage.onpointercancel = function () { grab = null; };
  $("eleft").onclick = function () { quarter(draft, -1); prepare(); };
  $("eright").onclick = function () { quarter(draft, 1); prepare(); };
  var waiting = 0;
  $("fine").oninput = function () {
    var v = Number(this.value);
    cancelAnimationFrame(waiting); waiting = requestAnimationFrame(function () { if (draft) { draft.fine = v; prepare(); } });
  };
  $("ereset").onclick = function () { draft.quad = full(); draft.fine = 0; $("fine").value = 0; prepare(); };
  $("ecancel").onclick = close;
  $("edone").onclick = function () {
    var whole = draft.quad.every(function (p, i) { return Math.abs(p[0] - full()[i][0]) < 0.005 && Math.abs(p[1] - full()[i][1]) < 0.005; });
    cur.turn = draft.turn; cur.fine = draft.fine; cur.look = draft.look; cur.quad = whole ? null : draft.quad;
    stale(); redraw(cur); close();
  };
  addEventListener("resize", function () { if (draft) draw(); });

  /* ---- make the PDF ---- */
  async function make() {
    $("dl").classList.add("hidden");
    if (!items.length) return say(hlText("Choose a photo first.", "पहले फ़ोटो चुनें।"), true);
    $("go").disabled = true;
    try {
      var pages = [];
      for (var i = 0; i < items.length; i++) {
        say(hlText("Working on page ", "पन्ना बन रहा है ") + (i + 1) + " / " + items.length);
        await new Promise(function (r) { setTimeout(r, 20); });
        var c = render(items[i], 2000);
        var blob = await new Promise(function (r) { c.toBlob(r, "image/jpeg", 0.85); });
        pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height });
      }
      var pdf = new Blob([jpegsToPdf(pages)], { type: "application/pdf" });
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(pdf); $("dl").href = url; $("dl").classList.remove("hidden");
      say(pages.length + hlText(" page PDF ready, ", " पन्ने की PDF तैयार, ") + Math.round(pdf.size / 1024) + " KB");
    } catch (e) { console.error(e); say(hlText("Could not make the PDF. Try fewer photos.", "PDF नहीं बनी। कम फ़ोटो के साथ कोशिश करें।"), true); }
    $("go").disabled = false;
  }
  $("go").onclick = make;

  /* ---- camera ---- */
  var stream = null, opening = false;
  function count() { $("count").textContent = items.length + hlText(" photos", " फ़ोटो"); $("camdone").disabled = !items.length; }
  function stop() { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; $("video").srcObject = null; }
  $("cam").onclick = async function () {
    if (opening || layer) return; opening = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } }, audio: false });
      $("video").srcObject = stream; open("camera", stop); await $("video").play(); count();
    } catch (e) {
      close(); stop();
      if (e.name === "NotAllowedError") say(hlText("Camera permission is off. Allow the camera for this site, or choose photos below.", "कैमरा की अनुमति बंद है। इस साइट को कैमरा की अनुमति दें, या नीचे से फ़ोटो चुनें।"), true);
      else $("cf").click();
    }
    opening = false;
  };
  $("shot").onclick = function () {
    var v = $("video"); if (!v.videoWidth) return;
    add(grabFrame(v)); count();
    v.style.opacity = ".2"; setTimeout(function () { v.style.opacity = ""; }, 120);
  };
  function grabFrame(v) { var c = canvas(v.videoWidth, v.videoHeight); c.getContext("2d").drawImage(v, 0, 0); return c; }
  $("camclose").onclick = close;
  $("camdone").onclick = function () { close(); make().then(function () { $("out").scrollIntoView({ block: "center" }); }); };
  addEventListener("pagehide", stop);

  allLooks();
  $("lang").addEventListener("click", function () { allLooks(); list(); });
})();
