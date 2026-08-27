// server.js — API REST real para el sistema de planilla de TOTAL SERVICE M&P.
// Sin dependencias externas: usa solo los módulos nativos de Node.js (http, node:sqlite, crypto).
// Esto significa que corre en cualquier hosting con Node.js 22.5+ sin necesidad de "npm install".

const http = require("http");
const { db } = require("./db");
const { hashPassword, verifyPassword, signToken, verifyToken } = require("./auth");

const PORT = process.env.PORT || 3001;
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

// ---------- Utilidades ----------
function calcularPago(tarifaSemanal, diasTrabajadosStr) {
  const diasTrabajados = diasTrabajadosStr.split("").filter((d) => d === "1").length;
  return +((tarifaSemanal / 6) * diasTrabajados).toFixed(2);
}

function trabajadorConPago(row) {
  const tieneMontoManual = row.monto_manual !== null && row.monto_manual !== undefined;
  return {
    id: row.id,
    dni: row.dni,
    nombre: row.nombre_completo,
    hijos: row.num_hijos,
    entrada: row.hora_entrada,
    salida: row.hora_salida,
    puesto: row.puesto_nombre,
    idPuesto: row.id_puesto,
    tarifaSemanal: row.tarifa_semanal,
    dias: row.dias_trabajados.split("").map((d) => d === "1"),
    diasTrabajados: row.dias_trabajados.split("").filter((d) => d === "1").length,
    montoManual: tieneMontoManual ? row.monto_manual : null,
    // Si el admin puso un monto especial para este trabajador, ese manda.
    // Si no, se calcula automáticamente según puesto y días trabajados.
    pago: tieneMontoManual ? row.monto_manual : calcularPago(row.tarifa_semanal, row.dias_trabajados),
  };
}

function sendJSON(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": process.env.CORS_ORIGIN || "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => (data += chunk));
    req.on("end", () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(new Error("JSON inválido")); }
    });
    req.on("error", reject);
  });
}

function getAuthPayload(req) {
  const header = req.headers["authorization"] || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  return verifyToken(token);
}

// ---------- Rutas protegidas (requieren token) ----------
function requireAuth(req, res) {
  const payload = getAuthPayload(req);
  if (!payload) {
    sendJSON(res, 401, { error: "No autenticado. Inicia sesión de nuevo." });
    return null;
  }
  return payload;
}

