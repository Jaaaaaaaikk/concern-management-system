import mysql from 'mysql2/promise'

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,

  waitForConnections: true,
  connectionLimit: 10,
  // Fail requests promptly under sustained overload instead of accumulating an
  // unbounded in-memory waiter queue. Tune alongside the DB server connection cap.
  queueLimit: 100
})

export default pool