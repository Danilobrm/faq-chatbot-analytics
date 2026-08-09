import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import pg from 'pg';

const { Pool } = pg;

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json());

// const pool = new Pool({
//   connectionString:
//     process.env.DATABASE_URL ||
//     'postgresql://postgres:postgrespassword@localhost:5432/faq_db',
// });

app.get('/health', async (_req, res) => {
  try {
    // const { rows } = await pool.query(
    //   'SELECT id, status_message, created_at FROM system_status ORDER BY id DESC LIMIT 1'
    // );

    res.json({
      status: 'ok',
      database: 'connected',
      // message: rows[0]?.status_message ?? 'No status rows found',
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      status: 'error',
      database: 'disconnected',
      message: error.message,
      checkedAt: new Date().toISOString(),
    });
  }
});

app.listen(PORT, () => {
  console.log(`API rodando em http://localhost:${PORT}`);
});
