const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
const STATUSES = ['TODO', 'IN_PROGRESS', 'COMPLETED'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'];

router.use(requireAuth);

// Id không phải số nguyên dương (vd: /tasks/abc) → 404 thay vì lỗi 500 từ PostgreSQL.
router.param('id', (req, res, next, id) => {
  if (!/^\d{1,9}$/.test(id) || Number(id) < 1) {
    return res.status(404).render('errors/404', { title: req.t('err.notFound') });
  }
  return next();
});

function cleanTask(body) {
  return {
    title: String(body.title || '').trim(),
    description: String(body.description || '').trim(),
    status: String(body.status || 'TODO'),
    priority: String(body.priority || 'MEDIUM'),
    dueDate: body.dueDate || null,
  };
}

// Kiểm tra cả định dạng YYYY-MM-DD lẫn ngày có thật (loại 2026-02-31).
function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateTask(task, t) {
  const errors = [];
  if (!task.title || task.title.length > 200) errors.push(t('v.title'));
  if (!STATUSES.includes(task.status)) errors.push(t('v.status'));
  if (!PRIORITIES.includes(task.priority)) errors.push(t('v.priority'));
  if (task.dueDate && !isValidDate(task.dueDate)) errors.push(t('v.dueDate'));
  return errors;
}

async function findOwnedTask(id, userId) {
  const result = await pool.query(
    `SELECT id, title, description, status, priority,
            TO_CHAR(due_date, 'YYYY-MM-DD') AS due_date,
            created_at, updated_at
     FROM tasks WHERE id = $1 AND user_id = $2`,
    [id, userId],
  );
  return result.rows[0];
}

router.get('/', async (req, res, next) => {
  const search = String(req.query.search || '').trim();
  const status = STATUSES.includes(req.query.status) ? req.query.status : '';
  const priority = PRIORITIES.includes(req.query.priority) ? req.query.priority : '';
  const view = req.query.view === 'list' ? 'list' : 'board';
  const values = [req.session.user.id];
  const conditions = ['user_id = $1'];

  if (search) {
    values.push(`%${search}%`);
    conditions.push(`(title ILIKE $${values.length} OR description ILIKE $${values.length})`);
  }
  if (status) {
    values.push(status);
    conditions.push(`status = $${values.length}`);
  }
  if (priority) {
    values.push(priority);
    conditions.push(`priority = $${values.length}`);
  }

  try {
    const [tasksResult, statsResult] = await Promise.all([
      pool.query(
        `SELECT id, title, description, status, priority,
                TO_CHAR(due_date, 'YYYY-MM-DD') AS due_date,
                (due_date < CURRENT_DATE AND status <> 'COMPLETED') AS is_overdue,
                COALESCE(due_date < CURRENT_DATE, false) AS is_past_due,
                updated_at
         FROM tasks
         WHERE ${conditions.join(' AND ')}
         ORDER BY
           CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END,
           due_date ASC NULLS LAST,
           created_at DESC`,
        values,
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'TODO')::int AS todo,
                COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS in_progress,
                COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
                COUNT(*) FILTER (WHERE due_date < CURRENT_DATE AND status <> 'COMPLETED')::int AS overdue
         FROM tasks WHERE user_id = $1`,
        [req.session.user.id],
      ),
    ]);

    const tasks = tasksResult.rows;
    const columns = STATUSES.map((key) => ({
      key,
      tasks: tasks.filter((task) => task.status === key),
    }));

    res.render('tasks/index', {
      title: req.t('tasks.title'),
      tasks,
      columns,
      view,
      stats: statsResult.rows[0],
      filters: { search, status, priority },
    });
  } catch (error) {
    next(error);
  }
});

router.get('/new', (req, res) => {
  res.render('tasks/form', {
    title: req.t('form.createTitle'), task: {}, errors: [], formAction: '/tasks', method: 'POST',
  });
});

router.post('/', async (req, res, next) => {
  const task = cleanTask(req.body);
  const errors = validateTask(task, req.t);
  if (errors.length) {
    return res.status(422).render('tasks/form', {
      title: req.t('form.createTitle'), task, errors, formAction: '/tasks', method: 'POST',
    });
  }

  try {
    await pool.query(
      `INSERT INTO tasks (title, description, status, priority, due_date, user_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [task.title, task.description, task.status, task.priority, task.dueDate, req.session.user.id],
    );
    req.session.flash = { type: 'success', message: req.t('msg.taskCreated') };
    res.redirect('/tasks');
  } catch (error) {
    next(error);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const task = await findOwnedTask(req.params.id, req.session.user.id);
    if (!task) return res.status(404).render('errors/404', { title: req.t('err.notFound') });
    return res.render('tasks/show', { title: task.title, task });
  } catch (error) {
    return next(error);
  }
});

router.get('/:id/edit', async (req, res, next) => {
  try {
    const task = await findOwnedTask(req.params.id, req.session.user.id);
    if (!task) return res.status(404).render('errors/404', { title: req.t('err.notFound') });
    return res.render('tasks/form', {
      title: req.t('form.editTitle'), task, errors: [], formAction: `/tasks/${task.id}`, method: 'PUT',
    });
  } catch (error) {
    return next(error);
  }
});

router.put('/:id', async (req, res, next) => {
  const task = cleanTask(req.body);
  task.id = req.params.id;
  const errors = validateTask(task, req.t);
  if (errors.length) {
    return res.status(422).render('tasks/form', {
      title: req.t('form.editTitle'), task, errors,
      formAction: `/tasks/${req.params.id}`, method: 'PUT',
    });
  }

  try {
    const result = await pool.query(
      `UPDATE tasks
       SET title = $1, description = $2, status = $3, priority = $4,
           due_date = $5, updated_at = NOW()
       WHERE id = $6 AND user_id = $7
       RETURNING id`,
      [task.title, task.description, task.status, task.priority, task.dueDate, req.params.id, req.session.user.id],
    );
    if (!result.rowCount) return res.status(404).render('errors/404', { title: req.t('err.notFound') });
    req.session.flash = { type: 'success', message: req.t('msg.taskUpdated') };
    return res.redirect(`/tasks/${req.params.id}`);
  } catch (error) {
    return next(error);
  }
});

// Chỉ cho phép quay về đường dẫn nội bộ thuộc /tasks (tránh open redirect).
function safeRedirect(value) {
  const target = String(value || '');
  return /^\/tasks(?:[/?]|$)/.test(target) ? target : '/tasks';
}

router.patch('/:id/status', async (req, res, next) => {
  const status = String(req.body.status || '');
  const wantsJson = req.accepts(['html', 'json']) === 'json';
  const redirectTo = safeRedirect(req.body.redirectTo);

  if (!STATUSES.includes(status)) {
    if (wantsJson) return res.status(422).json({ ok: false, message: req.t('msg.invalidStatus') });
    req.session.flash = { type: 'danger', message: req.t('msg.invalidStatus') };
    return res.redirect(redirectTo);
  }
  try {
    const result = await pool.query(
      `UPDATE tasks SET status = $1, updated_at = NOW()
       WHERE id = $2 AND user_id = $3`,
      [status, req.params.id, req.session.user.id],
    );
    if (wantsJson) {
      return result.rowCount
        ? res.json({ ok: true, status })
        : res.status(404).json({ ok: false, message: req.t('msg.taskNotFound') });
    }
    return res.redirect(redirectTo);
  } catch (error) {
    return next(error);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const result = await pool.query(
      'DELETE FROM tasks WHERE id = $1 AND user_id = $2',
      [req.params.id, req.session.user.id],
    );
    req.session.flash = result.rowCount
      ? { type: 'success', message: req.t('msg.taskDeleted') }
      : { type: 'warning', message: req.t('msg.taskDeleteMissing') };
    return res.redirect('/tasks');
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
