require('dotenv').config({ quiet: true });

const path = require('path');
const express = require('express');
const session = require('express-session');
const connectPgSimple = require('connect-pg-simple');
const methodOverride = require('method-override');
const pool = require('./db');
const attachLocals = require('./middleware/locals');
const { i18n, switchLanguage } = require('./middleware/i18n');
const authRoutes = require('./routes/auth');
const taskRoutes = require('./routes/tasks');
const projectRoutes = require('./routes/projects');

const app = express();
const PgSession = connectPgSimple(session);
const port = Number(process.env.PORT) || 3000;

if (!process.env.SESSION_SECRET) {
  throw new Error('Thiếu SESSION_SECRET. Hãy tạo file .env từ .env.example.');
}

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.set('trust proxy', 1);

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use(i18n);
app.use(express.urlencoded({ extended: false }));
app.use(methodOverride('_method'));

app.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ status: 'ok', database: 'connected' });
  } catch (error) {
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

app.use(session({
  store: new PgSession({ pool, createTableIfMissing: true }),
  name: 'task.sid',
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  },
}));
app.use(attachLocals);

app.get('/lang/:lang', switchLanguage);

app.get('/', (req, res) => {
  res.redirect(req.session.user ? '/tasks' : '/login');
});
app.use(authRoutes);
app.use('/tasks', taskRoutes);
app.use('/projects', projectRoutes);
app.use('/workspace', require('./routes/workspace'));

app.use((req, res) => {
  res.status(404).render('errors/404', { title: req.t('err.404Title') });
});

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  // Lỗi có thể xảy ra trước attachLocals (vd: session store lỗi): đặt giá trị mặc định cho header.
  const defaults = {
    isAdmin: false, currentUser: null, flash: null, currentPath: req.path, currentQuery: {}, currentUrl: '/', clientI18n: '{}',
  };
  Object.entries(defaults).forEach(([key, value]) => {
    if (!(key in res.locals)) res.locals[key] = value;
  });
  return res.status(500).render('errors/500', {
    title: req.t('err.errorTitle'),
    error: process.env.NODE_ENV === 'development' ? error : null,
  });
});

require('./db/init')().then(() => {
  app.listen(port, () => {
    console.log(`Task Management đang chạy tại http://localhost:${port}`);
  });
}).catch((error) => {
  console.error('Không thể cập nhật cơ sở dữ liệu:', error.message);
  process.exitCode = 1;
  return pool.end();
});
