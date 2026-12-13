const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');
const { validId } = require('./task-list');

const router = express.Router();

router.use(requireAuth);

router.param('id', (req, res, next, id) => {
  if (!validId(id)) {
    return res.status(404).render('errors/404', { title: req.t('err.notFound') });
  }
  return next();
});

function renderForm(req, res, project, errors = []) {
  return res.status(errors.length ? 422 : 200).render('projects/form', {
    title: req.t(project.id ? 'projects.edit' : 'projects.new'), project, errors,
  });
}

router.get('/', async (req, res) => {
  const { rows: projects } = await pool.query(
    `SELECT p.id, p.name, p.description,
            COUNT(t.id)::int AS active,
            COUNT(t.id) FILTER (WHERE t.status = 'COMPLETED')::int AS completed
     FROM projects p
     LEFT JOIN tasks t ON t.project_id = p.id AND t.user_id = p.user_id AND t.archived_at IS NULL
     WHERE p.user_id = $1
     GROUP BY p.id
     ORDER BY LOWER(p.name), p.id`,
    [req.session.user.id],
  );
  return res.render('projects/index', { title: req.t('projects.title'), projects });
});

router.get('/new', (req, res) => renderForm(req, res, {}));

router.get('/:id/edit', async (req, res) => {
  const { rows: [project] } = await pool.query(
    'SELECT id, name, description FROM projects WHERE id = $1 AND user_id = $2',
    [req.params.id, req.session.user.id],
  );
  if (!project) return res.status(404).render('errors/404', { title: req.t('err.notFound') });
  return renderForm(req, res, project);
});

async function saveProject(req, res) {
  const project = {
    id: req.params.id,
    name: String(req.body?.name || '').trim(),
    description: String(req.body?.description || '').trim(),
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
      : await pool.query('INSERT INTO projects (name, description, user_id) VALUES ($1, $2, $3)', values);
    if (!result.rowCount) return res.status(404).render('errors/404', { title: req.t('err.notFound') });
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

router.delete('/:id', async (req, res) => {
  const result = await pool.query(
    'DELETE FROM projects WHERE id = $1 AND user_id = $2',
    [req.params.id, req.session.user.id],
  );
  if (!result.rowCount) return res.status(404).render('errors/404', { title: req.t('err.notFound') });
  req.session.flash = { type: 'success', message: req.t('projects.deleted') };
  return res.redirect('/projects');
});

module.exports = router;
