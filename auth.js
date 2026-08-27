// auth.js — Autenticación real sin dependencias externas.
// Contraseñas: hasheadas con scrypt (nunca en texto plano).
// Sesión: token firmado con HMAC-SHA256 (equivalente a un JWT simple), con expiración.

const crypto = require("crypto");

const SECRET = process.env.JWT_SECRET || "CAMBIA_ESTE_SECRETO_EN_PRODUCCION";
const TOKEN_TTL_MS = 8 * 60 * 60 * 1000; // 8 horas

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { hash, salt };
}

function verifyPassword(password, hash, salt) {
  const attempt = crypto.scryptSync(password, salt, 64).toString("hex");
  // Comparación en tiempo constante para evitar timing attacks
  return crypto.timingSafeEqual(Buffer.from(attempt, "hex"), Buffer.from(hash, "hex"));
}

function base64url(input) {
  return Buffer.from(input).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function signToken(payload) {
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64url(JSON.stringify({ ...payload, exp: Date.now() + TOKEN_TTL_MS }));
  const signature = crypto.createHmac("sha256", SECRET).update(`${header}.${body}`).digest("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${header}.${body}.${signature}`;
}

function verifyToken(token) {
  if (!token) return null;
  const [header, body, signature] = token.split(".");
  if (!header || !body || !signature) return null;
  const expected = crypto.createHmac("sha256", SECRET).update(`${header}.${body}`).digest("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (signature !== expected) return null;
  const payload = JSON.parse(Buffer.from(body, "base64").toString("utf8"));
  if (payload.exp < Date.now()) return null; // expirado
  return payload;
}

module.exports = { hashPassword, verifyPassword, signToken, verifyToken };
