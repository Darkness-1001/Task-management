CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS projects (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  description VARCHAR(1000) NOT NULL DEFAULT '',
  UNIQUE (id, user_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_user_name ON projects(user_id, LOWER(name));

CREATE TABLE IF NOT EXISTS tasks (
  id SERIAL PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'TODO'
    CHECK (status IN ('TODO', 'IN_PROGRESS', 'COMPLETED')),
  priority VARCHAR(10) NOT NULL DEFAULT 'MEDIUM'
    CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
  due_date DATE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS project_id INTEGER;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tasks_project_owner_fkey' AND conrelid = 'tasks'::regclass
  ) THEN
    ALTER TABLE tasks ADD CONSTRAINT tasks_project_owner_fkey
      FOREIGN KEY (project_id, user_id) REFERENCES projects(id, user_id)
      ON DELETE SET NULL (project_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS task_steps (
  id SERIAL PRIMARY KEY,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  completed BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_task_steps_task_id ON task_steps(task_id, id);
CREATE INDEX IF NOT EXISTS idx_tasks_project_owner ON tasks(project_id, user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user_id ON tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);

ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recurrence TEXT NOT NULL DEFAULT 'none'
  CHECK (recurrence IN ('none','daily','weekly','monthly'));
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS next_created BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS start_time TIME;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS minutes INTEGER NOT NULL DEFAULT 30 CHECK (minutes BETWEEN 1 AND 1440);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS remind_before INTEGER CHECK (remind_before BETWEEN 0 AND 10080);
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS dismissed BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS parent_id INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS tasks_id_owner ON tasks(id,user_id);
CREATE INDEX IF NOT EXISTS tasks_parent ON tasks(parent_id,user_id);
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conname='tasks_parent_owner_fkey' AND conrelid='tasks'::regclass) THEN
    ALTER TABLE tasks ADD CONSTRAINT tasks_parent_owner_fkey
      FOREIGN KEY (parent_id,user_id) REFERENCES tasks(id,user_id) ON DELETE SET NULL (parent_id);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION task_dates() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'COMPLETED' THEN
    NEW.completed_at := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.status <> 'COMPLETED' THEN
    NEW.completed_at := NOW();
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.due_date,NEW.start_time,NEW.remind_before)
      IS DISTINCT FROM (OLD.due_date,OLD.start_time,OLD.remind_before) THEN
    NEW.dismissed := FALSE;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER task_dates BEFORE INSERT OR UPDATE ON tasks
FOR EACH ROW EXECUTE FUNCTION task_dates();

-- Mỗi lần hoàn thành chỉ tạo tối đa một kỳ tiếp theo, kể cả khi mở lại.
CREATE OR REPLACE FUNCTION repeat_task() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  next_id INTEGER;
  next_date DATE;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'COMPLETED' THEN RETURN NULL; END IF;
  next_date := CASE NEW.recurrence
    WHEN 'daily' THEN NEW.due_date + 1
    WHEN 'weekly' THEN NEW.due_date + 7
    WHEN 'monthly' THEN (NEW.due_date + INTERVAL '1 month')::date
  END;
  IF next_date IS NULL OR next_date > DATE '9999-12-31' THEN RETURN NULL; END IF;
  UPDATE tasks SET next_created = TRUE WHERE id = NEW.id AND user_id = NEW.user_id AND NOT next_created;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO tasks (user_id,title,description,priority,project_id,due_date,recurrence,start_time,minutes,remind_before,parent_id)
    VALUES (NEW.user_id,NEW.title,NEW.description,NEW.priority,NEW.project_id,next_date,
            NEW.recurrence,NEW.start_time,NEW.minutes,NEW.remind_before,NEW.parent_id) RETURNING id INTO next_id;
  INSERT INTO task_steps (task_id,title) SELECT next_id,title FROM task_steps WHERE task_id = NEW.id ORDER BY id;
  RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER repeat_task AFTER INSERT OR UPDATE OF status ON tasks
FOR EACH ROW WHEN (NEW.status = 'COMPLETED' AND NEW.recurrence <> 'none' AND NOT NEW.next_created)
EXECUTE FUNCTION repeat_task();

CREATE TABLE IF NOT EXISTS journal (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('goals','habits','notes')),
  title VARCHAR(200) NOT NULL,
  body VARCHAR(5000) NOT NULL DEFAULT '',
  deadline DATE,
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS journal_owner ON journal(user_id,kind);
CREATE TABLE IF NOT EXISTS habit_days (
  habit_id INTEGER REFERENCES journal ON DELETE CASCADE,
  day DATE NOT NULL DEFAULT CURRENT_DATE,
  PRIMARY KEY (habit_id,day)
);
CREATE TABLE IF NOT EXISTS focus_sessions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
  task_id INTEGER REFERENCES tasks ON DELETE SET NULL,
  started TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  duration INTEGER NOT NULL CHECK (duration BETWEEN 1 AND 120),
  finished TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS focus_active ON focus_sessions(user_id) WHERE finished IS NULL;