// ---------- Servidor ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const parts = url.pathname.split("/").filter(Boolean); // ["api", "trabajadores", "3"]

  if (req.method === "OPTIONS") return sendJSON(res, 204, {});

  try {
    // POST /api/auth/login
    if (req.method === "POST" && url.pathname === "/api/auth/login") {
      const { usuario, password } = await readBody(req);
      if (!usuario || !password) return sendJSON(res, 400, { error: "Usuario y contraseña son requeridos." });

      const admin = db.prepare("SELECT * FROM administradores WHERE usuario = ?").get(usuario);
      if (!admin || !verifyPassword(password, admin.password_hash, admin.password_salt)) {
        return sendJSON(res, 401, { error: "Usuario o contraseña incorrectos." });
      }
      const token = signToken({ sub: admin.id, usuario: admin.usuario });
      return sendJSON(res, 200, { token, usuario: admin.usuario });
    }

    // GET /api/puestos
    if (req.method === "GET" && url.pathname === "/api/puestos") {
      if (!requireAuth(req, res)) return;
      const puestos = db.prepare("SELECT * FROM puestos ORDER BY nombre ASC").all();
      return sendJSON(res, 200, puestos);
    }

    // POST /api/puestos  (crear un puesto de trabajo nuevo, ej. "Pintor")
    if (req.method === "POST" && url.pathname === "/api/puestos") {
      if (!requireAuth(req, res)) return;
      const b = await readBody(req);
      const nombre = (b.nombre || "").trim();
      const tarifa = Number(b.tarifaSemanal);
      if (!nombre) return sendJSON(res, 400, { error: "El nombre del puesto es obligatorio." });
      if (!Number.isFinite(tarifa) || tarifa <= 0) return sendJSON(res, 400, { error: "La tarifa semanal debe ser un número mayor a 0." });

      const existente = db.prepare("SELECT id FROM puestos WHERE nombre = ?").get(nombre);
      if (existente) return sendJSON(res, 409, { error: "Ya existe un puesto con ese nombre." });

      const info = db.prepare("INSERT INTO puestos (nombre, tarifa_semanal) VALUES (?, ?)").run(nombre, tarifa);
      const puesto = db.prepare("SELECT * FROM puestos WHERE id = ?").get(info.lastInsertRowid);
      return sendJSON(res, 201, puesto);
    }

    // PUT /api/puestos/:id  (editar el nombre y/o la tarifa semanal de un puesto;
    // afecta el pago calculado de todos los trabajadores que tengan ese puesto,
    // salvo los que tengan un monto especial propio)
    if (req.method === "PUT" && parts[0] === "api" && parts[1] === "puestos" && parts[2]) {
      if (!requireAuth(req, res)) return;
      const id = Number(parts[2]);
      const actual = db.prepare("SELECT * FROM puestos WHERE id = ?").get(id);
      if (!actual) return sendJSON(res, 404, { error: "Puesto no encontrado." });

      const b = await readBody(req);
      const nombre = b.nombre !== undefined ? String(b.nombre).trim() : actual.nombre;
      let tarifa = actual.tarifa_semanal;
      if (b.tarifaSemanal !== undefined) {
        tarifa = Number(b.tarifaSemanal);
        if (!Number.isFinite(tarifa) || tarifa <= 0) return sendJSON(res, 400, { error: "La tarifa semanal debe ser un número mayor a 0." });
      }
      if (!nombre) return sendJSON(res, 400, { error: "El nombre del puesto es obligatorio." });

      if (nombre !== actual.nombre) {
        const choque = db.prepare("SELECT id FROM puestos WHERE nombre = ? AND id != ?").get(nombre, id);
        if (choque) return sendJSON(res, 409, { error: "Ya existe otro puesto con ese nombre." });
      }

      db.prepare("UPDATE puestos SET nombre = ?, tarifa_semanal = ? WHERE id = ?").run(nombre, tarifa, id);
      const puesto = db.prepare("SELECT * FROM puestos WHERE id = ?").get(id);
      return sendJSON(res, 200, puesto);
    }

    // GET /api/trabajadores  (lista completa, con pago calculado)
    if (req.method === "GET" && url.pathname === "/api/trabajadores") {
      if (!requireAuth(req, res)) return;
      const rows = db.prepare(`
        SELECT t.*, p.nombre AS puesto_nombre, p.tarifa_semanal
        FROM trabajadores t JOIN puestos p ON t.id_puesto = p.id
        WHERE t.activo = 1
        ORDER BY t.creado_en DESC
      `).all();
      return sendJSON(res, 200, rows.map(trabajadorConPago));
    }

    // POST /api/trabajadores  (crear)
    if (req.method === "POST" && url.pathname === "/api/trabajadores") {
      if (!requireAuth(req, res)) return;
      const b = await readBody(req);
      if (!b.dni || b.dni.length !== 8) return sendJSON(res, 400, { error: "El DNI debe tener 8 dígitos." });
      if (!b.nombre || !b.nombre.trim()) return sendJSON(res, 400, { error: "El nombre es obligatorio." });

      const existente = db.prepare("SELECT id FROM trabajadores WHERE dni = ?").get(b.dni);
      if (existente) return sendJSON(res, 409, { error: "Ya existe un trabajador con ese DNI." });

      const puesto = db.prepare("SELECT id FROM puestos WHERE nombre = ?").get(b.puesto);
      if (!puesto) return sendJSON(res, 400, { error: "Puesto inválido." });

      const diasStr = (b.dias || [true, true, true, true, true, true]).map((d) => (d ? "1" : "0")).join("");
      let montoManual = null;
      if (b.montoManual !== undefined && b.montoManual !== null && b.montoManual !== "") {
        montoManual = Number(b.montoManual);
        if (!Number.isFinite(montoManual) || montoManual < 0) return sendJSON(res, 400, { error: "El monto especial debe ser un número válido." });
      }
      const info = db.prepare(`
        INSERT INTO trabajadores (dni, nombre_completo, num_hijos, hora_entrada, hora_salida, id_puesto, dias_trabajados, monto_manual)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(b.dni, b.nombre.trim(), b.hijos || 0, b.entrada || "07:00", b.salida || "16:00", puesto.id, diasStr, montoManual);

      const row = db.prepare(`
        SELECT t.*, p.nombre AS puesto_nombre, p.tarifa_semanal FROM trabajadores t
        JOIN puestos p ON t.id_puesto = p.id WHERE t.id = ?
      `).get(info.lastInsertRowid);
      return sendJSON(res, 201, trabajadorConPago(row));
    }

    // PUT /api/trabajadores/:id  (editar, incluye marcar inasistencias)
    if (req.method === "PUT" && parts[0] === "api" && parts[1] === "trabajadores" && parts[2]) {
      if (!requireAuth(req, res)) return;
      const id = Number(parts[2]);
      const b = await readBody(req);
      const actual = db.prepare("SELECT * FROM trabajadores WHERE id = ?").get(id);
      if (!actual) return sendJSON(res, 404, { error: "Trabajador no encontrado." });

      let idPuesto = actual.id_puesto;
      if (b.puesto) {
        const puesto = db.prepare("SELECT id FROM puestos WHERE nombre = ?").get(b.puesto);
        if (!puesto) return sendJSON(res, 400, { error: "Puesto inválido." });
        idPuesto = puesto.id;
      }
      const diasStr = b.dias ? b.dias.map((d) => (d ? "1" : "0")).join("") : actual.dias_trabajados;

      // montoManual: si viene la clave en el body se actualiza (incluso a null,
      // para volver al cálculo automático); si no viene, se deja como estaba.
      let montoManual = actual.monto_manual;
      if (Object.prototype.hasOwnProperty.call(b, "montoManual")) {
        if (b.montoManual === null || b.montoManual === "") {
          montoManual = null;
        } else {
          const n = Number(b.montoManual);
          if (!Number.isFinite(n) || n < 0) return sendJSON(res, 400, { error: "El monto especial debe ser un número válido." });
          montoManual = n;
        }
      }

      db.prepare(`
        UPDATE trabajadores SET nombre_completo = ?, num_hijos = ?, hora_entrada = ?, hora_salida = ?,
          id_puesto = ?, dias_trabajados = ?, monto_manual = ?, actualizado_en = datetime('now') WHERE id = ?
      `).run(
        b.nombre ?? actual.nombre_completo,
        b.hijos ?? actual.num_hijos,
        b.entrada ?? actual.hora_entrada,
        b.salida ?? actual.hora_salida,
        idPuesto,
        diasStr,
        montoManual,
        id
      );

      const row = db.prepare(`
        SELECT t.*, p.nombre AS puesto_nombre, p.tarifa_semanal FROM trabajadores t
        JOIN puestos p ON t.id_puesto = p.id WHERE t.id = ?
      `).get(id);
      return sendJSON(res, 200, trabajadorConPago(row));
    }

    // DELETE /api/trabajadores/:id  (borrado suave: preserva el historial de pagos)
    if (req.method === "DELETE" && parts[0] === "api" && parts[1] === "trabajadores" && parts[2]) {
      if (!requireAuth(req, res)) return;
      const id = Number(parts[2]);
      const info = db.prepare("UPDATE trabajadores SET activo = 0, actualizado_en = datetime('now') WHERE id = ? AND activo = 1").run(id);
      if (info.changes === 0) return sendJSON(res, 404, { error: "Trabajador no encontrado o ya estaba eliminado." });
      return sendJSON(res, 200, { ok: true, nota: "El trabajador se marcó como inactivo; su historial de pagos se conserva." });
    }

    // GET /api/reporte  (resumen semanal + registra el cálculo en el histórico "pagos")
    if (req.method === "GET" && url.pathname === "/api/reporte") {
      const auth = requireAuth(req, res);
      if (!auth) return;
      const rows = db.prepare(`
        SELECT t.*, p.nombre AS puesto_nombre, p.tarifa_semanal FROM trabajadores t
        JOIN puestos p ON t.id_puesto = p.id WHERE t.activo = 1
      `).all();
      const trabajadores = rows.map(trabajadorConPago);
      const total = +trabajadores.reduce((s, t) => s + t.pago, 0).toFixed(2);

      // Registra el histórico de pagos (trazabilidad real, a diferencia del prototipo)
      const semana = url.searchParams.get("semana") || new Date().toISOString().slice(0, 10);
      const insertPago = db.prepare(`
        INSERT INTO pagos (id_trabajador, id_admin, semana, dias_trabajados, monto_calculado)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const row of rows) {
        const montoFinal = (row.monto_manual !== null && row.monto_manual !== undefined)
          ? row.monto_manual
          : calcularPago(row.tarifa_semanal, row.dias_trabajados);
        insertPago.run(row.id, auth.sub, semana, row.dias_trabajados, montoFinal);
      }

      return sendJSON(res, 200, { trabajadores, total, semana, cantidadTrabajadores: trabajadores.length });
    }

    // GET /api/pagos/historial  (histórico real, algo que el prototipo NO tenía)
    if (req.method === "GET" && url.pathname === "/api/pagos/historial") {
      if (!requireAuth(req, res)) return;
      const historial = db.prepare(`
        SELECT pg.id, pg.semana, pg.monto_calculado, pg.fecha_calculo, t.nombre_completo, t.dni
        FROM pagos pg JOIN trabajadores t ON pg.id_trabajador = t.id
        ORDER BY pg.fecha_calculo DESC LIMIT 100
      `).all();
      return sendJSON(res, 200, historial);
    }

    // Salud del servidor
    if (req.method === "GET" && url.pathname === "/api/health") {
      return sendJSON(res, 200, { status: "ok", timestamp: new Date().toISOString() });
    }

    sendJSON(res, 404, { error: "Ruta no encontrada." });
  } catch (err) {
    console.error(err);
    sendJSON(res, 500, { error: "Error interno del servidor.", detalle: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`✅ API de planilla corriendo en http://localhost:${PORT}`);
  console.log(`   Prueba: curl http://localhost:${PORT}/api/health`);
});
