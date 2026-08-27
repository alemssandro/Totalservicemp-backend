# Backend real — Sistema de Planilla TOTAL SERVICE M&P

API funcional de verdad: base de datos real (SQLite), contraseñas encriptadas,
sesiones con token firmado, y persistencia que sobrevive a reinicios del servidor.

**Cero dependencias externas** — solo usa Node.js nativo (`http`, `node:sqlite`, `crypto`).
Esto significa que no necesitas `npm install` nada para que funcione.

---

## 1. Requisitos

- Node.js **22.5 o superior** (trae SQLite integrado). Verifica tu versión con:
  ```
  node --version
  ```
  Si tienes una versión menor, descarga la última en https://nodejs.org

---

## 2. Cómo correrlo en tu computadora (antes de subirlo a internet)

1. Copia estos archivos a una carpeta en tu computadora: `server.js`, `db.js`, `auth.js`, `package.json`, `.env.example`.
2. Renombra `.env.example` a `.env` y cambia estos dos valores por algo tuyo:
   - `SEED_ADMIN_PASSWORD` (la contraseña del administrador)
   - `JWT_SECRET` (un texto largo y aleatorio — puedes generarlo con el comando que está comentado en el archivo)
3. Abre una terminal en esa carpeta y ejecuta:
   ```
   npm start
   ```
4. Deberías ver:
   ```
   ✅ API de planilla corriendo en http://localhost:3001
   ```
5. Pruébalo abriendo esta URL en el navegador: `http://localhost:3001/api/health` — si ves `{"status":"ok"}`, funciona.

La primera vez que arranca, se crea automáticamente el archivo `planilla.db` (tu base de datos)
con el usuario administrador y los 4 puestos con sus tarifas. Las siguientes veces que lo
prendas, usa los mismos datos guardados — ya no se resetea.

---

## 3. Cómo lo prueba tú mismo sin necesitar el prototipo todavía

Con el servidor corriendo, en otra terminal:

```bash
# Iniciar sesión (te da un "token" que usarás en las siguientes peticiones)
curl -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"usuario":"admin","password":"TU_CONTRASEÑA"}'

# Copia el "token" que te devolvió y úsalo aquí:
curl http://localhost:3001/api/trabajadores \
  -H "Authorization: Bearer PEGA_AQUI_EL_TOKEN"
```

---

## 4. Endpoints disponibles

| Método | Ruta | Qué hace | Requiere token |
|---|---|---|---|
| POST | `/api/auth/login` | Inicia sesión, devuelve un token | No |
| GET | `/api/puestos` | Lista los puestos y sus tarifas | Sí |
| GET | `/api/trabajadores` | Lista trabajadores activos con su pago calculado | Sí |
| POST | `/api/trabajadores` | Crea un trabajador nuevo | Sí |
| PUT | `/api/trabajadores/:id` | Edita un trabajador (incluye marcar inasistencias) | Sí |
| DELETE | `/api/trabajadores/:id` | Da de baja a un trabajador (no borra su historial) | Sí |
| GET | `/api/reporte` | Calcula el total semanal y lo guarda en el historial | Sí |
| GET | `/api/pagos/historial` | Ver los últimos 100 pagos calculados | Sí |
| GET | `/api/health` | Verifica que el servidor está vivo | No |

Para las rutas que requieren token, agrega el header:
`Authorization: Bearer TU_TOKEN`

---

## 5. Cómo publicarlo en internet (para que ya no sea solo "tu computadora")

Recomiendo **Render** o **Railway** — ambos tienen un plan gratuito y son sencillos.

### Con Render (recomendado, gratis para empezar):

1. Crea una cuenta en https://render.com (puedes entrar con tu cuenta de GitHub).
2. Sube estos archivos a un repositorio de GitHub (si no sabes cómo, dime y te explico paso a paso).
3. En Render: **New +** → **Web Service** → conecta tu repositorio.
4. En "Build Command" deja vacío. En "Start Command" pon: `npm start`
5. En la sección "Environment", agrega las mismas variables de tu archivo `.env`
   (`SEED_ADMIN_USER`, `SEED_ADMIN_PASSWORD`, `JWT_SECRET`, `CORS_ORIGIN`).
6. Dale a "Create Web Service". En unos minutos te da una URL como
   `https://tu-app.onrender.com` — esa ya es tu API funcionando en internet.

⚠️ Nota importante: en el plan gratuito de Render, el archivo de base de datos
(`planilla.db`) **no persiste** si el servicio se reinicia o "duerme" por
inactividad. Para producción real, el siguiente paso sería migrar a una base
de datos administrada (ver sección 7).

### Con Railway (alternativa similar):

1. Cuenta en https://railway.app
2. **New Project** → **Deploy from GitHub repo**
3. Railway detecta automáticamente que es Node.js y lo corre con `npm start`
4. Agrega las variables de entorno en la pestaña "Variables"
5. Railway sí ofrece volúmenes persistentes gratuitos pequeños, mejor para
   que tu archivo `.db` no se borre.

---

## 6. Conectar esto con el prototipo (frontend)

Ahora mismo el prototipo en React guarda todo con `window.storage` (memoria del
navegador). Para conectarlo a esta API real, cada función que hace
`window.storage.get/set` debería cambiar por un `fetch()` a estos endpoints,
por ejemplo:

```js
// En vez de window.storage.get(...)
const res = await fetch("https://tu-app.onrender.com/api/trabajadores", {
  headers: { Authorization: `Bearer ${token}` }
});
const trabajadores = await res.json();
```

Esto es un cambio más grande porque también hay que:
- Guardar el `token` después del login (en memoria de React, no en localStorage
  del navegador, por seguridad).
- Cambiar el formulario de login para que llame a `/api/auth/login` de verdad.

Si quieres, puedo hacer esta conexión completa como siguiente paso.

---

## 7. Qué falta para que sea 100% producción real (más allá de este backend)

- **Base de datos administrada**: migrar de SQLite en un archivo a PostgreSQL
  (ej. con Supabase o Neon, ambos con plan gratuito) para que no se pierda
  información si el servidor se reinicia.
- **HTTPS**: los hostings mencionados ya te lo dan automáticamente.
- **Dominio propio**: comprar un dominio (ej. en Namecheap, ~$10/año) y
  apuntarlo a tu hosting.
- **Registro legal**: si vas a tratar datos personales de trabajadores de
  verdad, la empresa debería registrar el banco de datos personales ante la
  Autoridad Nacional de Protección de Datos Personales del Perú (Ley N.° 29733).
- **Backups automáticos**: la mayoría de bases de datos administradas
  (Supabase, Neon, Railway) ya incluyen esto en su plan gratuito/básico.

---

## Resumen de lo que ya está resuelto de verdad (no simulado)

✅ Base de datos que persiste en disco
✅ Contraseñas encriptadas (scrypt, nunca en texto plano)
✅ Sesiones con token firmado y expiración (8 horas)
✅ Validaciones reales (DNI duplicado, campos obligatorios)
✅ Historial de pagos que no se pierde al "eliminar" un trabajador
✅ Cálculo automático de planilla (misma lógica validada en el prototipo)
