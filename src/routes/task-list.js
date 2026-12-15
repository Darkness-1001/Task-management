const pool = require('../db');

const STATUSES = ['TODO', 'IN_PROGRESS', 'COMPLETED'];
const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'];
const DUE_FILTERS = ['overdue', 'today', 'week', 'none'];
const ORDER_BY = {
  due: "CASE WHEN t.status = 'COMPLETED' THEN 1 ELSE 0 END, t.due_date ASC NULLS LAST, t.created_at DESC",
  newest: 't.created_at DESC',
  updated: 't.updated_at DESC',
  priority: "CASE t.priority WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END, t.due_date ASC NULLS LAST",
};

function validId(value) {
  return typeof value === 'string' && /^\d{1,10}$/.test(value)
    && Number(value) >= 1 && Number(value) <= 2147483647;
}

function isValidDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function getTeamProject(projectId, userId) {
  const { rows: [project] } = await pool.query(
    `SELECT p.id, p.user_id, p.name, p.description
     FROM projects p JOIN project_members m ON m.project_id = p.id
     WHERE p.id = $1 AND p.is_team AND m.user_id = $2`,
    [projectId, userId],
  );
  return project;
}

async function getProjects(userId, { includeTeam = false } = {}) {
  const { rows } = await pool.query(
    `SELECT p.id, p.name, p.is_team FROM projects p
     WHERE p.user_id = $1 OR ($2 AND p.is_team AND EXISTS (
       SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = $1
     ))
     ORDER BY LOWER(p.name), p.id`,
    [userId, includeTeam],
  );
  return rows;
}

async function readTaskList(query, userId, teamViewerId) {
  const archived = query.archived === '1';
  const view = archived || query.view === 'list' ? 'list' : query.view === 'calendar' ? 'calendar' : 'board';
  const calendar = view === 'calendar' ? await getCalendarMonth(query.month) : null;
  const filters = {
    search: typeof query.search === 'string' ? query.search.trim().slice(0, 200) : '',
    status: STATUSES.includes(query.status) ? query.status : '',
    priority: PRIORITIES.includes(query.priority) ? query.priority : '',
    project: query.project === 'none' ? 'none' : validId(query.project) ? String(Number(query.project)) : '',
    due: DUE_FILTERS.includes(query.due) ? query.due : '',
    sort: typeof query.sort === 'string' && Object.hasOwn(ORDER_BY, query.sort) ? query.sort : '',
  };
  const values = [userId];
  const conditions = [archived ? 't.archived_at IS NOT NULL' : 't.archived_at IS NULL'];
  if (filters.project === 'none') conditions.push('t.project_id IS NULL');
  else if (filters.project) conditions.push(`t.project_id = $${values.push(filters.project)}`);
  if (teamViewerId !== undefined) {
    conditions.push('t.user_id = $1');
    conditions.push(`EXISTS (SELECT 1 FROM project_members m
      WHERE m.project_id = t.project_id AND m.user_id = $${values.push(teamViewerId)})`);
  } else {
    conditions.push(archived ? 't.user_id = $1' : `(t.user_id = $1 OR EXISTS (
      SELECT 1 FROM project_members m JOIN projects team ON team.id = m.project_id AND team.is_team
      WHERE m.project_id = t.project_id AND m.user_id = $1
    ))`);
  }

  const statsConditions = conditions.slice();
  const statsValues = values.slice();
  if (filters.search) {
    const index = values.push(filters.search);
    conditions.push(`(STRPOS(LOWER(t.title), LOWER($${index})) > 0
      OR STRPOS(LOWER(t.description), LOWER($${index})) > 0
      OR STRPOS(LOWER(p.name), LOWER($${index})) > 0
      OR LOWER('TF-' || t.id) = LOWER($${index}))`);
  }
  if (filters.status) conditions.push(`t.status = $${values.push(filters.status)}`);
  if (filters.priority) conditions.push(`t.priority = $${values.push(filters.priority)}`);
  if (filters.due === 'overdue') conditions.push("t.due_date < CURRENT_DATE AND t.status <> 'COMPLETED'");
  if (filters.due === 'today') conditions.push('t.due_date = CURRENT_DATE');
  if (filters.due === 'week') conditions.push('t.due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + 6');
  if (filters.due === 'none') conditions.push('t.due_date IS NULL');
  if (calendar) {
    const start = values.push(calendar.month + '-01');
    conditions.push(`t.due_date >= $${start}::date AND t.due_date < ($${start}::date + INTERVAL '1 month')`);
  }

  const tasks = pool.query(
    `SELECT t.id, t.title, t.description, t.status, t.priority, p.name AS project_name,
            p.is_team, t.assignee_id, assignee.name AS assignee_name,
            TO_CHAR(t.due_date, 'YYYY-MM-DD') AS due_date,
            (t.due_date < CURRENT_DATE AND t.status <> 'COMPLETED') AS is_overdue,
            COALESCE(t.due_date < CURRENT_DATE, FALSE) AS is_past_due,
            t.updated_at, t.archived_at, t.recurrence, TO_CHAR(t.start_time,'HH24:MI') AS start_time,
            steps.total_steps, steps.completed_steps
     FROM tasks t
     LEFT JOIN projects p ON p.id = t.project_id AND p.user_id = t.user_id
     LEFT JOIN users assignee ON assignee.id = t.assignee_id
     LEFT JOIN LATERAL (
       SELECT COUNT(*)::int AS total_steps, COUNT(*) FILTER (WHERE completed)::int AS completed_steps
       FROM task_steps WHERE task_id = t.id
     ) steps ON TRUE
     WHERE ${conditions.join(' AND ')}
     ORDER BY ${ORDER_BY[filters.sort || 'due']}, t.id DESC`,
    values,
  );
  return { tasks, statsConditions, statsValues, archived, view, calendar, filters };
}

async function getCalendarMonth(value) {
  let month = typeof value === 'string' ? value : '';
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) {
    const { rows: [today] } = await pool.query("SELECT TO_CHAR(CURRENT_DATE, 'YYYY-MM') AS month");
    month = today.month;
  }
  const first = new Date(month + '-01T00:00:00Z');
  const last = new Date(first);
  last.setUTCMonth(first.getUTCMonth() + 1, 0);
  const offset = (first.getUTCDay() + 6) % 7;
  const neighboringMonth = (direction) => {
    const date = new Date(first);
    date.setUTCMonth(date.getUTCMonth() + direction);
    if (date.getUTCFullYear() < 1000 || date.getUTCFullYear() > 9999) return '';
    return date.toISOString().slice(0, 7);
  };
  return {
    month,
    first,
    days: last.getUTCDate(),
    offset,
    previous: neighboringMonth(-1),
    next: neighboringMonth(1),
  };
}

function csvCell(value) {
  let cell = String(value ?? '');
  // Chặn bảng tính chạy nội dung do người dùng nhập dưới dạng công thức.
  if (/^[\t\r\n]|^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(cell)) cell = "'" + cell;
  return '"' + cell.replaceAll('"', '""') + '"';
}

module.exports = { STATUSES, PRIORITIES, DUE_FILTERS, validId, isValidDate, getProjects, getTeamProject, readTaskList, csvCell };
