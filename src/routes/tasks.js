const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const { STATUSES, PRIORITIES, DUE_FILTERS, validId, isValidDate, getProjects, getTeamProject, readTaskList, csvCell } = require('./task-list');

const router = express.Router();

router.use(requireAuth);

function notFound(req, res) {
  return res.status(404).render('errors/404', { title: req.t('err.notFound') });
}

router.param('id', (req, res, next, id) => validId(id) ? next() : notFound(req, res));
router.param('stepId', (req, res, next, id) => validId(id) ? next() : notFound(req, res));

function cleanTask(body = {}) {
  return {
    title: String(body.title || '').trim(),
    description: String(body.description || '').trim(),
    status: String(body.status || 'TODO'),
    priority: String(body.priority || 'MEDIUM'),
    due_date: body.dueDate ? String(body.dueDate) : null,
    parent_id: body.parentId || null,
    recurrence: body.recurrence || 'none',
    start_time: body.startTime || null,
    minutes: Number(body.minutes || 30),
    remind_before: body.remindBefore ? Number(body.remindBefore) : null,
    project_id: body.projectId === undefined ? undefined : String(body.projectId) || null,
  };
}

function validateTask(task, t) {
  const errors = [];
  if (!task.title || task.title.length > 200) errors.push(t('v.title'));
  if (!STATUSES.includes(task.status)) errors.push(t('v.status'));
  if (!PRIORITIES.includes(task.priority)) errors.push(t('v.priority'));
  if (task.due_date && !isValidDate(task.due_date)) errors.push(t('v.dueDate'));
  if (task.parent_id && !validId(task.parent_id)) errors.push(t('work.invalid'));
  if (task.project_id && !validId(task.project_id)) errors.push(t('projects.invalidSelection'));
  if (!['none', 'daily', 'weekly', 'monthly'].includes(task.recurrence)
      || (task.start_time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(task.start_time))
      || !Number.isInteger(task.minutes) || task.minutes < 1 || task.minutes > 1440
      || ![null, 0, 5, 15, 30, 60, 1440].includes(task.remind_before)
      || (!task.due_date && (task.start_time || task.recurrence !== 'none' || task.remind_before !== null))) {
    errors.push(t('work.invalidSchedule'));
  }
  return errors;
}

async function findTask(id, userId, includeTeam = false) {
  const { rows: [task] } = await pool.query(
    `SELECT t.id, t.title, t.description, t.status, t.priority, t.project_id, p.name AS project_name,
            TO_CHAR(t.due_date, 'YYYY-MM-DD') AS due_date,
            (t.due_date < CURRENT_DATE AND t.status <> 'COMPLETED') AS is_overdue,
            t.created_at, t.updated_at, t.archived_at, t.recurrence, t.user_id = $2 AS is_owner,
            p.is_team, assignee.name AS assignee_name,
            CASE WHEN t.user_id = $2 OR (parent.project_id = t.project_id AND parent.archived_at IS NULL)
                 THEN t.parent_id END AS parent_id,
            TO_CHAR(t.start_time,'HH24:MI') AS start_time, t.minutes, t.remind_before
     FROM tasks t LEFT JOIN projects p ON p.id = t.project_id AND p.user_id = t.user_id
     LEFT JOIN users assignee ON assignee.id = t.assignee_id
     LEFT JOIN tasks parent ON parent.id = t.parent_id
     WHERE t.id = $1 AND (t.user_id = $2 OR ($3 AND t.archived_at IS NULL AND p.is_team AND EXISTS (
       SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = $2
     )))`,
    [id, userId, includeTeam],
  );
  return task;
}

