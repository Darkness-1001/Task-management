require('dotenv').config({ quiet: true });

const assert = require('node:assert/strict');
const pool = require('../src/db');

const baseUrl = process.env.TEST_BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
const testEmail = `taskflow-test-${Date.now()}@example.com`;
const otherEmail = `other-${testEmail}`;
const password = 'TestPassword2026';
let cookie = '';

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (cookie) headers.cookie = cookie;
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
    redirect: 'manual',
  });
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  return response;
}

function post(path, data = {}, headers = {}) {
  return request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(data).toString(),
  });
}

function register(email) {
  return post('/register', { name: 'Tài khoản kiểm thử', email, password, confirmPassword: password });
}

async function run() {
  try {
    let response = await request('/login');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Đăng nhập/);

    response = await register(testEmail);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/tasks');

    response = await request('/tasks');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Công việc của tôi/);

    response = await post('/projects', { name: 'Dự án kiểm thử', description: 'Mô tả dự án' });
    assert.equal(response.status, 302);
    const { rows: [project] } = await pool.query(
      'SELECT p.id FROM projects p JOIN users u ON u.id = p.user_id WHERE u.email = $1', [testEmail],
    );
    assert.ok(project);
    assert.equal((await post('/projects', { name: 'Dự án kiểm thử' })).status, 422);
    assert.equal((await post(`/projects/${project.id}?_method=PUT`, { name: 'Dự án đã đổi tên' })).status, 302);
    assert.match(await (await request('/projects')).text(), /Dự án đã đổi tên/);

    response = await post('/tasks', {
      title: 'Công việc kiểm thử',
      description: '=SUM(1,2)',
      status: 'TODO',
      priority: 'HIGH',
      dueDate: '2000-02-29',
      projectId: project.id,
    });
    assert.equal(response.status, 302);

    const taskResult = await pool.query(
      `SELECT tasks.id FROM tasks
       JOIN users ON users.id = tasks.user_id
       WHERE users.email = $1 AND tasks.title = $2`,
      [testEmail, 'Công việc kiểm thử'],
    );
    const taskId = taskResult.rows[0]?.id;
    assert.ok(taskId, 'Công việc chưa được ghi vào PostgreSQL');
    response = await request(`/tasks?project=${project.id}`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), new RegExp(`id="task-${taskId}"`));

    response = await request(`/tasks/${taskId}`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Công việc kiểm thử/);

    response = await request(`/tasks?view=list&project=${project.id}&due=overdue&sort=priority&search=TF-${taskId}`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Công việc kiểm thử/);
    response = await request('/tasks?view=calendar&month=2000-02', { headers: { 'accept-language': 'en' } });
    assert.equal(response.status, 200);
    const calendar = await response.text();
    assert.match(calendar, /February 2000/);
    assert.match(calendar, /datetime="2000-02-29"/);
    assert.match(calendar, /Công việc kiểm thử/);

    response = await request(`/tasks/export.csv?project=${project.id}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-disposition'), /taskflow\.csv/);
    assert.match(await response.text(), /"'=SUM\(1,2\)"/);
    assert.equal((await post(`/tasks/${taskId}/steps`, { title: 'Chuẩn bị tài liệu' })).status, 302);
    const { rows: [step] } = await pool.query('SELECT id FROM task_steps WHERE task_id = $1', [taskId]);
    assert.ok(step);
    const stepPath = `/tasks/${taskId}/steps/${step.id}`;
    assert.equal((await post(`${stepPath}?_method=PATCH`, { completed: 'true' })).status, 302);
    assert.equal((await post(`${stepPath}?_method=PATCH`, { title: 'Chuẩn bị báo cáo' })).status, 302);
    assert.match(await (await request(`/tasks/${taskId}`)).text(), /1\/1 việc con hoàn thành/);

    await require("./workspace")({ request, post, pool, email: testEmail });
    const ownerCookie = cookie;
    cookie = '';
    assert.equal((await register(otherEmail)).status, 302);
    assert.equal((await request(`/tasks/${taskId}`)).status, 404);
    assert.equal((await request(`/projects/${project.id}/edit`)).status, 404);
    assert.equal((await post(`/tasks/${taskId}/archive`)).status, 404);
    assert.equal((await post(`/tasks/${taskId}/duplicate`)).status, 404);
    assert.equal((await post(`${stepPath}?_method=DELETE`)).status, 404);
    assert.equal((await post('/tasks', { title: 'Dự án ngoài tài khoản', projectId: project.id })).status, 422);
    response = await request(`/tasks/export.csv?project=${project.id}`);
    assert.doesNotMatch(await response.text(), /Công việc kiểm thử|Dự án đã đổi tên/);
    const memberCookie = cookie;
    await require('./team-today')({
      request, post, pool, ownerEmail: testEmail, memberEmail: otherEmail,
      useOwner() { cookie = ownerCookie; },
      useMember() { cookie = memberCookie; },
    });
    cookie = memberCookie;
    assert.equal((await post('/logout')).status, 302);
    cookie = ownerCookie;

    response = await post(`/tasks/${taskId}/status?_method=PATCH`, { status: 'IN_PROGRESS' }, { accept: 'application/json' });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, status: 'IN_PROGRESS' });
    response = await post(`/tasks/${taskId}?_method=PUT`, {
      title: 'Công việc đã cập nhật',
      description: 'Đã kiểm thử chức năng sửa.',
      status: 'COMPLETED',
      priority: 'MEDIUM',
      dueDate: '2000-02-29',
    });
    assert.equal(response.status, 302);

    response = await post(`/tasks/${taskId}/duplicate`);
    assert.equal(response.status, 302);
    const duplicatePath = response.headers.get('location');
    assert.match(duplicatePath, /^\/tasks\/\d+$/);
    assert.notEqual(duplicatePath, `/tasks/${taskId}`);
    const duplicate = await (await request(duplicatePath)).text();
    assert.match(duplicate, /Chuẩn bị báo cáo/);
    assert.match(duplicate, /0\/1 việc con hoàn thành/);
    const { rows: [duplicatedTask] } = await pool.query('SELECT status, project_id FROM tasks WHERE id = $1', [
      duplicatePath.split('/').at(-1),
    ]);
    assert.deepEqual(duplicatedTask, { status: 'TODO', project_id: project.id });
    assert.equal((await post(`${stepPath}?_method=DELETE`)).status, 302);

    assert.equal((await post(`/tasks/${taskId}/archive`)).status, 302);
    assert.doesNotMatch(await (await request('/tasks')).text(), new RegExp(`href="/tasks/${taskId}"`));
    assert.match(await (await request('/tasks?archived=1')).text(), new RegExp(`href="/tasks/${taskId}"`));
    assert.match(await (await request('/tasks/export.csv?archived=1')).text(), new RegExp(`TF-${taskId}`));
    assert.equal((await post(`/projects/${project.id}?_method=DELETE`)).status, 302);
    assert.equal((await post(`/tasks/${taskId}/restore`)).status, 302);
    assert.match(await (await request('/tasks?view=list&project=none')).text(), new RegExp(`href="/tasks/${taskId}"`));
    response = await post(`/tasks/${taskId}?_method=DELETE`);
    assert.equal(response.status, 302);
    assert.equal((await request(`/tasks/${taskId}`)).status, 404);

    assert.equal((await post('/logout')).status, 302);
    assert.equal((await post('/login', { email: testEmail, password })).status, 302);
    assert.equal((await post('/logout')).status, 302);

    console.log('Smoke test đạt: tài khoản, công việc, dự án, lịch, Hôm nay, dự án nhóm, quyền truy cập, lưu trữ và CSV.');
  } finally {
    await pool.query('DELETE FROM users WHERE email = ANY($1)', [[testEmail, otherEmail]]);
    await pool.end();
  }
}

run().catch((error) => {
  console.error('Smoke test thất bại:', error);
  process.exitCode = 1;
});
