import mysql from "mysql2/promise";

const conexion = await mysql.createConnection({
  host: "localhost",
  user: "root",
  password: "",
  database: "coonorte_bd",
});

console.log("✅ Conectado a la base de datos coonorte_bd.");

export default conexion;

