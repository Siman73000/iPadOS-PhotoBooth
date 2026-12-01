import { createClient, RESP_TYPES } from "redis";

// Infer the exact concrete client, including RESP version and type mapping.
type RedisClient = ReturnType<typeof newClient>;
type RedisState = { client?: RedisClient; pending?: Promise<RedisClient> };
const g = globalThis as typeof globalThis & { photoBoothRedis?: RedisState };
const state = (g.photoBoothRedis ??= {});

export function redisErrorCode(error: unknown): string {
  const e = error as { code?: string; message?: string } | undefined;
  const detail = `${e?.code ?? ""} ${e?.message ?? ""}`;
  if (/REDIS_CONFIG/.test(detail)) return "REDIS_CONFIG";
  if (/WRONGPASS|NOAUTH|AUTH failed|invalid username/i.test(detail)) return "REDIS_AUTH";
  if (/NOPERM|READONLY/i.test(detail)) return "REDIS_PERMISSION";
  if (/OOM|maxmemory|memory limit/i.test(detail)) return "REDIS_CAPACITY";
  if (/TLS|SSL|CERT_|certificate|wrong version number/i.test(detail)) return "REDIS_TLS";
  if (/ENOTFOUND|EAI_AGAIN/i.test(detail)) return "REDIS_DNS";
  if (/ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH/i.test(detail)) return "REDIS_NETWORK";
  if (/timeout|timed out|ETIMEDOUT/i.test(detail)) return "REDIS_TIMEOUT";
  return "REDIS_ERROR";
}

function newClient() {
  const url = process.env.REDIS_URL?.trim();
  if (!url) throw new Error("REDIS_CONFIG: REDIS_URL is missing");
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error("REDIS_CONFIG: invalid URL"); }
  if (!["redis:", "rediss:"].includes(parsed.protocol) || !parsed.hostname || !parsed.port) {
    throw new Error("REDIS_CONFIG: expected Redis Cloud URL with hostname and port");
  }
  const client = createClient({
    url,
    socket: {
      connectTimeout: 5000,
      reconnectStrategy: false,
      ...(parsed.protocol === "rediss:" ? { tls: true as const, servername: parsed.hostname } : {}),
    },
    disableOfflineQueue: true,
  });
  client.on("error", (error) => console.error("[redis]", redisErrorCode(error)));
  return client;
}

// Bound both handshakes and commands, including commands already sent to Redis.
// A timed-out connection is discarded so a later request can connect cleanly.
async function bounded<T>(client: RedisClient, action: () => Promise<T>, ms = 8000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      action(),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("Redis operation timed out"));
          if (state.client === client) state.client = undefined;
          try { if (client.isOpen) client.destroy(); } catch { /* already closed */ }
        }, ms);
      }),
    ]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function getRedis(): Promise<RedisClient> {
  if (state.pending) return state.pending;
  if (state.client?.isReady) return state.client;
  const previous = state.client;
  try { if (previous?.isOpen) previous.destroy(); } catch { /* already closed */ }
  state.client = undefined;
  const client = newClient();
  state.client = client;
  const pending = bounded(client, async () => {
    await client.connect();
    return client;
  }).catch((error) => {
    if (state.client === client) state.client = undefined;
    try { if (client.isOpen) client.destroy(); } catch { /* already closed */ }
    throw error;
  }).finally(() => { state.pending = undefined; });
  state.pending = pending;
  return pending;
}

export async function redisCommand<T>(action: (client: RedisClient) => Promise<T>): Promise<T> {
  const client = await getRedis();
  return bounded(client, () => action(client));
}

export async function setBinary(key: string, bytes: Uint8Array, ttlSeconds?: number) {
  const value = Buffer.from(bytes);
  await redisCommand(client => ttlSeconds ? client.set(key, value, { EX: ttlSeconds }) : client.set(key, value));
}

export async function getBinary(key: string): Promise<Uint8Array | null> {
  const value = await redisCommand(client => client.withTypeMapping({ [RESP_TYPES.BLOB_STRING]: Buffer }).get(key));
  return value ? new Uint8Array(value) : null;
}
