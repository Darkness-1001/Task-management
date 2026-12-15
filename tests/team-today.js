const assert = require('node:assert/strict');

module.exports = async function testTeamToday({ request, post, pool, ownerEmail, memberEmail, useOwner, useMember }) {
  const { rows: [dates] } = await pool.query(
    "SELECT CURRENT_DATE::text AS today, (CURRENT_DATE - 1)::text AS yesterday, (CURRENT_DATE + 1)::text AS tomorrow",
  );
  const { rows: [member] } = await pool.query('SELECT id FROM users WHERE email = $1', [memberEmail]);
  const todayUrl = '/workspace/today';
  async function completedTotal() {
    const response = await request('/workspace/stats');
    assert.equal(response.status, 200);
    const total = (await response.text()).match(/<strong class="stat-value">(\d+)<\/strong>/);
    assert.ok(total);
    return Number(total[1]);
  }
  useOwner();
  const ownerCompletedBefore = await completedTotal();
  assert.equal((await post('/projects', { name: 'Nhóm kiểm thử', isTeam: '1' })).status, 302);
  const { rows: [project] } = await pool.query(
    'SELECT p.id, p.user_id FROM projects p JOIN users u ON u.id = p.user_id WHERE u.email = $1 AND p.is_team',
    [ownerEmail],
  );
  const teamUrl = `/projects/${project.id}`;
  const overviewUrls = ['/tasks', '/tasks?view=list', `/tasks?view=calendar&month=${dates.today.slice(0, 7)}`];
  for (const task of [
    { title: 'Việc riêng quá hạn', dueDate: dates.yesterday },
    { title: 'Việc riêng đến hạn', dueDate: dates.today },
    { title: 'Lịch riêng buổi sáng', dueDate: dates.today, startTime: '09:15', minutes: '45' },
  ]) {
    assert.equal((await post('/tasks', task)).status, 302);
  }
  const dashboard = await request(todayUrl);
  assert.equal(dashboard.status, 200);
  const todayHtml = await dashboard.text();
  assert.match(todayHtml, /Việc riêng quá hạn/);
  assert.match(todayHtml, /Việc riêng đến hạn/);
  assert.match(todayHtml, /Lịch riêng buổi sáng/);
  assert.match(todayHtml, /09:15–10:00/);
  const { rows: [personal] } = await pool.query(
    "SELECT id FROM tasks WHERE user_id = $1 AND title = 'Việc riêng quá hạn'", [project.user_id],
  );
  assert.equal((await post(todayUrl + '/reschedule', { task: personal.id, day: dates.yesterday })).status, 422);
  const rescheduled = await post(todayUrl + '/reschedule', { task: personal.id, day: dates.tomorrow });
  assert.equal(rescheduled.headers.get('location'), todayUrl);
  assert.doesNotMatch(await (await request(todayUrl)).text(), /Việc riêng quá hạn/);

  assert.equal((await post(teamUrl + '/invitations', { email: memberEmail.toUpperCase() })).status, 302);
  useMember();
  const memberCompletedBefore = await completedTotal();
  assert.match(await (await request('/projects')).text(), /Lời mời dự án/);
  assert.equal((await request(teamUrl)).status, 404);
  assert.doesNotMatch(await (await request('/tasks')).text(), /Nhóm kiểm thử/);
  assert.equal((await post('/tasks', { title: 'Không được tạo', teamProject: project.id })).status, 404);
  assert.equal((await post(teamUrl + '/invitations/accept')).headers.get('location'), teamUrl);
  assert.equal((await request(teamUrl)).status, 200);
  assert.equal((await request(`/tasks/new?team=${project.id}`)).status, 200);
  assert.equal((await post(teamUrl + '/invitations', { email: ownerEmail })).status, 404);
  assert.equal((await post('/tasks', {
    title: 'Việc nhóm có lịch lặp', teamProject: project.id, dueDate: dates.today,
    startTime: '14:00', minutes: '60', recurrence: 'daily',
  })).headers.get('location'), teamUrl);
  const { rows: [task] } = await pool.query(
    'SELECT id, user_id FROM tasks WHERE project_id = $1', [project.id],
  );
  const taskUrl = `/tasks/${task.id}`;
  assert.equal(task.user_id, project.user_id);
  assert.equal((await request(taskUrl)).status, 200);
  assert.equal((await request(taskUrl + '/edit')).status, 404);
  assert.equal((await request(`/tasks/${personal.id}`)).status, 404);
  assert.doesNotMatch(await (await request(todayUrl)).text(), /Việc nhóm có lịch lặp/);
  assert.equal((await post(teamUrl + '/assignment', { taskId: task.id, assigneeId: member.id })).status, 404);

  useOwner();
  assert.match(await (await request(teamUrl)).text(), /Việc nhóm có lịch lặp/);
  assert.equal((await post(teamUrl + '/assignment', { taskId: task.id, assigneeId: member.id })).status, 302);
  assert.equal((await post('/tasks', {
    title: 'Việc nhóm chưa giao', teamProject: project.id, dueDate: dates.today,
  })).headers.get('location'), teamUrl);
  assert.doesNotMatch(await (await request(todayUrl)).text(), /Việc nhóm có lịch lặp/);
  useMember();
  assert.match(await (await request(todayUrl)).text(), /Việc nhóm có lịch lặp/);
  for (const url of overviewUrls) {
    const response = await request(url);
    assert.equal(response.status, 200, url);
    const html = await response.text();
    assert.match(html, /Việc nhóm có lịch lặp/);
    assert.match(html, /Việc nhóm chưa giao/);
    assert.doesNotMatch(html, /Việc riêng đến hạn/);
  }
  const filteredBoard = await (await request(`/tasks?project=${project.id}`)).text();
  assert.match(filteredBoard, /Việc nhóm có lịch lặp/);
  assert.match(filteredBoard, new RegExp(`href="/tasks/new\\?team=${project.id}"`));
  const overviewCsv = await (await request(`/tasks/export.csv?project=${project.id}`)).text();
  assert.match(overviewCsv, /Việc nhóm có lịch lặp/);
  const moved = await post(taskUrl + '/status?_method=PATCH', { status: 'IN_PROGRESS' }, { accept: 'application/json' });
  assert.deepEqual(await moved.json(), { ok: true, status: 'IN_PROGRESS' });
  const completed = await post(taskUrl + '/status?_method=PATCH', { status: 'COMPLETED', redirectTo: todayUrl });
  assert.equal(completed.headers.get('location'), todayUrl);
  assert.equal(await completedTotal(), memberCompletedBefore + 1);
  const { rows } = await pool.query(
    'SELECT status, assignee_id, due_date::text FROM tasks WHERE project_id = $1 AND title = $2 ORDER BY id',
    [project.id, 'Việc nhóm có lịch lặp'],
  );
  assert.deepEqual(rows, [
    { status: 'COMPLETED', assignee_id: member.id, due_date: dates.today },
    { status: 'TODO', assignee_id: member.id, due_date: dates.tomorrow },
  ]);
  useOwner();
  assert.equal(await completedTotal(), ownerCompletedBefore);
  const { rows: [unassigned] } = await pool.query(
    "SELECT id FROM tasks WHERE project_id = $1 AND title = 'Việc nhóm chưa giao'", [project.id],
  );
  assert.equal((await post(`/tasks/${unassigned.id}/status?_method=PATCH`, { status: 'COMPLETED' })).status, 302);
  assert.equal(await completedTotal(), ownerCompletedBefore + 1);
  assert.equal((await post(teamUrl + '/members/remove', { email: memberEmail })).status, 302);
  assert.equal((await pool.query(
    'SELECT id FROM tasks WHERE project_id = $1 AND assignee_id IS NOT NULL', [project.id],
  )).rowCount, 0);
  useMember();
  assert.equal((await request(teamUrl)).status, 404);
  for (const url of overviewUrls) {
    assert.doesNotMatch(await (await request(url)).text(), /Việc nhóm có lịch lặp|Việc nhóm chưa giao/);
  }
  assert.equal((await request(taskUrl)).status, 404);
  assert.equal((await post(taskUrl + '/status?_method=PATCH', { status: 'TODO' })).status, 404);

  useOwner();
  assert.equal((await post(teamUrl + '/assignment', { taskId: task.id, assigneeId: project.user_id })).status, 302);
  assert.equal((await post(teamUrl + '?_method=DELETE')).status, 302);
  const { rows: [detached] } = await pool.query('SELECT project_id, assignee_id FROM tasks WHERE id = $1', [task.id]);
  assert.deepEqual(detached, { project_id: null, assignee_id: null });
};
