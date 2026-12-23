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
  /* Scanner looks for photos of paper: "auto" (Magic color), "gray" and "bw" (Photocopy).
     scanLook(pixels RGBA, width, height, name) changes the pixels in place. */
  function scanLook(p, W, H, name) {
    function ease(a, b, v) { var t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
    function lum(r, g, b) { return r * 0.3 + g * 0.59 + b * 0.11; }
    var N = W * H, i, x, y, k;

    /* 1. general paper colour of the whole photo: the bright part of the page, without the few brightest glare pixels */
    var hist = new Uint32Array(256), jump = Math.max(1, Math.round(Math.sqrt(N / 200000))), n = 0;
    for (y = 0; y < H; y += jump) for (x = 0; x < W; x += jump) { i = (y * W + x) * 4; hist[lum(p[i], p[i + 1], p[i + 2]) | 0]++; n++; }
    function level(part) { var s = 0, v = 255; while (v > 0 && (s += hist[v]) < n * part) v--; return v; }
    var hi = level(0.03), lo = level(0.35), ref = Math.max(60, level(0.18)), tint = [0, 0, 0], m = 0;
    for (y = 0; y < H; y += jump) for (x = 0; x < W; x += jump) {
      i = (y * W + x) * 4; var v = lum(p[i], p[i + 1], p[i + 2]);
      if (v < lo || v > hi) continue;
      tint[0] += p[i]; tint[1] += p[i + 1]; tint[2] += p[i + 2]; m++;
    }
    var tl = m ? lum(tint[0], tint[1], tint[2]) / m : 1;
    /* lamp light is yellow or blue by a limited amount; stronger than that means the paper itself is coloured */
    tint = tint.map(function (t) { return m ? Math.max(0.62, Math.min(1.25, t / m / tl)) : 1; });

    /* 2. colour of the bare paper in every small area (shadows, folds, uneven light) */
    var step = Math.max(8, Math.round(Math.max(W, H) / 56)), cw = Math.ceil(W / step) + 1, ch = Math.ceil(H / step) + 1;
    var cells = new Float32Array(cw * ch * 3), good = new Uint8Array(cw * ch), hop = Math.max(1, Math.round(step / 10));
    for (var cy = 0; cy < ch; cy++) for (var cx = 0; cx < cw; cx++) {
      var bins = new Float32Array(64 * 4), seen = 0, okay = 0;
      for (y = Math.max(0, cy * step - step); y < Math.min(H, cy * step + step); y += hop) for (x = Math.max(0, cx * step - step); x < Math.min(W, cx * step + step); x += hop) {
        i = (y * W + x) * 4; seen++;
        var r = p[i] / tint[0], g = p[i + 1] / tint[1], b = p[i + 2] / tint[2], l = lum(r, g, b);
        if (l < ref * 0.36 || Math.max(r, g, b) - Math.min(r, g, b) > 10 + l * 0.13) continue;
        k = Math.min(63, l >> 2) * 4; bins[k]++; bins[k + 1] += p[i]; bins[k + 2] += p[i + 1]; bins[k + 3] += p[i + 2]; okay++;
      }
      if (!seen || okay < Math.max(6, seen * 0.1)) continue;
      var skip = okay * 0.08, take = okay * 0.3, got = 0, sum = [0, 0, 0];
      for (k = 63; k >= 0 && got < take; k--) {
        var c = bins[k * 4]; if (!c) continue;
        if (skip >= c) { skip -= c; continue; }
        skip = 0; got += c; sum[0] += bins[k * 4 + 1]; sum[1] += bins[k * 4 + 2]; sum[2] += bins[k * 4 + 3];
      }
      if (!got) continue;
      /* paper only changes in brightness; a patch with its own colour is part of a picture */
      var sl = lum(sum[0] / tint[0], sum[1] / tint[1], sum[2] / tint[2]) || 1, off = 0;
      for (k = 0; k < 3; k++) off = Math.max(off, Math.abs(sum[k] / tint[k] / sl - 1));
      if (off > 0.085) continue;
      i = cy * cw + cx; good[i] = 1; for (k = 0; k < 3; k++) cells[i * 3 + k] = sum[k] / got;
    }
    function cellLum(j) { return lum(cells[j * 3], cells[j * 3 + 1], cells[j * 3 + 2]); }
    /* an area far darker than the paper around it is a printed grey block or picture, not a shadow */
    var bright = new Float32Array(cw * ch), reach = 3;
    for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) {
      var best = 0;
      for (var dy = -reach; dy <= reach; dy++) for (var dx = -reach; dx <= reach; dx++) {
        var yy = y + dy, xx = x + dx; if (yy < 0 || xx < 0 || yy >= ch || xx >= cw || !good[yy * cw + xx]) continue;
        best = Math.max(best, cellLum(yy * cw + xx));
      }
      bright[y * cw + x] = best;
    }
    var any = 0;
    for (i = 0; i < cw * ch; i++) { if (good[i] && cellLum(i) < bright[i] * 0.58) good[i] = 0; any += good[i]; }
    if (!any) for (i = 0; i < cw * ch; i++) { good[i] = 1; for (k = 0; k < 3; k++) cells[i * 3 + k] = ref * tint[k]; }
    /* areas without bare paper take it from their neighbours, ring by ring */
    for (var left = 1; left;) {
      left = 0; var next = good.slice(), moved = 0;
      for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) {
        i = y * cw + x; if (good[i]) continue;
        var w = 0, s0 = 0, s1 = 0, s2 = 0;
        for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) {
          yy = y + dy; xx = x + dx; if (yy < 0 || xx < 0 || yy >= ch || xx >= cw) continue;
          var j = yy * cw + xx; if (!good[j]) continue;
          w++; s0 += cells[j * 3]; s1 += cells[j * 3 + 1]; s2 += cells[j * 3 + 2];
        }
        if (w) { cells[i * 3] = s0 / w; cells[i * 3 + 1] = s1 / w; cells[i * 3 + 2] = s2 / w; next[i] = 1; moved = 1; } else left = 1;
      }
      good = next; if (!moved) break;
    }
    var soft = new Float32Array(cells.length);
    for (y = 0; y < ch; y++) for (x = 0; x < cw; x++) for (k = 0; k < 3; k++) {
      var total = 0, weight = 0;
      for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) {
        yy = Math.max(0, Math.min(ch - 1, y + dy)); xx = Math.max(0, Math.min(cw - 1, x + dx));
        var q = (2 - Math.abs(dx)) * (2 - Math.abs(dy)); total += cells[(yy * cw + xx) * 3 + k] * q; weight += q;
      }
      soft[(y * cw + x) * 3 + k] = total / weight;
    }

    /* 3. every pixel compared with its paper: 1 = paper, 0 = black */
    var L = new Float32Array(N), C = new Float32Array(N * 3), dark = new Uint32Array(101);
    for (y = 0; y < H; y++) {
      var gy = y / step, y0 = gy | 0, fy = gy - y0, a0 = y0 * cw, b0 = Math.min(ch - 1, y0 + 1) * cw;
      for (x = 0; x < W; x++) {
        var gx = x / step, x0 = gx | 0, fx = gx - x0, x1 = Math.min(cw - 1, x0 + 1); i = y * W + x;
        for (k = 0; k < 3; k++) {
          var top = soft[(a0 + x0) * 3 + k] * (1 - fx) + soft[(a0 + x1) * 3 + k] * fx, low = soft[(b0 + x0) * 3 + k] * (1 - fx) + soft[(b0 + x1) * 3 + k] * fx;
          C[i * 3 + k] = Math.min(1.12, p[i * 4 + k] / Math.max(24, top * (1 - fy) + low * fy));
        }
        L[i] = lum(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]); dark[Math.min(100, L[i] * 100 | 0)]++;
      }
    }
    /* the darkest ink of this photo becomes real black */
    var ink = 0; for (var count = 0; ink < 45 && (count += dark[ink]) < N * 0.012; ink++);
    ink = Math.max(0.04, Math.min(0.42, ink / 100));

    /* box blur through running sums */
    function blur(from, radius) {
      var mid = new Float32Array(N), out = new Float32Array(N), s, size = radius * 2 + 1;
      for (var y = 0; y < H; y++) {
        var row = y * W; s = 0;
        for (var x = -radius; x <= radius; x++) s += from[row + Math.max(0, Math.min(W - 1, x))];
        for (x = 0; x < W; x++) { mid[row + x] = s / size; s += from[row + Math.min(W - 1, x + radius + 1)] - from[row + Math.max(0, x - radius)]; }
      }
      for (x = 0; x < W; x++) {
        s = 0;
        for (y = -radius; y <= radius; y++) s += mid[Math.max(0, Math.min(H - 1, y)) * W + x];
        for (y = 0; y < H; y++) { out[y * W + x] = s / size; s += mid[Math.min(H - 1, y + radius + 1) * W + x] - mid[Math.max(0, y - radius) * W + x]; }
      }
      return out;
    }
    var near = blur(L, Math.max(1, Math.round(Math.max(W, H) / 1100)));

    /* 4a. Photocopy: crisp black on clean white, the limit follows the surroundings */
    if (name === "bw") {
      var around = blur(L, Math.max(6, Math.round(Math.max(W, H) / 70)));
      for (i = 0; i < N; i++) {
        /* coloured ink copies darker than its plain brightness */
        var least = Math.min(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]), t = L[i] + (L[i] - near[i]) * 1.3;
        t = t * 0.65 + (least + (L[i] - near[i])) * 0.35;
        var limit = Math.max(0.6, Math.min(0.8, around[i] * 0.84)), o = 255 * ease(limit - 0.17, limit + 0.1, t);
        /* light colour fills become an even grey, like on a real copy */
        var fill = ease(0.4, 0.55, L[i]) * ease(0.1, 0.24, Math.max(C[i * 3], C[i * 3 + 1], C[i * 3 + 2]) - least) * (1 - ease(0.76, 0.88, around[i]));
        o += (255 * Math.min(1, Math.max(0, (L[i] - 0.15) / 0.85)) - o) * fill;
        /* grain on empty paper is not ink */
        o += (255 - o) * ease(0.92, 0.96, near[i]);
        p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = o;
      }
      return;
    }

    /* 4b. Magic color and Gray */
    var colour = name !== "gray";
    for (i = 0; i < N; i++) {
      var R = C[i * 3], G = C[i * 3 + 1], B = C[i * 3 + 2], light = L[i], chroma = Math.max(R, G, B) - Math.min(R, G, B);
      var edge = light - near[i], sharp = light + edge * 1.1 * ease(0.012, 0.05, Math.abs(edge));
      var paper = (1 - ease(0.07, 0.2, 1 - near[i])) * (1 - ease(0.07, 0.2, 1 - light)) * (1 - ease(0.05, 0.13, chroma));
      /* stretch from ink to paper; coloured ink keeps its own depth so red stays red and not pink */
      var tinted = ease(0.05, 0.16, chroma), black = colour ? ink + (Math.min(ink, 0.15) - ink) * tinted : ink, span = 0.95 - black;
      var tone = Math.pow(Math.max(0, Math.min(1, (sharp - black) / span)), 1.18 - 0.1 * tinted);
      if (!colour) { p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = (tone + (1 - tone) * paper) * 255; continue; }
      /* black ink stays neutral, real colours get richer */
      var rich = ease(0.035, 0.12, chroma) * 1.3 / span;
      R = tone + (R - light) * rich; G = tone + (G - light) * rich; B = tone + (B - light) * rich;
      p[i * 4] = (R + (1 - R) * paper) * 255; p[i * 4 + 1] = (G + (1 - G) * paper) * 255; p[i * 4 + 2] = (B + (1 - B) * paper) * 255;
    }
  }
  function styled(src, name) {
    if (name === "orig") return src;
    var W = src.width, H = src.height, out = canvas(W, H), g = out.getContext("2d");
    g.drawImage(src, 0, 0);
    var img = g.getImageData(0, 0, W, H);
    scanLook(img.data, W, H, name);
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
