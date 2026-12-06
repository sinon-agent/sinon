import { createHash, timingSafeEqual } from "node:crypto";
import type { Hono } from "hono";

/** The token Sinon issues with a consent challenge: 32 random bytes, hex. */
const TOKEN = /^[0-9a-f]{64}$/;

function sameSecret(given: string, expected: string): boolean {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Serves the consent token at `/.well-known/sinon.json` and, when `adminSecret` is set, lets the
 * operator replace it with `PUT /admin/token` (`Authorization: Bearer <secret>`,
 * body `{"token": "<hex>"}`). Sinon issues a new token with every consent challenge, so a deployed
 * test target needs a new one per scan without a restart. Without a secret the route does not
 * exist. The token only proves control of this endpoint; the consent itself still needs the
 * account key's signature.
 */
export function consentTokenRoutes(
  app: Hono,
  { token: initial, adminSecret }: { token?: string; adminSecret?: string },
): void {
  let token = initial;
  app.get("/.well-known/sinon.json", (c) =>
    token ? c.json({ token }) : c.json({ error: "no token" }, 404),
  );
  if (!adminSecret) return;
  app.put("/admin/token", async (c) => {
    const auth = c.req.header("authorization") ?? "";
    const given = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    if (!given || !sameSecret(given, adminSecret)) return c.json({ error: "unauthorized" }, 401);
    const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null;
    if (typeof body?.token !== "string" || !TOKEN.test(body.token)) {
      return c.json({ error: "token must be 64 hex characters" }, 400);
    }
    token = body.token;
    return c.json({ ok: true });
  });
}
