const express = require('express');
const router  = express.Router();
const pool    = require('../db');
const { requireAuth } = require('../auth');

router.use(requireAuth);

const SR_INTERVALS = [1, 2, 4, 7, 15, 30, 90, 180, 365];

function nextInterval(repetitions, easeFactor) {
  if (repetitions === 0) return 1;
  if (repetitions === 1) return 2;
  return Math.round(SR_INTERVALS[Math.min(repetitions, SR_INTERVALS.length - 1)] * easeFactor);
}

// GET /api/words/difficult/review
router.get('/difficult/review', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT w.* FROM words w
       JOIN difficult_words dw ON dw.word_id = w.id
       WHERE w.user_id = $1 AND w.next_review <= NOW()
       ORDER BY w.next_review ASC`,
      [req.userId]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/words/difficult/all
router.get('/difficult/all', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT w.* FROM words w
       JOIN difficult_words dw ON dw.word_id = w.id
       WHERE w.user_id = $1
       ORDER BY dw.added_at DESC`,
      [req.userId]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// GET /api/words/:id
router.get('/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM words WHERE id = $1 AND user_id = $2',
      [req.params.id, req.userId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Слово не найдено' });
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/words — добавить слово
router.post('/', async (req, res) => {
  const { german, russian, part_of_speech, ipa, forms, examples, group_id } = req.body;
  if (!german || !russian || !group_id) {
    return res.status(400).json({ error: 'german, russian, group_id обязательны' });
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO words (german, russian, part_of_speech, ipa, forms, examples, group_id, user_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [german, russian, part_of_speech || '', ipa || null, forms || null, examples || null, group_id, req.userId]
    );
    res.status(201).json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/words/import — массовый импорт
router.post('/import', async (req, res) => {
  const { groupId, words } = req.body;
  if (!groupId || !Array.isArray(words)) {
    return res.status(400).json({ error: 'groupId и words обязательны' });
  }

  // Проверяем что группа принадлежит пользователю
  const { rows: groupRows } = await pool.query(
    'SELECT id FROM word_groups WHERE id = $1 AND user_id = $2',
    [groupId, req.userId]
  );
  if (!groupRows[0]) return res.status(403).json({ error: 'Группа не найдена' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let imported = 0;
    for (const w of words) {
      if (!w.german || !w.russian) continue;
      await client.query(
        `INSERT INTO words (german, russian, part_of_speech, ipa, forms, examples, group_id, user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT DO NOTHING`,
        [w.german, w.russian, w.part_of_speech || '', w.ipa || null,
         w.forms || null, w.examples || null, groupId, req.userId]
      );
      imported++;
    }
    await client.query('COMMIT');
    res.json({ imported });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

// PUT /api/words/:id
router.put('/:id', async (req, res) => {
  const { german, russian, part_of_speech, ipa, forms, examples } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE words SET german=$1, russian=$2, part_of_speech=$3,
       ipa=$4, forms=$5, examples=$6
       WHERE id=$7 AND user_id=$8 RETURNING *`,
      [german, russian, part_of_speech || '', ipa || null,
       forms || null, examples || null, req.params.id, req.userId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Слово не найдено' });
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// DELETE /api/words/:id
router.delete('/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      'DELETE FROM words WHERE id=$1 AND user_id=$2 RETURNING id',
      [req.params.id, req.userId]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Слово не найдено' });
    res.json({ deleted: rows[0].id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// POST /api/words/:id/rate — оценить карточку (алгоритм SR)
router.post('/:id/rate', async (req, res) => {
  const { rating } = req.body;
  if (!['again','hard','good','easy'].includes(rating)) {
    return res.status(400).json({ error: 'rating: again | hard | good | easy' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows } = await client.query(
      'SELECT * FROM words WHERE id=$1 AND user_id=$2 FOR UPDATE',
      [req.params.id, req.userId]
    );
    if (!rows[0]) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Слово не найдено' }); }

    let { repetitions, ease_factor, interval, is_difficult } = rows[0];
    ease_factor = parseFloat(ease_factor) || 2.5;
    let nextReview;

    if (rating === 'again') {
      repetitions = 0;
      interval = 1;
      ease_factor = Math.max(1.3, ease_factor * 0.8);
      nextReview = new Date(Date.now() + 60 * 1000); // +1 минута
      is_difficult = true;
      await client.query(
        'INSERT INTO difficult_words (word_id) VALUES ($1) ON CONFLICT DO NOTHING',
        [req.params.id]
      );
    } else if (rating === 'hard') {
      repetitions += 1;
      ease_factor = Math.max(1.3, ease_factor * 0.9);
      interval = nextInterval(repetitions, ease_factor);
      nextReview = new Date(Date.now() + interval * 86400 * 1000);
    } else if (rating === 'good') {
      repetitions += 1;
      interval = nextInterval(repetitions, ease_factor);
      nextReview = new Date(Date.now() + interval * 86400 * 1000);
      if (is_difficult) {
        is_difficult = false;
        await client.query('DELETE FROM difficult_words WHERE word_id=$1', [req.params.id]);
      }
    } else { // easy
      repetitions += 1;
      ease_factor = Math.min(4.0, ease_factor * 1.3);
      interval = nextInterval(repetitions, ease_factor);
      nextReview = new Date(Date.now() + interval * 86400 * 1000);
      is_difficult = false;
      await client.query('DELETE FROM difficult_words WHERE word_id=$1', [req.params.id]);
    }

    const { rows: updated } = await client.query(
      `UPDATE words SET repetitions=$1, ease_factor=$2, interval=$3,
       next_review=$4, is_difficult=$5 WHERE id=$6 RETURNING *`,
      [repetitions, ease_factor, interval, nextReview, is_difficult, req.params.id]
    );

    await client.query('COMMIT');
    res.json(updated[0]);
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

module.exports = router;
