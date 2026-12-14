const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validId, getTeamProject, readTaskList, STATUSES } = require('./task-list');

const router = express.Router();

router.use(requireAuth);

function notFound(req, res) {
  return res.status(404).render('errors/404', { title: req.t('err.notFound') });
}

router.param('id', (req, res, next, id) => {
  return validId(id) ? next() : notFound(req, res);
});

function renderForm(req, res, project, errors = []) {
  return res.status(errors.length ? 422 : 200).render('projects/form', {
    title: req.t(project.id ? 'projects.edit' : 'projects.new'), project, errors,
  });
}

router.get('/', async (req, res) => {
  const userId = req.session.user.id;
  const [projects, invitations] = await Promise.all([
    pool.query(
      `SELECT p.id, p.name, p.description, p.is_team, p.user_id = $1 AS is_owner,
              COUNT(t.id)::int AS active,
              COUNT(t.id) FILTER (WHERE t.status = 'COMPLETED')::int AS completed
       FROM projects p
       LEFT JOIN tasks t ON t.project_id = p.id AND t.user_id = p.user_id AND t.archived_at IS NULL
       WHERE p.user_id = $1 OR EXISTS (
         SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = $1
       )
       GROUP BY p.id
       ORDER BY LOWER(p.name), p.id`,
      [userId],
    ),
    pool.query(
      `SELECT p.id, p.name, owner.name AS owner_name
       FROM project_members m JOIN projects p ON p.id = m.project_id
       JOIN users owner ON owner.id = p.user_id
       WHERE m.invitee_id = $1 AND m.user_id IS NULL ORDER BY LOWER(p.name), p.id`, [userId],
    ),
  ]);
  return res.render('projects/index', {
    title: req.t('projects.title'), projects: projects.rows, invitations: invitations.rows,
  });
});

router.get('/new', (req, res) => renderForm(req, res, {}));

router.get('/:id/edit', async (req, res) => {
  const { rows: [project] } = await pool.query(
    'SELECT id, name, description, is_team FROM projects WHERE id = $1 AND user_id = $2',
    [req.params.id, req.session.user.id],
  );
  if (!project) return notFound(req, res);
  return renderForm(req, res, project);
});

async function saveProject(req, res) {
  const project = {
    id: req.params.id,
    name: String(req.body?.name || '').trim(),
    description: String(req.body?.description || '').trim(),
    is_team: req.body?.isTeam === '1',
  };
  const errors = [];
  if (!project.name || project.name.length > 100) errors.push(req.t('projects.invalidName'));
  if (project.description.length > 1000) errors.push(req.t('projects.invalidDescription'));
  if (errors.length) return renderForm(req, res, project, errors);

  const values = [project.name, project.description, req.session.user.id];
  try {
    const result = project.id
      ? await pool.query(
        'UPDATE projects SET name = $1, description = $2 WHERE user_id = $3 AND id = $4',
        [...values, project.id],
      )
      : await pool.query('INSERT INTO projects (name, description, user_id, is_team) VALUES ($1, $2, $3, $4)',
        [...values, project.is_team]);
    if (!result.rowCount) return notFound(req, res);
  } catch (error) {
    if (error.code === '23505' && error.constraint === 'idx_projects_user_name') {
      return renderForm(req, res, project, [req.t('projects.duplicateName')]);
    }
    throw error;
  }
  req.session.flash = { type: 'success', message: req.t('projects.saved') };
  return res.redirect('/projects');
}

router.post('/', saveProject);
router.put('/:id', saveProject);

router.get('/:id', async (req, res) => {
  const userId = req.session.user.id;
  const project = await getTeamProject(req.params.id, userId);
  if (!project) return notFound(req, res);
  const isOwner = project.user_id === userId;
  const { tasks } = await readTaskList({ project: req.params.id }, project.user_id, userId);
  const [taskResult, memberResult] = await Promise.all([
    tasks,
    pool.query(
      `SELECT m.user_id, u.name, CASE WHEN $3 THEN m.email END AS email, u.disabled
       FROM project_members m LEFT JOIN users u ON u.id = m.user_id
       WHERE m.project_id = $1 AND ($3 OR m.user_id IS NOT NULL)
         AND EXISTS (SELECT 1 FROM project_members viewer WHERE viewer.project_id = $1 AND viewer.user_id = $2)
       ORDER BY (m.user_id = $4) DESC NULLS LAST, LOWER(COALESCE(u.name, m.email)), m.email`,
      [project.id, userId, isOwner, project.user_id],
    ),
  ]);
  const columns = STATUSES.map((key) => ({ key, tasks: taskResult.rows.filter((task) => task.status === key) }));
  return res.render('projects/team', { title: project.name, project, isOwner, columns, members: memberResult.rows });
});

