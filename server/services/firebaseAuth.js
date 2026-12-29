import { createRemoteJWKSet, jwtVerify } from "jose";

// Match the Firebase web app. Google's public signing keys are shared across projects.
const project = "agronex-e9a1a";
const keys = createRemoteJWKSet(new URL(
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
), { timeoutDuration: 5000 });

export async function requireUser(req, res, next) {
  const token = /^Bearer ([^\s]+)$/i.exec(req.get("Authorization") ?? "")?.[1];
  res.set("Cache-Control", "no-store");
  if (token) {
    try {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ["RS256"],
        issuer: `https://securetoken.google.com/${project}`,
        audience: project,
        requiredClaims: ["sub", "iat", "exp", "auth_time"],
      });
      // A disconnect during key lookup has already fired the close event
      // that downstream handlers rely on to release scan slots and abort work.
      if (res.destroyed) return;
      const now = Date.now() / 1000;
      if (typeof payload.sub === "string" && payload.sub.length > 0 && payload.sub.length <= 128
          && payload.iat <= now && Number.isFinite(payload.auth_time) && payload.auth_time <= now) {
        req.uid = payload.sub;
        return next();
      }
    } catch (error) {
      if (res.destroyed) return;
      if (!error.code?.startsWith("ERR_J") || error.code === "ERR_JWKS_TIMEOUT") {
        return res.status(503).json({ error: "Sign-in verification unavailable" });
      }
    }
  }
  res.set("WWW-Authenticate", "Bearer");
  return res.status(401).json({ error: "A valid Firebase ID token is required" });
}
