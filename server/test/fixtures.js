import { generateKeyPair, exportJWK, SignJWT } from "jose";

process.env.NODE_ENV = "test";
process.env.ALLOWED_ORIGINS = "https://agronex1.vercel.app,https://agro-nex.vercel.app,https://agronex1-git-main-team.vercel.app";
for (const key of ["GITHUB_TOKEN", "GITHUB_MODELS_ENDPOINT", "ML_SERVICE_URL", "ML_SERVICE_TOKEN", "YIELD_SERVICE_URL", "YIELD_SERVICE_TOKEN", "DATA_GOV_API_KEY", "TOMORROW_KEY", "REDIS_URL", "TRUST_PROXY", "RENDER"]) {
  delete process.env[key];
}
const { privateKey, publicKey } = await generateKeyPair("RS256");
const jwk = await exportJWK(publicKey);
const jwksUrl = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const fetchKeys = async url => {
  if (String(url) !== jwksUrl) {
    throw new Error("Unexpected network request");
  }
  return Response.json({ keys: [{ ...jwk, kid: "fixture" }] });
};
globalThis.fetch = fetchKeys;

export function mockProvider(t, handler) {
  const provider = t.mock.fn(handler);
  t.mock.method(globalThis, "fetch", (url, options) =>
    String(url) === jwksUrl ? fetchKeys(url) : provider(url, options));
  return provider;
}

export async function bearer(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    sub: "demo-user", iss: "https://securetoken.google.com/agronex-e9a1a",
    aud: "agronex-e9a1a", iat: now, exp: now + 300, auth_time: now,
    ...overrides,
  }).setProtectedHeader({ alg: "RS256", kid: "fixture" }).sign(privateKey);
  return `Bearer ${token}`;
}
