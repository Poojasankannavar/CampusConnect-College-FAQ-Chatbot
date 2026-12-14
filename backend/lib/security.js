const crypto = require("node:crypto");

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
  return `scrypt$16384$${salt}$${derived}`;
}

function verifyPassword(password, encoded) {
  const [scheme, cost, salt, expectedHex] = String(encoded || "").split("$");
  if (scheme !== "scrypt" || Number(cost) !== 16384 || !salt || !expectedHex) return false;
  const actual = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(expectedHex, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

function createToken(user, secret, ttlSeconds = 8 * 60 * 60) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({ sub: user.id, role: user.role, email: user.email, ver: user.tokenVersion || 0, jti: crypto.randomUUID(), iat: now, exp: now + ttlSeconds });
  const content = `${header}.${payload}`;
  const signature = crypto.createHmac("sha256", secret).update(content).digest("base64url");
  return `${content}.${signature}`;
}

function readToken(token, secret) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return null;
  const content = `${parts[0]}.${parts[1]}`;
  const expected = crypto.createHmac("sha256", secret).update(content).digest();
  let actual;
  try { actual = Buffer.from(parts[2], "base64url"); } catch { return null; }
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (header.alg !== "HS256" || !payload.sub || !payload.exp || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch { return null; }
}

module.exports = { hashPassword, verifyPassword, createToken, readToken };
