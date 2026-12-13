const assert = require('node:assert/strict');

module.exports = async function testWorkspace({ request, post, pool, email }) {
  const { rows: [owner] } = await pool.query('SELECT id FROM users WHERE email=$1',[email]);
  for (const path of ['plan','goals','notes','habits','focus','alerts','stats','assistant','data']) {
    const response = await request('/workspace/' + path);
    assert.equal(response.status,200,path);
    assert.doesNotMatch(await response.text(),/work\.\w+/);
  }
  assert.equal((await request('/workspace/admin')).status,404);
  const task = {
    title:'Lịch tháng', recurrence:'monthly', dueDate:'2024-01-31', startTime:'08:30',
    minutes:45, remindBefore:15,
  };
  assert.equal((await post('/tasks',task)).status,302);
  const { rows:[original] } = await pool.query(
    'SELECT id FROM tasks WHERE user_id=$1 AND title=$2',[owner.id,task.title]);
  const path = '/tasks/' + original.id;
  assert.equal((await request('/tasks/new?parent='+original.id)).status,200);
  const child = await post('/tasks',{title:'Nhiệm vụ độc lập',parentId:original.id});
  assert.equal(child.headers.get('location'),path);
  assert.match(await (await request(path)).text(),/Nhiệm vụ độc lập/);
  assert.match(await (await request(path + '/edit')).text(), /08:30/);
  assert.match(await (await request('/workspace/plan?day=2024-01-31')).text(), /09:15/);
  assert.match(await (await request('/workspace/alerts')).text(), /Lịch tháng/);
  await post('/workspace/alerts/dismiss',{id:original.id});
  assert.doesNotMatch(await (await request('/workspace/alerts')).text(), /Lịch tháng/);
  await post(path + '/steps',{title:'Chuẩn bị'});
  for (const status of ['COMPLETED','TODO','COMPLETED']) {
    assert.equal((await post(path+'/status?_method=PATCH',{status})).status,302);
  }
  const { rows } = await pool.query(`SELECT t.id,s.title FROM tasks t JOIN task_steps s ON s.task_id=t.id
    WHERE user_id=$1 AND due_date='2024-02-29'`,[owner.id]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].title,'Chuẩn bị');
  assert.equal((await post('/workspace/plan',{task:rows[0].id,day:'2024-03-01',start:'09:30',minutes:60})).status,302);
  assert.match(await (await request('/workspace/plan?day=2024-03-01')).text(),/10:30/);
  for (const kind of ['notes','goals','habits']) {
    const base = '/workspace/' + kind;
    assert.equal((await post(base+'/save',{title:'Kiểm thử',body:'Nội dung'})).status,302);
    const { rows:[item] } = await pool.query(
      'SELECT id,CURRENT_DATE::text AS day FROM journal WHERE user_id=$1 AND kind=$2',[owner.id,kind]);
    if (kind === 'habits') {
      await post(base+'/check',{...item,done:1});
      assert.match(await (await request(base)).text(), /1\/7/);
    }
    await post(base+'/save',{id:item.id,title:'Đã sửa',progress:80});
    assert.match(await (await request(base)).text(),/Đã sửa/);
    await post(base+'/remove',{id:item.id});
    assert.doesNotMatch(await (await request(base)).text(),/Đã sửa/);
  }
  assert.equal((await post('/workspace/focus/start',{task:original.id,minutes:25})).status,302);
  assert.match(await (await request('/workspace/focus')).text(),/data-timer=/);
  const { rows:[session] } = await pool.query('SELECT id FROM focus_sessions WHERE user_id=$1',[owner.id]);
  await post('/workspace/focus/end',{id:session.id});
  assert.doesNotMatch(await (await request('/workspace/focus')).text(), /data-timer=/);
  const records = await (await request('/workspace/data/tasks.json')).json();
  const imported = await post('/workspace/data/import',{records:JSON.stringify(records)});
  assert.equal(imported.status,302);
  const copy = await (await request('/workspace/data/tasks.json')).json();
  assert.equal(copy.length,2*records.length);
  assert.equal((await post('/workspace/data/import',{records:'[{}]'})).status,422);
};
