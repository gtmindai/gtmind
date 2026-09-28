// Search Console gives full URLs, GA4 gives host + path. Both are reduced to
// the same (host, path) pair so traffic and search data join on one key.

const MAX_PATH = 1024;

const safeDecode = (value) => {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
};

export function normalizeHost(host) {
  return String(host ?? "")
    .trim()
    .toLowerCase()
    .replace(/:(80|443)$/, "")
    .replace(/^www\./, "");
}

export function normalizePath(path) {
  const raw = String(path ?? "").trim();
  if (!raw || raw === "(not set)") return "(not set)";

  let clean = safeDecode(raw.split(/[?#]/)[0]);
  if (!clean.startsWith("/")) clean = `/${clean}`;
  clean = clean.replace(/\/{2,}/g, "/");
  if (clean.length > 1) clean = clean.replace(/\/+$/, "");
  return clean.slice(0, MAX_PATH);
}

export function splitPageUrl(url) {
  const parsed = new URL(url);
  return { host: normalizeHost(parsed.hostname), path: normalizePath(parsed.pathname) };
}
