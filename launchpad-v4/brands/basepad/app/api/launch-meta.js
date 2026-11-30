// POST /api/launch-meta: a coin's image and details, before its launch transaction. The image (PNG, JPEG, WEBP or GIF,
// up to 2 MB, as a data URL) and a metadata JSON are stored in the public Blob store under their content hashes; the
// response gives the metadata URL and its keccak256 hash, which the launch puts on-chain (metadataURI, metadataHash).
const crypto = require('crypto');
const { ethers } = require('ethers');
const TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAGIC = { png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8, 0xff], gif: [0x47, 0x49, 0x46], webp: [0x52, 0x49, 0x46, 0x46] };
const MAX = 2 * 1024 * 1024;

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX * 1.5) throw Object.assign(new Error('Image is over 2 MB'), { code: 413 }); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const link = (v, host) => { const s = clean(v, 200); if (!s) return ''; try { const u = new URL(s); if (u.protocol !== 'https:' || (host && !host.test(u.hostname))) return ''; return u.toString(); } catch (e) { return ''; } };

module.exports = async (req, res) => {
  const send = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(obj)); };
  if (req.method !== 'POST') return send(405, { error: 'POST the coin' });
  try {
    const b = await readBody(req);
    const name = clean(b.name, 64), symbol = clean(b.symbol, 16).toUpperCase();
    if (!name || !symbol) return send(400, { error: 'Name and ticker are required' });
    const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image || ''));
    if (!m) return send(400, { error: 'Add a PNG, JPG, WEBP or GIF image' });
    const ext = TYPES[m[1]], buf = Buffer.from(m[2], 'base64');
    if (!buf.length || buf.length > MAX) return send(413, { error: 'Image is over 2 MB' });
    if (!MAGIC[ext].every((x, i) => buf[i] === x)) return send(400, { error: 'The file is not a valid ' + ext.toUpperCase() });
    const { put } = require('@vercel/blob');
    const img = await put(`logos/${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 40)}.${ext}`, buf, { access: 'public', contentType: m[1], addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 31536000 });
    const meta = { name, symbol, description: clean(b.description, 300), image: img.url, x: link(b.x, /(^|\.)(x|twitter)\.com$/), telegram: link(b.telegram, /(^|\.)(t\.me|telegram\.me)$/), website: link(b.website) };
    const json = JSON.stringify(meta), bytes = Buffer.from(json, 'utf8');
    const doc = await put(`meta/${crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 40)}.json`, bytes, { access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 31536000 });
    return send(200, { uri: doc.url, hash: ethers.keccak256(bytes), image: img.url, meta });
  } catch (e) { return send(e.code === 413 ? 413 : 500, { error: e.code === 413 ? e.message : 'Upload failed' }); }
};
