// Takes one picture for a coin and keeps it in the site's Vercel Blob store. Runs as a Vercel function.
// The browser has already cut the picture square and made it small; this end only accepts what is really
// a small PNG, JPEG or WebP, from this site's own pages, and not too many from one address.
const { put } = require("@vercel/blob");
const crypto = require("crypto");

const MAX_BYTES = 600 * 1024;
const KINDS = [
  { type: "image/webp", ext: "webp", is: (b) => b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" },
  { type: "image/png", ext: "png", is: (b) => b.length > 8 && b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG" },
  { type: "image/jpeg", ext: "jpg", is: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
];

// a small brake on one address: it lasts as long as this copy of the function stays warm
const WINDOW_MS = 10 * 60 * 1000, PER_WINDOW = 12;
const seen = new Map();
function tooMany(who) {
  const now = Date.now(), list = (seen.get(who) || []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  seen.set(who, list);
  if (seen.size > 5000) seen.clear();
  return list.length > PER_WINDOW;
}

async function read(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > MAX_BYTES) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

module.exports = async (req, res) => {
  res.setHeader("cache-control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("allow", "POST");
    return res.status(405).json({ error: "Send the picture with POST." });
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) return res.status(503).json({ error: "Uploads are not set up on this site." });
  // only this site's own pages may send a picture
  const origin = req.headers.origin;
  if (origin) {
    let host = "";
    try { host = new URL(origin).host; } catch { /* not an address */ }
    if (host !== req.headers.host) return res.status(403).json({ error: "Uploads are only taken from this site." });
  }
  const who = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (tooMany(who)) return res.status(429).json({ error: "Too many uploads. Try again in a few minutes." });

  const body = await read(req);
  if (!body) return res.status(413).json({ error: "That picture is too large." });
  if (body.length > MAX_BYTES) return res.status(413).json({ error: "That picture is too large." });
  const kind = KINDS.find((k) => k.is(body));
  if (!kind) return res.status(415).json({ error: "Only PNG, JPEG or WebP pictures." });

  try {
    const name = `coins/${crypto.randomBytes(12).toString("hex")}.${kind.ext}`;
    const blob = await put(name, body, { access: "public", contentType: kind.type, addRandomSuffix: false, cacheControlMaxAge: 31536000 });
    return res.status(200).json({ url: blob.url });
  } catch (e) {
    return res.status(502).json({ error: "The picture could not be saved. Try again." });
  }
};