router.post('/:id/invitations', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const project = await getTeamProject(req.params.id, req.session.user.id);
  if (!project || project.user_id !== req.session.user.id) return notFound(req, res);
  if (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    req.session.flash = { type: 'danger', message: req.t('v.email') };
    return res.redirect(`/projects/${project.id}#members`);
  }
  const result = await pool.query(
    `INSERT INTO project_members (project_id,email,invitee_id)
     SELECT p.id,u.email,u.id FROM projects p JOIN users u ON u.email = $3 AND NOT u.disabled
     WHERE p.id = $1 AND p.user_id = $2 AND p.is_team FOR KEY SHARE OF p,u
     ON CONFLICT (project_id,email) DO NOTHING`, [project.id, project.user_id, email],
  );
  req.session.flash = {
    type: result.rowCount ? 'success' : 'warning',
    message: req.t(result.rowCount ? 'team.invited' : 'team.inviteUnavailable'),
  };
  return res.redirect(`/projects/${project.id}#members`);
});

router.post('/:id/invitations/accept', async (req, res) => {
  const { id } = req.session.user;
  const result = await pool.query(
    `UPDATE project_members SET user_id = $2, invitee_id = NULL
     WHERE project_id = $1 AND invitee_id = $2 AND user_id IS NULL`,
    [req.params.id, id],
  );
  if (!result.rowCount) return notFound(req, res);
  return res.redirect(`/projects/${Number(req.params.id)}`);
});

router.post('/:id/invitations/decline', async (req, res) => {
  const result = await pool.query(
    'DELETE FROM project_members WHERE project_id = $1 AND invitee_id = $2 AND user_id IS NULL',
    [req.params.id, req.session.user.id],
  );
  if (!result.rowCount) return notFound(req, res);
  return res.redirect('/projects');
});

router.post('/:id/members/remove', async (req, res) => {
  const result = await pool.query(
    `DELETE FROM project_members m USING projects p
     WHERE m.project_id = p.id AND p.id = $1 AND p.user_id = $2 AND p.is_team AND m.email = $3
       AND m.user_id IS DISTINCT FROM p.user_id`,
    [req.params.id, req.session.user.id, req.body?.email],
  );
  if (!result.rowCount) return notFound(req, res);
  req.session.flash = { type: 'success', message: req.t('team.removed') };
  return res.redirect(`/projects/${Number(req.params.id)}#members`);
});

router.post('/:id/assignment', async (req, res) => {
  const project = await getTeamProject(req.params.id, req.session.user.id);
  if (!project || project.user_id !== req.session.user.id) return notFound(req, res);
  const { taskId, assigneeId } = req.body || {};
  if (!validId(taskId) || (assigneeId !== '' && !validId(assigneeId))) return notFound(req, res);
  const result = await pool.query(
    `UPDATE tasks SET assignee_id = $4, updated_at = NOW()
     WHERE id = $3 AND project_id = $1 AND user_id = $2 AND archived_at IS NULL
       AND ($4::int IS NULL OR EXISTS (
         SELECT 1 FROM project_members m JOIN users u ON u.id = m.user_id
         WHERE m.project_id = $1 AND m.user_id = $4 AND NOT u.disabled FOR KEY SHARE OF m
       ))`, [project.id, project.user_id, taskId, assigneeId || null],
  );
  if (!result.rowCount) {
    req.session.flash = { type: 'danger', message: req.t('team.invalidAssignment') };
  } else {
    req.session.flash = { type: 'success', message: req.t('team.assignmentSaved') };
  }
  return res.redirect(`/projects/${project.id}#task-${Number(taskId)}`);
});

router.delete('/:id', async (req, res) => {
  const result = await pool.query(
    'DELETE FROM projects WHERE id = $1 AND user_id = $2',
    [req.params.id, req.session.user.id],
  );
  if (!result.rowCount) return notFound(req, res);
  req.session.flash = { type: 'success', message: req.t('projects.deleted') };
  return res.redirect('/projects');
});

module.exports = router;
