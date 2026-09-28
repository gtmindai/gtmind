import { env } from "../../config/env.js";

export const SCOPES = {
  searchConsole: "https://www.googleapis.com/auth/webmasters.readonly",
  analytics: "https://www.googleapis.com/auth/analytics.readonly",
};

const SIGN_IN_SCOPES = ["openid", "email", "profile", SCOPES.searchConsole, SCOPES.analytics];

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export class GoogleApiError extends Error {
  constructor(status, message, reason) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(url, { method = "GET", token, json, form } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let body;
  if (json) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(json);
  } else if (form) {
    body = new URLSearchParams(form);
  }

  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { method, headers, body });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data;

    if (RETRYABLE.has(res.status) && attempt < 3) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    const message = data.error_description ?? data.error?.message ?? data.error ?? res.statusText;
    const reason = data.error?.status ?? data.error;
    throw new GoogleApiError(res.status, `Google API ${res.status}: ${message}`, reason);
  }
}

export const redirectUri = () => `${env.apiUrl}/v1/auth/google/callback`;

export function buildAuthUrl({ state, codeChallenge }) {
  const params = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SIGN_IN_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export function exchangeCode({ code, codeVerifier }) {
  return request("https://oauth2.googleapis.com/token", {
    method: "POST",
    form: {
      code,
      code_verifier: codeVerifier,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    },
  });
}

export function refreshAccessToken(refreshToken) {
  return request("https://oauth2.googleapis.com/token", {
    method: "POST",
    form: {
      refresh_token: refreshToken,
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      grant_type: "refresh_token",
    },
  });
}

export async function revokeToken(token) {
  await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token }) });
}

export const fetchUserInfo = (token) => request("https://openidconnect.googleapis.com/v1/userinfo", { token });

export async function listSearchConsoleSites(token) {
  const data = await request("https://searchconsole.googleapis.com/webmasters/v3/sites", { token });
  return (data.siteEntry ?? []).filter((site) => site.permissionLevel !== "siteUnverifiedUser");
}

export const querySearchAnalytics = (token, siteUrl, body) =>
  request(`https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`, {
    method: "POST",
    token,
    json: body,
  });

export async function listAnalyticsProperties(token) {
  const properties = [];
  let pageToken;
  do {
    const params = new URLSearchParams({ pageSize: "200", ...(pageToken && { pageToken }) });
    const data = await request(`https://analyticsadmin.googleapis.com/v1beta/accountSummaries?${params}`, { token });
    for (const account of data.accountSummaries ?? []) {
      for (const property of account.propertySummaries ?? []) {
        properties.push({ id: property.property, name: `${account.displayName} / ${property.displayName}` });
      }
    }
    pageToken = data.nextPageToken;
  } while (pageToken);
  return properties;
}

export const runAnalyticsReport = (token, propertyId, body) =>
  request(`https://analyticsdata.googleapis.com/v1beta/${propertyId}:runReport`, { method: "POST", token, json: body });
