// db.js — Base de datos SQLite real (persistente en disco).
// Usa el módulo nativo node:sqlite (incluido en Node.js 22.5+, sin dependencias externas).

const { DatabaseSync } = require("node:sqlite");
const path = require("path");
const crypto = require("crypto");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "planilla.db");
const db = new DatabaseSync(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS administradores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    creado_en TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS puestos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT UNIQUE NOT NULL,
    tarifa_semanal REAL NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trabajadores (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dni TEXT UNIQUE NOT NULL,
    nombre_completo TEXT NOT NULL,
    num_hijos INTEGER DEFAULT 0,
    hora_entrada TEXT,
    hora_salida TEXT,
    id_puesto INTEGER NOT NULL,
    dias_trabajados TEXT NOT NULL DEFAULT '111111',
    monto_manual REAL,
    activo INTEGER NOT NULL DEFAULT 1,
    creado_en TEXT DEFAULT (datetime('now')),
    actualizado_en TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (id_puesto) REFERENCES puestos(id)
  );

  CREATE TABLE IF NOT EXISTS pagos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_trabajador INTEGER NOT NULL,
    id_admin INTEGER,
    semana TEXT NOT NULL,
    dias_trabajados TEXT NOT NULL,
    monto_calculado REAL NOT NULL,
    fecha_calculo TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (id_trabajador) REFERENCES trabajadores(id),
    FOREIGN KEY (id_admin) REFERENCES administradores(id)
  );
`);

// --- Migración: agrega columnas nuevas a bases de datos ya existentes ---
// (necesario porque planilla.db puede haberse creado antes de que estas
// columnas existieran; CREATE TABLE IF NOT EXISTS no las agrega solo).
function ensureColumn(tabla, columna, definicion) {
  const cols = db.prepare(`PRAGMA table_info(${tabla})`).all();
  const existe = cols.some((c) => c.name === columna);
  if (!existe) {
    db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${columna} ${definicion}`);
    console.log(`[migración] Columna "${columna}" agregada a "${tabla}".`);
  }
}
ensureColumn("trabajadores", "monto_manual", "REAL");

// --- Semilla inicial: solo se ejecuta si las tablas están vacías ---
function seedIfEmpty() {
  const puestoCount = db.prepare("SELECT COUNT(*) AS c FROM puestos").get().c;
  if (puestoCount === 0) {
    const insertPuesto = db.prepare("INSERT INTO puestos (nombre, tarifa_semanal) VALUES (?, ?)");
    insertPuesto.run("Supervisor", 1000);
    insertPuesto.run("Operario", 900);
    insertPuesto.run("Oficial", 750);
    insertPuesto.run("Ayudante", 550);
  }

  const adminCount = db.prepare("SELECT COUNT(*) AS c FROM administradores").get().c;
  if (adminCount === 0) {
    const usuario = process.env.SEED_ADMIN_USER || "admin";
    const password = process.env.SEED_ADMIN_PASSWORD || "cambiar123";
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto.scryptSync(password, salt, 64).toString("hex");
    db.prepare("INSERT INTO administradores (usuario, password_hash, password_salt) VALUES (?, ?, ?)").run(usuario, hash, salt);
    console.log(`[seed] Administrador creado -> usuario: "${usuario}" / contraseña: "${password}" (¡cámbiala después del primer login!)`);
  }

  const trabajadorCount = db.prepare("SELECT COUNT(*) AS c FROM trabajadores").get().c;
  if (trabajadorCount === 0) {
    const getPuestoId = (nombre) => db.prepare("SELECT id FROM puestos WHERE nombre = ?").get(nombre).id;
    const insertTrabajador = db.prepare(`
      INSERT INTO trabajadores (dni, nombre_completo, num_hijos, hora_entrada, hora_salida, id_puesto, dias_trabajados)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    insertTrabajador.run("45123890", "Jorge Ramírez Soto", 2, "07:00", "16:00", getPuestoId("Supervisor"), "111111");
    insertTrabajador.run("47882310", "Lucía Fernández Paz", 0, "08:00", "17:00", getPuestoId("Oficial"), "111110");
    insertTrabajador.run("44210987", "Marco Antonio Vega", 1, "07:30", "16:30", getPuestoId("Operario"), "111111");
    insertTrabajador.run("48765432", "Rosa Elvira Quispe", 3, "08:00", "15:00", getPuestoId("Ayudante"), "110111");
  }
}
seedIfEmpty();

module.exports = { db };
