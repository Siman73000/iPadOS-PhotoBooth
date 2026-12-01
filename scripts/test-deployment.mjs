import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const base = process.argv[2];
if (!base) throw new Error('Usage: npm run test:deployment -- https://your-app.vercel.app');
const url = new URL(base);
if (!['http:', 'https:'].includes(url.protocol)) throw new Error('HTTP(S) URL required');
const request = (path, options = {}) => fetch(new URL(path, url), { ...options, signal: AbortSignal.timeout(30000), cache: 'no-store' });
const health = await request('/api/health');
const healthText = await health.text();
assert.ok(health.ok, `Health check failed: ${health.status} ${healthText}`);
assert.equal(JSON.parse(healthText).ok, true);
console.log('Redis PING succeeded.');
const jpeg = await readFile(new URL('./test-photo.jpg', import.meta.url));
const upload = await request('/api/photos', {
  method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Photo-Metadata': JSON.stringify({width:16,height:16,kind:'single'}) }, body: jpeg,
});
const uploadText = await upload.text();
assert.ok(upload.ok, `Upload failed: ${upload.status} ${uploadText}`);
const saved = JSON.parse(uploadText);
assert.match(saved.id, /^[a-f0-9-]{36}$/i);
const guestUrl = new URL(saved.downloadUrl);
assert.equal(guestUrl.origin, new URL(process.env.PUBLIC_PHOTO_BASE_URL || base).origin, 'QR must use the public production origin; run the test against that domain');
assert.equal(guestUrl.pathname, `/api/photos/${saved.id}`);
assert.equal(guestUrl.searchParams.get('download'), '1');
console.log('Redis write succeeded:', saved.id);
// No cookies or protection bypass tokens, exactly like a guest opening a QR code.
const download = await request(saved.downloadUrl, { redirect: 'manual' });
assert.ok(download.ok, `Download failed: ${download.status}`);
assert.match(download.headers.get('content-type') ?? '', /^image\/jpeg/i);
assert.match(download.headers.get('content-disposition') ?? '', /^attachment;.*\.jpg"/i);
assert.deepEqual(Buffer.from(await download.arrayBuffer()), jpeg);
console.log('Redis read succeeded: returned JPEG is byte-for-byte identical.');
console.log('Test photo:', new URL(saved.downloadUrl, url).href);

const inline = await request(`/api/photos/${saved.id}`, { redirect: "manual" });
assert.ok(inline.ok, `Legacy photo URL failed: ${inline.status}`);
assert.match(inline.headers.get("content-disposition") ?? "", /^inline;/i);
assert.deepEqual(Buffer.from(await inline.arrayBuffer()), jpeg);
console.log("Legacy inline retrieval succeeded.");
