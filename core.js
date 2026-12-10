/* Pure helpers, shared by the tool pages and the tests. */
function emiCalc(amount, yearlyRate, months) {
  if (!(amount > 0) || !(months > 0) || !(yearlyRate >= 0)) return null;
  var r = yearlyRate / 1200;
  var emi = r === 0 ? amount / months : amount * r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1);
  return { emi: emi, total: emi * months, interest: emi * months - amount };
}
/* images: [{jpeg: Uint8Array, w: px, h: px}] -> Uint8Array of a PDF with one A4 page per image */
function jpegsToPdf(images) {
  var enc = new TextEncoder(), parts = [], offsets = [], length = 0;
  function push(x) { var b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); length += b.length; }
  function obj(n, head, stream) {
    offsets[n] = length;
    push(n + " 0 obj\n" + head + "\n");
    if (stream) { push("stream\n"); push(stream); push("\nendstream\n"); }
    push("endobj\n");
  }
  var count = images.length, total = 2 + count * 3, kids = [];
  for (var i = 0; i < count; i++) kids.push((3 + i * 3) + " 0 R");
  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Count " + count + " /Kids [" + kids.join(" ") + "] >>");
  images.forEach(function (im, i) {
    var page = 3 + i * 3, wide = im.w > im.h, W = wide ? 842 : 595, H = wide ? 595 : 842, m = 20;
    var s = Math.min((W - 2 * m) / im.w, (H - 2 * m) / im.h), w = im.w * s, h = im.h * s;
    var draw = enc.encode("q " + w.toFixed(2) + " 0 0 " + h.toFixed(2) + " " + ((W - w) / 2).toFixed(2) + " " + ((H - h) / 2).toFixed(2) + " cm /Im Do Q");
    obj(page, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /XObject << /Im " + (page + 2) + " 0 R >> >> /Contents " + (page + 1) + " 0 R >>");
    obj(page + 1, "<< /Length " + draw.length + " >>", draw);
    obj(page + 2, "<< /Type /XObject /Subtype /Image /Width " + im.w + " /Height " + im.h + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + im.jpeg.length + " >>", im.jpeg);
  });
  var xref = length;
  push("xref\n0 " + (total + 1) + "\n0000000000 65535 f \n");
  for (var n = 1; n <= total; n++) push(String(offsets[n]).padStart(10, "0") + " 00000 n \n");
  push("trailer\n<< /Size " + (total + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF");
  var out = new Uint8Array(length), at = 0;
  parts.forEach(function (p) { out.set(p, at); at += p.length; });
  return out;
}
/* "1-3, 5" with 8 pages -> [0,1,2,4]; null if anything is wrong */
function parseRanges(text, pages) {
  var out = [], parts = String(text).split(",");
  for (var i = 0; i < parts.length; i++) {
    var m = parts[i].trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) return null;
    var a = +m[1], b = m[2] ? +m[2] : a;
    if (a < 1 || b < a || b > pages) return null;
    for (var n = a; n <= b; n++) if (out.indexOf(n - 1) < 0) out.push(n - 1);
  }
  return out.length ? out : null;
}
if (typeof module !== "undefined") module.exports = { emiCalc: emiCalc, jpegsToPdf: jpegsToPdf, parseRanges: parseRanges };
