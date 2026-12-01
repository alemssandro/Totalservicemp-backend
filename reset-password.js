// reset-password.js — Resetea la contraseña de un administrador existente.
// Úsalo UNA sola vez y luego bórralo (o revierte el Start Command).
//
// Uso:
//   node reset-password.js <usuario> <nueva_contraseña>
//
// Ejemplo:
//   node reset-password.js MarcoCueva miNuevaClave123

const { DatabaseSync } = require("node:sqlite");
const path = require("path");
const crypto = require("crypto");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "planilla.db");

const [, , usuario, nuevaPassword] = process.argv;

if (!usuario || !nuevaPassword) {
  console.error("Uso: node reset-password.js <usuario> <nueva_contraseña>");
  process.exit(1);
}

const db = new DatabaseSync(DB_PATH);

const admin = db.prepare("SELECT id, usuario FROM administradores WHERE usuario = ?").get(usuario);

if (!admin) {
  console.error(`No existe ningún administrador con el usuario "${usuario}".`);
  const todos = db.prepare("SELECT usuario FROM administradores").all();
  console.error("Usuarios existentes:", todos.map((a) => a.usuario).join(", ") || "(ninguno)");
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString("hex");
const hash = crypto.scryptSync(nuevaPassword, salt, 64).toString("hex");

db.prepare("UPDATE administradores SET password_hash = ?, password_salt = ? WHERE id = ?")
  .run(hash, salt, admin.id);

console.log(`✅ Contraseña actualizada para el usuario "${usuario}".`);
console.log("Ya puedes iniciar sesión con la nueva contraseña.");
