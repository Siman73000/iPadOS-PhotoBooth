/** Use a stable, guest-accessible production domain, never a Vercel preview alias. */
export function getPublicPhotoOrigin(requestUrl: string, env: NodeJS.ProcessEnv = process.env): string {
  const explicit = env.PUBLIC_PHOTO_BASE_URL?.trim();
  const productionDomain = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const raw = explicit || (productionDomain ? `https://${productionDomain}` : undefined);
  if (!raw && env.VERCEL === "1") {
    throw new Error("PHOTO_PUBLIC_URL: set PUBLIC_PHOTO_BASE_URL to the public production domain");
  }
  const url = new URL(raw || requestUrl);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      (raw && (url.pathname !== "/" || url.search || url.hash)) ||
      (env.VERCEL === "1" && url.protocol !== "https:")) {
    throw new Error("PHOTO_PUBLIC_URL: use a public HTTPS origin without a path, query or credentials");
  }
  return url.origin;
}

export function photoDownloadUrl(origin: string, id: string): string {
  return new URL(`/api/photos/${encodeURIComponent(id)}?download=1`, origin).href;
}

export function photoDisposition(requestUrl: string, id: string): string {
  const mode = new URL(requestUrl).searchParams.get("download") === "1" ? "attachment" : "inline";
  return `${mode}; filename="wedding-photo-${id}.jpg"`;
}
