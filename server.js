const express = require('express');
const cors    = require('cors');
require('dotenv').config();

const app = express();

app.use(cors({ origin: '*' }));
app.use(express.json());

app.use('/api/groups', require('./routes/groups'));
app.use('/api/words',  require('./routes/words'));

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString() });
});

const PORT = process.env.API_PORT || 3000;
app.listen(PORT, '127.0.0.1', () => {
  console.log(`🚀 API-сервер запущен: http://localhost:${PORT}`);
  console.log(`   Healthcheck: http://localhost:${PORT}/api/health`);
});
