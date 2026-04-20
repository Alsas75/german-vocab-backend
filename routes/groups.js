const express = require('express');
const router  = express.Router();
const pool    = require('../db');
const { requireAuth } = require('../auth');

// Все маршруты требуют авторизации
router.use(requireAuth);

// GET /api/groups — все группы пользователя
router.get('/', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM word_groups
       WHERE user_id = $1
       ORDER BY is_system DESC, date_created ASC`,
      [req.userId]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/groups/:id
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM word_groups WHERE id = $1 AND user_id = $2',
      [req.params.id, req.userId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Группа не найдена' });
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/groups — создать группу
router.post('/', async (req, res) => {
console.log('userId:', req.userId) 
  const { name, description } = req.body;
  if (!name) return res.status(400).json({ error: 'Название обязательно' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO word_groups (name, description, user_id)
       VALUES ($1, $2, $3) RETURNING *`,
      [name, description || null, req.userId]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// PUT /api/groups/:id — обновить группу
router.put('/:id', async (req, res) => {
  const { name, description } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE word_groups SET name = $1, description = $2
       WHERE id = $3 AND user_id = $4 AND is_system = FALSE
       RETURNING *`,
      [name, description || null, req.params.id, req.userId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Группа не найдена или системная' });
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// DELETE /api/groups/:id — удалить группу
router.delete('/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `DELETE FROM word_groups
       WHERE id = $1 AND user_id = $2 AND is_system = FALSE
       RETURNING id`,
      [req.params.id, req.userId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Группа не найдена или системная' });
    res.json({ deleted: rows[0].id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/groups/:id/words — слова в группе
router.get('/:id/words', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM words
       WHERE group_id = $1 AND user_id = $2
       ORDER BY date_created ASC`,
      [req.params.id, req.userId]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/groups/:id/review — слова для повторения
router.get('/:id/review', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM words
       WHERE group_id = $1 AND user_id = $2
         AND next_review <= NOW()
       ORDER BY next_review ASC`,
      [req.params.id, req.userId]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
