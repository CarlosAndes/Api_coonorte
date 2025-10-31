// index.js
import express from "express";
import http from "http";
import { Server } from "socket.io";
import cors from "cors";
import bcrypt from "bcryptjs";
import conexion from "./db.js"; // Conexión a MySQL

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "PUT", "DELETE"]
  }
});

// ==========================
// Registro de usuarios
// ==========================
app.post("/api/registro", async (req, res) => {
  const { nombre, email, documento, password } = req.body;
  if (!nombre || !email || !documento || !password) {
    return res.status(400).json({ mensaje: "Todos los campos son obligatorios" });
  }
  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    await conexion.execute(
      "INSERT INTO usuarios (nombre, email, documento, password) VALUES (?, ?, ?, ?)",
      [nombre, email, documento, hashedPassword]
    );
    res.json({ rol: "usuario", mensaje: "Usuario registrado correctamente" });
  } catch (error) {
    console.error(error);
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(400).json({ mensaje: "Este correo ya está registrado." });
    }
    res.status(500).json({ mensaje: "Error al registrar usuario" });
  }
});

// ==========================
// Login de usuarios
// ==========================
app.post("/api/login", async (req, res) => {
  const { user, pass } = req.body;
  if (!user || !pass) return res.status(400).json({ mensaje: "Usuario y contraseña requeridos" });
  try {
    const [rows] = await conexion.execute(
      "SELECT * FROM usuarios WHERE email = ? OR nombre = ?",
      [user, user]
    );
    if (rows.length === 0) return res.status(401).json({ mensaje: "Usuario o contraseña incorrectos" });
    const usuario = rows[0];
    const match = await bcrypt.compare(pass, usuario.password);
    if (!match) return res.status(401).json({ mensaje: "Usuario o contraseña incorrectos" });
    res.json({ nombre: usuario.nombre, email: usuario.email, rol: usuario.rol || "usuario" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error en el servidor" });
  }
});

// ==========================
// Registrar venta de tiquete (con validación de asientos y fecha)
// ==========================
app.post("/api/ventas", async (req, res) => {
  const {
    usuario_id,
    referencia,
    comprador,
    documento,
    origen,
    destino,
    hora,
    asientos,
    precio,
    fecha,        // <-- fecha del viaje (YYYY-MM-DD)
    fechaCompra,
    horaCompra,
    modoPago,
    pasajeros
  } = req.body;

  if (
    !referencia || !comprador || !documento || !origen || !destino ||
    !hora || !asientos || typeof precio === "undefined" || !fecha || !fechaCompra ||
    !horaCompra || !modoPago || !pasajeros
  ) {
    return res.status(400).json({ mensaje: "Todos los campos son obligatorios" });
  }

  // Asegurar asientos como array
  let asientosArray = Array.isArray(asientos) ? asientos : [];
  try {
    if (typeof asientos === "string") asientosArray = JSON.parse(asientos);
  } catch {}

  try {
    // Evitar insertar ventas duplicadas (misma referencia)
    const [existente] = await conexion.execute(
      "SELECT id FROM ventas WHERE referencia = ?",
      [referencia]
    );
    if (existente.length > 0) {
      return res.status(400).json({ mensaje: "Esta venta ya fue registrada anteriormente." });
    }

    // Verificar si algún asiento ya está ocupado para la misma ruta, hora y fecha
    const [rows] = await conexion.execute(
      "SELECT id, asientos FROM ventas WHERE origen = ? AND destino = ? AND hora = ? AND fecha = ?",
      [origen, destino, hora, fecha]
    );

    const asientosOcupados = [];
    for (const r of rows) {
      let asStored = r.asientos;
      try { if (typeof r.asientos === "string") asStored = JSON.parse(r.asientos); } catch {}
      if (Array.isArray(asStored)) {
        for (const s of asStored) {
          if (asientosArray.includes(s)) asientosOcupados.push(s);
        }
      }
    }

    if (asientosOcupados.length > 0) {
      return res.status(400).json({
        mensaje: `Los siguientes asientos ya están ocupados para este viaje: ${[...new Set(asientosOcupados)].join(", ")}`
      });
    }

    // Insertar venta
    const [result] = await conexion.execute(
      `INSERT INTO ventas
      (usuario_id, referencia, comprador, documento, origen, destino, hora, asientos, precio, fecha, fechaCompra, horaCompra, modoPago, pasajeros)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        usuario_id || null,
        referencia,
        comprador,
        documento,
        origen,
        destino,
        hora,
        JSON.stringify(asientosArray),
        precio,
        fecha,
        fechaCompra,
        horaCompra,
        modoPago,
        pasajeros
      ]
    );

    const nuevaCompra = {
      id: result.insertId,
      usuario_id,
      referencia,
      comprador,
      documento,
      origen,
      destino,
      hora,
      asientos: asientosArray,
      precio,
      fecha,
      fechaCompra,
      horaCompra,
      modoPago,
      pasajeros
    };

    // 🔥 Antes de emitir al socket, aseguramos que no se repita
    io.emit("nueva-compra", nuevaCompra);

    res.json({ mensaje: "Venta registrada correctamente", compra: nuevaCompra });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al registrar la venta" });
  }
});

// ==========================
// Eliminar venta por id
// ==========================
app.delete("/api/ventas/:id", async (req, res) => {
  const { id } = req.params;
  try {
    await conexion.execute("DELETE FROM ventas WHERE id = ?", [id]);
    res.json({ mensaje: "Venta eliminada correctamente" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al eliminar venta" });
  }
});

// ==========================
// Registrar encomienda
// ==========================
app.post("/api/encomiendas", async (req, res) => {
  const {
    cedulaRemitente,
    nombreRemitente,
    lugarRemitente,
    cedulaDestinatario,
    nombreDestinatario,
    lugarEntrega,
    fechaEnvio,
    reclamado
  } = req.body;

  if (
    !cedulaRemitente || !nombreRemitente || !lugarRemitente ||
    !cedulaDestinatario || !nombreDestinatario || !lugarEntrega || !fechaEnvio
  ) {
    return res.status(400).json({ mensaje: "Todos los campos son obligatorios" });
  }

  try {
    const [result] = await conexion.execute(
      `INSERT INTO encomiendas 
      (cedulaRemitente, nombreRemitente, lugarRemitente, cedulaDestinatario, nombreDestinatario, lugarEntrega, fechaEnvio, reclamado)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [cedulaRemitente, nombreRemitente, lugarRemitente, cedulaDestinatario, nombreDestinatario, lugarEntrega, fechaEnvio, reclamado ? 1 : 0]
    );

    const nuevaEncomienda = {
      id: result.insertId,
      cedulaRemitente,
      nombreRemitente,
      lugarRemitente,
      cedulaDestinatario,
      nombreDestinatario,
      lugarEntrega,
      fechaEnvio,
      reclamado
    };

    io.emit("nueva-encomienda", nuevaEncomienda);
    res.json({ mensaje: "Encomienda registrada correctamente", encomienda: nuevaEncomienda });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al registrar la encomienda" });
  }
});

// ==========================
// Listar todas las ventas
// ==========================
app.get("/api/ventas", async (req, res) => {
  try {
    const [rows] = await conexion.execute(
      "SELECT * FROM ventas GROUP BY referencia ORDER BY id DESC"
    );
    const ventas = rows.map((v) => ({
      ...v,
      asientos: (() => {
        try { return JSON.parse(v.asientos || "[]"); } catch { return v.asientos; }
      })(),
    }));
    res.json(ventas);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener ventas" });
  }
});

// ==========================
// Listar todas las encomiendas
// ==========================
app.get("/api/encomiendas", async (req, res) => {
  try {
    const [rows] = await conexion.execute("SELECT * FROM encomiendas ORDER BY id DESC");
    res.json(rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al obtener encomiendas" });
  }
});

// ==========================
// Actualizar encomienda (reclamado)
// ==========================
app.put("/api/encomiendas/:id", async (req, res) => {
  const { id } = req.params;
  const { reclamado } = req.body;
  try {
    await conexion.execute("UPDATE encomiendas SET reclamado = ? WHERE id = ?", [reclamado ? 1 : 0, id]);
    res.json({ mensaje: "Estado actualizado correctamente" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ mensaje: "Error al actualizar encomienda" });
  }
});

// ==========================
// Socket.IO conexión
// ==========================
io.on("connection", (socket) => {
  console.log("Usuario conectado: " + socket.id);
  socket.on("disconnect", () => {
    console.log("Usuario desconectado: " + socket.id);
  });
});

// ==========================
// Servidor escuchando
// ==========================
server.listen(3000, () => console.log("✅ Servidor corriendo en http://localhost:3000"));
