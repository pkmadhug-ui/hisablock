/* Small helpers for the converters: zip read/write, Office files, PDF text layout.  No libraries. */
(function (root) {
  var enc = new TextEncoder(), dec = new TextDecoder();
  var CRC = new Uint32Array(256).map(function (_, n) { for (var k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  function crc(b) { var c = -1; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
  function le(n, len) { var a = new Uint8Array(len); for (var i = 0; i < len; i++) a[i] = (n / Math.pow(256, i)) & 255; return a; }
  function cat(list) { var n = list.reduce(function (s, a) { return s + a.length; }, 0), out = new Uint8Array(n), o = 0; list.forEach(function (a) { out.set(a, o); o += a.length; }); return out; }

  /* files: [[name, string or bytes]] -> zip bytes (stored, not compressed) */
  function zip(files) {
    var parts = [], dir = [], offset = 0;
    files.forEach(function (f) {
      var name = enc.encode(f[0]), data = typeof f[1] === "string" ? enc.encode(f[1]) : f[1], c = crc(data);
      var meta = [le(20, 2), le(0x800, 2), le(0, 2), le(0, 2), le(0x5d8d, 2), le(c, 4), le(data.length, 4), le(data.length, 4), le(name.length, 2), le(0, 2)];
      var head = cat([le(0x04034b50, 4)].concat(meta, [name]));
      dir.push(cat([le(0x02014b50, 4), le(20, 2)].concat(meta, [le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(offset, 4), name])));
      parts.push(head, data); offset += head.length + data.length;
    });
    var cd = cat(dir);
    return cat(parts.concat([cd, le(0x06054b50, 4), le(0, 4), le(files.length, 2), le(files.length, 2), le(cd.length, 4), le(offset, 4), le(0, 2)]));
  }

  async function unzip(bytes) {
    var v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), e = bytes.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("not a zip file");
    var n = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true), out = {};
    for (var i = 0; i < n; i++) {
      var method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), at = v.getUint32(p + 42, true);
      var name = dec.decode(bytes.subarray(p + 46, p + 46 + nl));
      var start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = bytes.subarray(start, start + size);
      out[name] = method === 0 ? raw : new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
      p += 46 + nl + xl + cl;
    }
    return out;
  }

  function x(s) { return String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  var XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  var R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  var PR = "http://schemas.openxmlformats.org/package/2006/relationships";
  var CT = "application/vnd.openxmlformats-officedocument.";
  function rels(list) { return XML + '<Relationships xmlns="' + PR + '">' + list.map(function (r, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="' + R + "/" + r[0] + '" Target="' + r[1] + '"/>'; }).join("") + "</Relationships>"; }
  function types(over) { return XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/>' + over.map(function (o) { return '<Override PartName="' + o[0] + '" ContentType="' + CT + o[1] + '+xml"/>'; }).join("") + "</Types>"; }

  /* pages: [[{text, size}]] */
  function docx(pages) {
    var body = pages.map(function (paras, i) {
      return paras.map(function (p, k) {
        var half = Math.max(16, Math.min(72, Math.round((p.size || 11) * 2)));
        var runs = String(p.text).split("\t").map(function (s) { return '<w:t xml:space="preserve">' + x(s) + "</w:t>"; }).join("<w:tab/>");
        return "<w:p><w:pPr>" + (i && !k ? "<w:pageBreakBefore/>" : "") + '<w:spacing w:after="120"/></w:pPr><w:r><w:rPr>' + (half >= 28 ? "<w:b/>" : "") + '<w:sz w:val="' + half + '"/><w:szCs w:val="' + half + '"/></w:rPr>' + runs + "</w:r></w:p>";
      }).join("");
    }).join("");
    return zip([
      ["[Content_Types].xml", types([["/word/document.xml", "wordprocessingml.document.main"]])],
      ["_rels/.rels", rels([["officeDocument", "word/document.xml"]])],
      ["word/document.xml", XML + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>']
    ]);
  }

  function colName(i) { var s = ""; i++; while (i) { s = String.fromCharCode(65 + (i - 1) % 26) + s; i = Math.floor((i - 1) / 26); } return s; }
  /* sheets: [rows], row = [cell text] */
  function xlsx(sheets) {
    var files = [
      ["[Content_Types].xml", types([["/xl/workbook.xml", "spreadsheetml.sheet.main"]].concat(sheets.map(function (_, i) { return ["/xl/worksheets/sheet" + (i + 1) + ".xml", "spreadsheetml.worksheet"]; })))],
      ["_rels/.rels", rels([["officeDocument", "xl/workbook.xml"]])],
      ["xl/workbook.xml", XML + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + R + '"><sheets>' + sheets.map(function (_, i) { return '<sheet name="Page ' + (i + 1) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join("") + "</sheets></workbook>"],
      ["xl/_rels/workbook.xml.rels", rels(sheets.map(function (_, i) { return ["worksheet", "worksheets/sheet" + (i + 1) + ".xml"]; }))]
    ];
    sheets.forEach(function (rows, s) {
      var wide = [];
      var data = rows.map(function (row, r) {
        return '<row r="' + (r + 1) + '">' + row.map(function (val, c) {
          if (val === undefined || val === "") return "";
          wide[c] = Math.min(60, Math.max(wide[c] || 8, String(val).length + 2));
          var ref = colName(c) + (r + 1), num = String(val).replace(/,/g, "");
          /* long ids, phone numbers and leading zeros stay as text */
          if (/^-?(0|[1-9]\d{0,8})(\.\d+)?$/.test(num) && (val.indexOf(",") < 0 || /^-?\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(val))) return '<c r="' + ref + '"><v>' + num + "</v></c>";
          return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + x(val) + "</t></is></c>";
        }).join("") + "</row>";
      }).join("");
      var cols = wide.length ? "<cols>" + Array.from(wide, function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (w || 8) + '" customWidth="1"/>'; }).join("") + "</cols>" : "";
      files.push(["xl/worksheets/sheet" + (s + 1) + ".xml", XML + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + cols + "<sheetData>" + data + "</sheetData></worksheet>"]);
    });
    return zip(files);
  }

  /* slides: [{jpeg, w, h}] with w, h in points; each page becomes a picture on a slide */
  function pptx(slides) {
    var NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="' + R + '" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
    var EMU = 12700, W = Math.round(slides[0].w * EMU), H = Math.round(slides[0].h * EMU);
    var tree = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>';
    var clr = '<a:srgbClr val="', font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
    var fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>', line = '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>', effect = "<a:effectStyle><a:effectLst/></a:effectStyle>";
    var theme = XML + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="t"><a:themeElements><a:clrScheme name="c">' +
      [["dk1", "000000"], ["lt1", "FFFFFF"], ["dk2", "1F497D"], ["lt2", "EEECE1"], ["accent1", "4F81BD"], ["accent2", "C0504D"], ["accent3", "9BBB59"], ["accent4", "8064A2"], ["accent5", "4BACC6"], ["accent6", "F79646"], ["hlink", "0000FF"], ["folHlink", "800080"]].map(function (c) { return "<a:" + c[0] + ">" + clr + c[1] + '"/></a:' + c[0] + ">"; }).join("") +
      '</a:clrScheme><a:fontScheme name="f"><a:majorFont>' + font + "</a:majorFont><a:minorFont>" + font + '</a:minorFont></a:fontScheme><a:fmtScheme name="s"><a:fillStyleLst>' + fill + fill + fill + "</a:fillStyleLst><a:lnStyleLst>" + line + line + line + "</a:lnStyleLst><a:effectStyleLst>" + effect + effect + effect + "</a:effectStyleLst><a:bgFillStyleLst>" + fill + fill + fill + "</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>";
    var files = [
      ["[Content_Types].xml", types([["/ppt/presentation.xml", "presentationml.presentation.main"], ["/ppt/slideMasters/slideMaster1.xml", "presentationml.slideMaster"], ["/ppt/slideLayouts/slideLayout1.xml", "presentationml.slideLayout"], ["/ppt/theme/theme1.xml", "theme"]].concat(slides.map(function (_, i) { return ["/ppt/slides/slide" + (i + 1) + ".xml", "presentationml.slide"]; })))],
      ["_rels/.rels", rels([["officeDocument", "ppt/presentation.xml"]])],
      ["ppt/presentation.xml", XML + "<p:presentation " + NS + '><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>' + slides.map(function (_, i) { return '<p:sldId id="' + (256 + i) + '" r:id="rId' + (i + 2) + '"/>'; }).join("") + '</p:sldIdLst><p:sldSz cx="' + W + '" cy="' + H + '"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'],
      ["ppt/_rels/presentation.xml.rels", rels([["slideMaster", "slideMasters/slideMaster1.xml"]].concat(slides.map(function (_, i) { return ["slide", "slides/slide" + (i + 1) + ".xml"]; })))],
      ["ppt/slideMasters/slideMaster1.xml", XML + "<p:sldMaster " + NS + "><p:cSld><p:spTree>" + tree + '</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'],
      ["ppt/slideMasters/_rels/slideMaster1.xml.rels", rels([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]])],
      ["ppt/slideLayouts/slideLayout1.xml", XML + "<p:sldLayout " + NS + ' type="blank"><p:cSld><p:spTree>' + tree + "</p:spTree></p:cSld></p:sldLayout>"],
      ["ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels([["slideMaster", "../slideMasters/slideMaster1.xml"]])],
      ["ppt/theme/theme1.xml", theme]
    ];
    slides.forEach(function (s, i) {
      var k = Math.min(W / (s.w * EMU), H / (s.h * EMU)), cx = Math.round(s.w * EMU * k), cy = Math.round(s.h * EMU * k), n = i + 1;
      files.push(["ppt/slides/slide" + n + ".xml", XML + "<p:sld " + NS + "><p:cSld><p:spTree>" + tree + '<p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ' + n + '"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' + Math.round((W - cx) / 2) + '" y="' + Math.round((H - cy) / 2) + '"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:spTree></p:cSld></p:sld>']);
      files.push(["ppt/slides/_rels/slide" + n + ".xml.rels", rels([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["image", "../media/page" + n + ".jpeg"]])]);
      files.push(["ppt/media/page" + n + ".jpeg", s.jpeg]);
    });
    return zip(files);
  }

  /* text items of a PDF page -> lines of cells.  item: {s, x, y, w, h} */
  function layout(items) {
    var lines = [];
    items.slice().sort(function (a, b) { return a.y - b.y || a.x - b.x; }).forEach(function (it) {
      var last = lines[lines.length - 1];
      if (last && Math.abs(it.y - last.y) < Math.max(it.h, last.h) * 0.5) { last.items.push(it); last.h = Math.max(last.h, it.h); }
      else lines.push({ y: it.y, h: it.h, items: [it] });
    });
    lines.forEach(function (l) {
      l.cells = [];
      l.items.sort(function (a, b) { return a.x - b.x; }).forEach(function (it) {
        if (!it.s.trim()) return;
        var c = l.cells[l.cells.length - 1], gap = c ? it.x - c.end : 0;
        if (c && gap < l.h * 0.9) { c.text += (gap > l.h * 0.15 && !/\s$/.test(c.text) ? " " : "") + it.s; c.end = it.x + it.w; }
        else l.cells.push({ x: it.x, end: it.x + it.w, text: it.s });
      });
      l.cells = l.cells.filter(function (c) { c.text = c.text.trim(); return c.text; });
    });
    return lines.filter(function (l) { return l.cells.length; });
  }
  function paragraphs(lines) {
    var out = [], prev = null;
    lines.forEach(function (l) {
      var text = l.cells.map(function (c) { return c.text; }).join("\t"), p = out[out.length - 1];
      var same = prev && l.cells.length === 1 && prev.cells.length === 1 && Math.abs(l.h - prev.h) < 1.5 && l.y - prev.y < l.h * 1.7 && !/[.:?!।]$/.test(prev.cells[0].text) && Math.abs(l.cells[0].x - prev.cells[0].x) < l.h * 3 && prev.cells[0].end - prev.cells[0].x > l.h * 20;
      if (same) p.text += " " + text; else out.push({ text: text, size: Math.round(l.h) });
      prev = l;
    });
    return out;
  }
  function table(lines) {
    var cols = [];
    lines.filter(function (l) { return l.cells.length > 1; }).forEach(function (l) { l.cells.forEach(function (c) { cols.push(c.x); }); });
    cols.sort(function (a, b) { return a - b; });
    cols = cols.filter(function (v, i) { return !i || v - cols[i - 1] > 8; });
    if (!cols.length) cols = [0];
    return lines.map(function (l) {
      var row = [];
      l.cells.forEach(function (c) { var i = 0; while (i + 1 < cols.length && cols[i + 1] <= c.x + 8) i++; row[i] = row[i] ? row[i] + " " + c.text : c.text; });
      return Array.from(row, function (v) { return v || ""; });
    });
  }

  /* ---- Word and Excel to HTML (browser only: needs DOMParser) ---- */
  function parse(bytes) { return new DOMParser().parseFromString(dec.decode(bytes), "application/xml"); }
  function kids(e, name) { return e ? Array.from(e.children).filter(function (c) { return !name || c.localName === name; }) : []; }
  function kid(e, name) { return kids(e, name)[0]; }
  function all(e, name) { return e ? Array.from(e.getElementsByTagNameNS("*", name)) : []; }
  function at(e, name) { if (!e) return null; var a = Array.from(e.attributes).find(function (a) { return a.localName === name; }); return a ? a.value : null; }
  function relMap(bytes) { var m = {}; if (bytes) all(parse(bytes), "Relationship").forEach(function (r) { m[r.getAttribute("Id")] = r.getAttribute("Target"); }); return m; }
  function b64(bytes) { var s = ""; for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }

  async function docxToHtml(bytes) {
    var z = await unzip(bytes);
    if (!z["word/document.xml"]) throw new Error("not a docx");
    var links = relMap(z["word/_rels/document.xml.rels"]);
    function on(pr, n) { var e = kid(pr, n); return !!e && !/^(0|false|none)$/.test(at(e, "val") || ""); }
    function run(r) {
      var pr = kid(r, "rPr"), inner = "";
      kids(r).forEach(function (c) {
        if (c.localName === "t") inner += x(c.textContent);
        else if (c.localName === "tab") inner += "&emsp;&emsp;";
        else if (c.localName === "br") inner += at(c, "type") === "page" ? '<div style="break-after:page"></div>' : "<br>";
        else if (c.localName === "drawing") all(c, "blip").forEach(function (b) {
          var path = "word/" + String(links[at(b, "embed")] || "").replace(/^\/?(word\/)?/, ""), img = z[path];
          if (img && /\.(png|jpe?g|gif|bmp)$/i.test(path)) inner += '<img src="data:image/' + path.split(".").pop().toLowerCase().replace("jpg", "jpeg") + ";base64," + b64(img) + '">';
        });
      });
      if (!inner) return "";
      var css = "", size = at(kid(pr, "sz"), "val"), color = at(kid(pr, "color"), "val");
      if (size) css += "font-size:" + Number(size) / 2 + "pt;";
      if (/^[0-9a-f]{6}$/i.test(color || "")) css += "color:#" + color + ";";
      if (on(pr, "b")) css += "font-weight:700;";
      if (on(pr, "i")) css += "font-style:italic;";
      if (on(pr, "u")) css += "text-decoration:underline;";
      return css ? '<span style="' + css + '">' + inner + "</span>" : inner;
    }
    function inline(e) {
      return kids(e).map(function (c) {
        if (c.localName === "r") return run(c);
        if (/^(hyperlink|ins|smartTag|sdt|sdtContent|fldSimple)$/.test(c.localName)) return inline(c);
        return "";
      }).join("");
    }
    function block(e) {
      return kids(e).map(function (c) {
        if (c.localName === "p") {
          var pr = kid(c, "pPr"), style = at(kid(pr, "pStyle"), "val") || "", j = at(kid(pr, "jc"), "val");
          var tag = /^(Title|Heading1)$/i.test(style) ? "h1" : /^Heading2$/i.test(style) ? "h2" : /^Heading/i.test(style) ? "h3" : "p";
          var list = kid(pr, "numPr") || /^List(Bullet|Number)/i.test(style), align = j === "center" ? "center" : j === "right" || j === "end" ? "right" : j === "both" ? "justify" : "";
          return "<" + tag + (list ? ' class="li"' : "") + (align ? ' style="text-align:' + align + '"' : "") + ">" + (inline(c) || "&nbsp;") + "</" + tag + ">";
        }
        if (c.localName === "tbl") return "<table>" + kids(c, "tr").map(function (tr) {
          return "<tr>" + kids(tr, "tc").map(function (tc) { var span = at(kid(kid(tc, "tcPr"), "gridSpan"), "val"); return "<td" + (span ? ' colspan="' + Number(span) + '"' : "") + ">" + block(tc) + "</td>"; }).join("") + "</tr>";
        }).join("") + "</table>";
        if (c.localName === "sdt" || c.localName === "sdtContent") return block(c);
        return "";
      }).join("");
    }
    return block(all(parse(z["word/document.xml"]), "body")[0]);
  }

  function csvRows(text) {
    var rows = [[]], cell = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ",") { rows[rows.length - 1].push(cell); cell = ""; }
      else if (c === "\n") { rows[rows.length - 1].push(cell); cell = ""; rows.push([]); }
      else if (c !== "\r") cell += c;
    }
    rows[rows.length - 1].push(cell);
    if (rows.length > 1 && rows[rows.length - 1].join("") === "") rows.pop();
    return rows;
  }

  function colIndex(ref) { var n = 0; ref.replace(/[^A-Z]/g, "").split("").forEach(function (c) { n = n * 26 + c.charCodeAt(0) - 64; }); return n - 1; }
  function shown(v, fmt, code) {
    var n = Number(v);
    var isDate = (fmt >= 14 && fmt <= 22) || (fmt >= 45 && fmt <= 47) || /[dy]/i.test((code || "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, ""));
    if (isDate && n > 0) {
      var d = new Date(Math.round((n - 25569) * 86400000)), z = function (a) { return String(a).padStart(2, "0"); };
      return z(d.getUTCDate()) + "-" + z(d.getUTCMonth() + 1) + "-" + d.getUTCFullYear();
    }
    if (fmt === 9 || fmt === 10 || /%/.test(code || "")) return (n * 100).toFixed(fmt === 9 ? 0 : 2) + "%";
    if (fmt === 2 || fmt === 4 || /0\.00/.test(code || "")) return n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: fmt !== 2 });
    if (fmt === 3 || /#,##0/.test(code || "")) return Math.round(n).toLocaleString("en-IN");
    return String(Math.round(n * 1e9) / 1e9);
  }

  /* -> [{name, rows: [[{text, num, span, rows, skip}]], widths}] */
  async function xlsxRead(bytes) {
    var z = await unzip(bytes);
    if (!z["xl/workbook.xml"]) throw new Error("not an xlsx");
    var links = relMap(z["xl/_rels/workbook.xml.rels"]);
    var shared = z["xl/sharedStrings.xml"] ? all(parse(z["xl/sharedStrings.xml"]), "si").map(function (si) { return all(si, "t").filter(function (t) { return t.parentNode.localName !== "rPh"; }).map(function (t) { return t.textContent; }).join(""); }) : [];
    var xfs = [], codes = {};
    if (z["xl/styles.xml"]) {
      var st = parse(z["xl/styles.xml"]);
      all(st, "numFmt").forEach(function (f) { codes[f.getAttribute("numFmtId")] = f.getAttribute("formatCode"); });
      xfs = kids(all(st, "cellXfs")[0], "xf").map(function (f) { return Number(f.getAttribute("numFmtId") || 0); });
    }
    var out = [];
    all(parse(z["xl/workbook.xml"]), "sheet").forEach(function (s) {
      if (s.getAttribute("state") && s.getAttribute("state") !== "visible") return;
      var path = String(links[at(s, "id")] || "").replace(/^\/?(xl\/)?/, "xl/");
      if (!z[path]) return;
      var doc = parse(z[path]), rows = [], widths = [];
      all(doc, "col").forEach(function (c) { for (var i = Number(c.getAttribute("min")) - 1; i < Math.min(60, Number(c.getAttribute("max"))); i++) widths[i] = Number(c.getAttribute("width")); });
      all(doc, "row").slice(0, 5000).forEach(function (r, k) {
        var ri = Number(r.getAttribute("r") || k + 1) - 1, row = rows[ri] = rows[ri] || [];
        kids(r, "c").forEach(function (c, ci) {
          var col = c.getAttribute("r") ? colIndex(c.getAttribute("r")) : ci, type = c.getAttribute("t"), v = kid(c, "v"), text = "", num = false;
          if (type === "s") text = shared[Number(v && v.textContent)] || "";
          else if (type === "inlineStr") text = all(c, "t").map(function (t) { return t.textContent; }).join("");
          else if (v) {
            if (type === "b") text = v.textContent === "1" ? "TRUE" : "FALSE";
            else if (type === "str" || type === "e") text = v.textContent;
            else { var f = xfs[Number(c.getAttribute("s") || 0)] || 0; text = shown(v.textContent, f, codes[f]); num = true; }
          }
          row[col] = { text: text, num: num };
        });
      });
      all(doc, "mergeCell").forEach(function (m) {
        var p = m.getAttribute("ref").split(":"), c1 = colIndex(p[0]), c2 = colIndex(p[1]), r1 = Number(p[0].replace(/\D/g, "")) - 1, r2 = Math.min(rows.length, Number(p[1].replace(/\D/g, ""))) - 1;
        for (var r = r1; r <= r2; r++) for (var c = c1; c <= c2; c++) { rows[r] = rows[r] || []; rows[r][c] = rows[r][c] || { text: "" }; if (r > r1 || c > c1) rows[r][c].skip = true; }
        if (r2 >= r1) { rows[r1][c1].span = c2 - c1 + 1; rows[r1][c1].rows = r2 - r1 + 1; }
      });
      out.push({ name: s.getAttribute("name"), rows: rows, widths: widths });
    });
    return out;
  }

  function sheetsHtml(sheets) {
    return sheets.map(function (s, i) {
      var cols = s.rows.reduce(function (m, r) { return Math.max(m, r ? r.length : 0); }, 0), body = "";
      for (var r = 0; r < s.rows.length; r++) {
        var row = s.rows[r] || [];
        body += "<tr>";
        for (var c = 0; c < cols; c++) {
          var cell = row[c] || { text: "" };
          if (cell.skip) continue;
          body += "<td" + (cell.num ? ' class="n"' : "") + (cell.span > 1 ? ' colspan="' + cell.span + '"' : "") + (cell.rows > 1 ? ' rowspan="' + cell.rows + '"' : "") + ">" + (x(cell.text).replace(/\n/g, "<br>") || "&nbsp;") + "</td>";
        }
        body += "</tr>";
      }
      var group = "";
      for (var k = 0; k < cols; k++) group += '<col style="width:' + Math.round((s.widths[k] || 9) * 7) + 'px">';
      return "<section" + (i ? ' style="break-before:page"' : "") + ">" + (sheets.length > 1 ? "<h3>" + x(s.name) + "</h3>" : "") + '<table class="sheet"><colgroup>' + group + "</colgroup>" + body + "</table></section>";
    }).join("");
  }

  root.HL = { zip: zip, unzip: unzip, docx: docx, xlsx: xlsx, pptx: pptx, layout: layout, paragraphs: paragraphs, table: table, docxToHtml: docxToHtml, xlsxRead: xlsxRead, sheetsHtml: sheetsHtml, csvRows: csvRows, escape: x };
  if (typeof module !== "undefined") module.exports = root.HL;
})(typeof window !== "undefined" ? window : globalThis);
