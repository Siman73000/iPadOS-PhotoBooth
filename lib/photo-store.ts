import { randomUUID } from "node:crypto";
import { redisCommand, getBinary, setBinary } from "./redis";

export type PhotoMetadata = {
  id: string; contentType: string; size: number; width: number; height: number;
  createdAt: string; chunks: number; kind: "single" | "strip";
};

function ttlSeconds() {
  const raw = process.env.PHOTO_TTL_SECONDS?.trim();
  if (!raw) return undefined;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error("REDIS_CONFIG: invalid PHOTO_TTL_SECONDS");
  return value;
}

export async function savePhoto(bytes: Uint8Array, metadata: Omit<PhotoMetadata, "id" | "createdAt" | "chunks">) {
  const id = randomUUID();
  const record: PhotoMetadata = { ...metadata, id, createdAt: new Date().toISOString(), chunks: 1 };
  // Store metadata and JPEG in one atomic SET (no partial chunk writes).
  const header = Buffer.from(JSON.stringify(record), "utf8");
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(header.length);
  await setBinary(`photo:${id}:data`, Buffer.concat([prefix, header, Buffer.from(bytes)]), ttlSeconds());
  return record;
}

export async function getPhoto(id: string) {
  const packed = await getBinary(`photo:${id}:data`);
  if (packed) {
    if (packed.byteLength < 5) return null;
    const size = new DataView(packed.buffer, packed.byteOffset, packed.byteLength).getUint32(0);
    if (!size || size > 8192 || size + 4 >= packed.byteLength) return null;
    try {
      const meta = JSON.parse(Buffer.from(packed.subarray(4, 4 + size)).toString("utf8")) as PhotoMetadata;
      const bytes = packed.subarray(4 + size);
      return meta.id === id && meta.size === bytes.byteLength ? { meta, bytes } : null;
    } catch { return null; }
  }
  // Backward compatibility: existing QR codes use the original chunked schema.
  const serialized = await redisCommand(redis => redis.get(`photo:${id}:meta`));
  if (!serialized) return null;
  let meta: PhotoMetadata;
  try { meta = JSON.parse(serialized) as PhotoMetadata; } catch { return null; }
  if (!Number.isInteger(meta.chunks) || meta.chunks < 1 || meta.chunks > 32) return null;
  const parts = await Promise.all(Array.from({ length: meta.chunks }, (_, i) => getBinary(`photo:${id}:chunk:${i}`)));
  if (parts.some(part => part === null)) return null;
  const bytes = Buffer.concat(parts.map(part => Buffer.from(part!)));
  return bytes.byteLength === meta.size ? { meta, bytes: new Uint8Array(bytes) } : null;
}
