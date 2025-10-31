// crearAdmin.js
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";

const DB_CONFIG = {
  host: "localhost",
  user: "root",
  password: "", // tu contraseña de MySQL si aplica
  database: "coonorte_bd",
};

const ADMIN = {
  nombre: "Administrador Coonorte",
  email: "taquilla.coonorte@gmail.com",
  documento: "1027890329",
  passwordPlain: "admin123",
  rol: "administrador",
};

async function main() {
  let conn;
  try {
    conn = await mysql.createConnection(DB_CONFIG);
    console.log("✅ Conectado a la base de datos coonorte_bd.");

    // 1) Borrar admin existente
    const [existing] = await conn.execute(
      "SELECT id FROM usuarios WHERE email = ?",
      [ADMIN.email]
    );

    if (existing.length > 0) {
      console.log("⚠️ Usuario admin existente encontrado. Se borrará antes de crear el nuevo.");
      await conn.execute("DELETE FROM usuarios WHERE email = ?", [ADMIN.email]);
      console.log("🗑️ Usuario admin anterior eliminado.");
    } else {
      console.log("ℹ️ No se encontró admin existente. Se creará uno nuevo.");
    }

    // 2) Hashear la contraseña
    const hashed = await bcrypt.hash(ADMIN.passwordPlain, 10);

    // 3) Insertar nuevo admin
    await conn.execute(
      "INSERT INTO usuarios (nombre, email, documento, password, rol) VALUES (?, ?, ?, ?, ?)",
      [ADMIN.nombre, ADMIN.email, ADMIN.documento, hashed, ADMIN.rol]
    );

    console.log(`✅ Administrador creado: ${ADMIN.email}`);
    console.log(`🔐 Contraseña en texto plano: ${ADMIN.passwordPlain}`);
    console.log(`🔐 Contraseña guardada en DB: (bcrypt hash) ${hashed}`);
    console.log("✅ Proceso terminado.");
  } catch (err) {
    console.error("❌ Error:", err.message || err);
  } finally {
    if (conn) await conn.end();
  }
}

main();