router.get('/', async (req, res) => {
  const userId = req.session.user.id;
  const { tasks, statsConditions, statsValues, ...list } = await readTaskList(req.query, userId);
  const [tasksResult, statsResult, projects] = await Promise.all([
    tasks,
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'TODO')::int AS todo,
              COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS in_progress,
              COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed,
              COUNT(*) FILTER (WHERE due_date < CURRENT_DATE AND status <> 'COMPLETED')::int AS overdue
       FROM tasks t WHERE ${statsConditions.join(' AND ')}`,
      statsValues,
    ),
    getProjects(userId, { includeTeam: !list.archived }),
  ]);
  const columns = STATUSES.map((key) => ({
    key,
    tasks: tasksResult.rows.filter((task) => task.status === key),
  }));
  return res.render('tasks/index', {
    ...list,
    title: req.t(list.archived ? 'archive.title' : 'tasks.title'),
    tasks: tasksResult.rows,
    columns,
    stats: statsResult.rows[0],
    projects,
    dueFilters: DUE_FILTERS,
  });
});

router.get('/export.csv', async (req, res) => {
  const { tasks } = await readTaskList(req.query, req.session.user.id);
  const { rows } = await tasks;
  const headings = ['table.key', 'table.title', 'form.description', 'projects.project', 'table.status',
    'table.priority', 'table.due', 'archive.date', 'table.updated'];
  const records = [
    headings.map((key) => req.t(key)),
    ...rows.map((task) => [
      `TF-${task.id}`, task.title, task.description, task.project_name, req.t(`status.${task.status}`),
      req.t(`priority.${task.priority}`), task.due_date, task.archived_at?.toISOString(),
      task.updated_at.toISOString(),
    ]),
  ];
  const csv = records.map((record) => record.map(csvCell).join(',')).join('\r\n');
  return res.set('Cache-Control', 'private, no-store')
    .attachment('taskflow.csv').type('text/csv; charset=utf-8').send('\uFEFF' + csv + '\r\n');
});

async function renderForm(req, res, task, errors = [], teamProject = null) {
  const projects = teamProject ? [] : await getProjects(req.session.user.id);
  return res.status(errors.length ? 422 : 200).render('tasks/form', {
    title: req.t(task.id ? 'form.editTitle' : 'form.createTitle'),
    task,
    errors,
    projects,
    teamProject,
  });
}

router.get('/new', async (req, res) => {
  if (req.query.team !== undefined) {
    if (!validId(req.query.team)) return notFound(req, res);
    const teamProject = await getTeamProject(req.query.team, req.session.user.id);
    if (!teamProject) return notFound(req, res);
    return renderForm(req, res, {}, [], teamProject);
  }
  if (validId(req.query.parent)) {
    const parent = await findTask(req.query.parent, req.session.user.id);
    if (!parent) return notFound(req,res);
    return renderForm(req,res,{parent_id:parent.id,project_id:parent.project_id});
  }
  const projectId = validId(req.query.project) ? Number(req.query.project) : null;
  return renderForm(req, res, { project_id: projectId });
});

router.get('/:id', async (req, res) => {
  const task = await findTask(req.params.id, req.session.user.id, true);
  if (!task) return notFound(req, res);
  const [steps, children] = await Promise.all([
    pool.query('SELECT id,title,completed FROM task_steps WHERE task_id=$1 ORDER BY id', [task.id]),
    pool.query(
      `SELECT id,title,status FROM tasks WHERE parent_id=$1
       AND ($2 OR (project_id=$3 AND archived_at IS NULL)) ORDER BY id`,
      [task.id, task.is_owner, task.project_id],
    ),
  ]);
  return res.render('tasks/show', { title: task.title, task, steps: steps.rows, children: children.rows });
});

router.get('/:id/edit', async (req, res) => {
  const task = await findTask(req.params.id, req.session.user.id);
  if (!task) return notFound(req, res);
  return renderForm(req, res, task);
});

async function saveTask(req, res) {
  const task = { ...cleanTask(req.body), id: req.params.id };
  const teamId = req.body?.teamProject;
  if (teamId !== undefined) {
    if (task.id || !validId(teamId)) return notFound(req, res);
    const teamProject = await getTeamProject(teamId, req.session.user.id);
    if (!teamProject) return notFound(req, res);
    task.parent_id = null;
    task.project_id = teamId;
    const errors = validateTask(task, req.t);
    if (errors.length) return renderForm(req, res, task, errors, teamProject);
    const result = await pool.query(
      `INSERT INTO tasks (title,description,status,priority,due_date,recurrence,start_time,minutes,remind_before,project_id,user_id)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,p.id,p.user_id
       FROM projects p JOIN project_members m ON m.project_id = p.id
       WHERE p.id = $10 AND p.is_team AND m.user_id = $11 FOR KEY SHARE OF p,m`,
      [task.title, task.description, task.status, task.priority, task.due_date, task.recurrence,
        task.start_time, task.minutes, task.remind_before, teamId, req.session.user.id],
    );
    if (!result.rowCount) return notFound(req, res);
    req.session.flash = { type: 'success', message: req.t('msg.taskCreated') };
    return res.redirect(`/projects/${teamProject.id}`);
  }
  const errors = validateTask(task, req.t);
  if (errors.length) return renderForm(req, res, task, errors);

  const { title, description, status, priority, due_date: dueDate, project_id: projectId } = task;
  const values = [title, description, status, priority, dueDate, projectId ?? null, req.session.user.id];
  const schedule = [task.recurrence, task.start_time, task.minutes, task.remind_before];
  try {
    const result = task.id
      ? await pool.query(
        `UPDATE tasks SET title = $1, description = $2, status = $3, priority = $4, due_date = $5,
           project_id = CASE WHEN $9 THEN $6 ELSE project_id END, updated_at = NOW(),
           recurrence = CASE WHEN $14 THEN $10 ELSE recurrence END,
           start_time = CASE WHEN $14 THEN $11 ELSE start_time END,
           minutes = CASE WHEN $14 THEN $12 ELSE minutes END,
           remind_before = CASE WHEN $14 THEN $13 ELSE remind_before END
         WHERE user_id = $7 AND id = $8`,
        [...values, task.id, projectId !== undefined, ...schedule, req.body.recurrence !== undefined || !dueDate],
      )
      : await pool.query(
        `INSERT INTO tasks (title, description, status, priority, due_date, project_id, user_id,
                            recurrence,start_time,minutes,remind_before,parent_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [...values, ...schedule, task.parent_id],
      );
    if (!result.rowCount) return notFound(req, res);
  } catch (error) {
    if (error.constraint === 'tasks_parent_owner_fkey') return notFound(req,res);
    if (error.code === '23503' && error.constraint === 'tasks_project_owner_fkey') {
      return renderForm(req, res, task, [req.t('projects.invalidSelection')]);
    }
    throw error;
  }

  req.session.flash = { type: 'success', message: req.t(task.id ? 'msg.taskUpdated' : 'msg.taskCreated') };
  if (!task.id && task.parent_id) return res.redirect('/tasks/' + task.parent_id);
  return res.redirect(task.id ? `/tasks/${task.id}` : projectId ? `/tasks?project=${Number(projectId)}` : '/tasks');
}

router.post('/', saveTask);
router.put('/:id', saveTask);

router.patch('/:id/status', async (req, res) => {
  const status = String(req.body?.status || '');
  const wantsJson = req.accepts(['html', 'json']) === 'json';
  const target = String(req.body?.redirectTo || '');
  const redirectTo = /^\/tasks(?:[/?]|$)/.test(target) || /^\/projects\/\d+$/.test(target)
    || target === '/workspace/today' ? target : '/tasks';

  if (!STATUSES.includes(status)) {
    if (wantsJson) return res.status(422).json({ ok: false, message: req.t('msg.invalidStatus') });
    req.session.flash = { type: 'danger', message: req.t('msg.invalidStatus') };
    return res.redirect(redirectTo);
  }
  const result = await pool.query(
    `UPDATE tasks t SET status = $1, updated_at = NOW()
     WHERE t.id = $2 AND (t.user_id = $3 OR (t.archived_at IS NULL AND EXISTS (
       SELECT 1 FROM project_members m
       WHERE m.project_id = t.project_id AND m.user_id = $3 FOR KEY SHARE OF m
     )))`,
    [status, req.params.id, req.session.user.id],
  );
  if (!result.rowCount) {
    if (wantsJson) return res.status(404).json({ ok: false, message: req.t('msg.taskNotFound') });
    return notFound(req, res);
  }
  return wantsJson ? res.json({ ok: true, status }) : res.redirect(redirectTo);
});

router.post('/:id/archive', async (req, res) => {
  const result = await pool.query(
    'UPDATE tasks SET archived_at = COALESCE(archived_at, NOW()) WHERE id = $1 AND user_id = $2',
    [req.params.id, req.session.user.id],
  );
  if (!result.rowCount) return notFound(req, res);
  req.session.flash = { type: 'success', message: req.t('archive.saved') };
  return res.redirect('/tasks?archived=1');
});

router.post('/:id/restore', async (req, res) => {
  const result = await pool.query(
    'UPDATE tasks SET archived_at = NULL WHERE id = $1 AND user_id = $2',
    [req.params.id, req.session.user.id],
  );
  if (!result.rowCount) return notFound(req, res);
  req.session.flash = { type: 'success', message: req.t('archive.restored') };
  return res.redirect(`/tasks/${req.params.id}`);
});

router.post('/:id/duplicate', async (req, res) => {
  const copyTask = () => pool.query(
    `WITH source AS (
       SELECT id, title, description, priority, due_date, project_id, user_id
       FROM tasks WHERE id = $1 AND user_id = $2
     ), copied_task AS (
       INSERT INTO tasks (title, description, priority, due_date, project_id, user_id)
       SELECT title, description, priority, due_date, project_id, user_id FROM source
       RETURNING id
     ), copied_steps AS (
       INSERT INTO task_steps (task_id, title)
       SELECT copied_task.id, s.title
       FROM copied_task CROSS JOIN source JOIN task_steps s ON s.task_id = source.id
       ORDER BY s.id
     )
     SELECT id FROM copied_task`,
    [req.params.id, req.session.user.id],
  );
  const { rows: [copy] } = await copyTask().catch((error) => {
    // Đọc lại công việc nếu dự án vừa bị xóa cùng lúc.
    if (error.code === '23503' && error.constraint === 'tasks_project_owner_fkey') return copyTask();
    throw error;
  });
  if (!copy) return notFound(req, res);
  req.session.flash = { type: 'success', message: req.t('msg.duplicated') };
  return res.redirect(`/tasks/${copy.id}`);
});

router.post('/:id/steps', async (req, res) => {
  const taskId = req.params.id;
  const title = String(req.body?.title || '').trim();
  if (!title || title.length > 200) {
    req.session.flash = { type: 'danger', message: req.t('steps.invalidTitle') };
    return res.redirect(`/tasks/${taskId}#steps`);
  }
  const result = await pool.query(
    `INSERT INTO task_steps (task_id, title)
     SELECT id, $1 FROM tasks WHERE id = $2 AND user_id = $3 FOR KEY SHARE`,
    [title, taskId, req.session.user.id],
  );
  if (!result.rowCount) return notFound(req, res);
  return res.redirect(`/tasks/${taskId}#steps`);
});

router.patch('/:id/steps/:stepId', async (req, res) => {
  const { id, stepId } = req.params;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : null;
  const completed = req.body?.completed;
  if ((title !== null && (!title.length || title.length > 200))
      || (title === null && !['true', 'false'].includes(completed))) {
    req.session.flash = { type: 'danger', message: req.t('steps.invalidEdit') };
    return res.redirect(`/tasks/${id}#steps`);
  }
  const result = await pool.query(
    `UPDATE task_steps s SET title = COALESCE($1, s.title), completed = COALESCE($2, s.completed)
     FROM tasks t WHERE t.id = s.task_id AND t.id = $3 AND t.user_id = $4 AND s.id = $5`,
    [title, title === null ? completed : null, id, req.session.user.id, stepId],
  );
  if (!result.rowCount) return notFound(req, res);
  return res.redirect(`/tasks/${id}#steps`);
});

router.delete('/:id/steps/:stepId', async (req, res) => {
  const { id, stepId } = req.params;
  const result = await pool.query(
    `DELETE FROM task_steps s USING tasks t
     WHERE t.id = s.task_id AND t.id = $1 AND t.user_id = $2 AND s.id = $3`,
    [id, req.session.user.id, stepId],
  );
  if (!result.rowCount) return notFound(req, res);
  return res.redirect(`/tasks/${id}#steps`);
});

router.delete('/:id', async (req, res) => {
  const result = await pool.query(
    'DELETE FROM tasks WHERE id = $1 AND user_id = $2 RETURNING archived_at',
    [req.params.id, req.session.user.id],
  );
  req.session.flash = result.rowCount
    ? { type: 'success', message: req.t('msg.taskDeleted') }
    : { type: 'warning', message: req.t('msg.taskDeleteMissing') };
  return res.redirect(result.rows[0]?.archived_at ? '/tasks?archived=1' : '/tasks');
});

module.exports = router;
