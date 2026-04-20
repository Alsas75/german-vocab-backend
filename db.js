const { Pool } = require('pg');
require('dotenv').config();

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    })
  : new Pool({
      host:     process.env.DB_HOST     || 'localhost',
      port:     parseInt(process.env.DB_PORT) || 5432,
      database: process.env.DB_NAME     || 'german_vocab',
      user:     process.env.DB_USER     || 'postgres',
      password: process.env.DB_PASSWORD || 'bJ0OcPwCirTDWUEE',
    });

// Устанавливаем схему public и проверяем соединение
pool.on('connect', (client) => {
  client.query('SET search_path TO public');
});

pool.query('SET search_path TO public; SELECT NOW()', (err, res) => {
  if (err) {
    console.error('❌ Ошибка подключения к PostgreSQL:', err.message);
    process.exit(1);
  } else {
    console.log('✅ PostgreSQL подключён:', res[1].rows[0].now);
  }
});

module.exports = pool;