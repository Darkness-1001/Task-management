const pool = require('../db');
const STATUSES = ['TODO', 'IN_PROGRESS', 'COMPLETED'];
const PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'];

// Ngày dạng "YYYY-MM-DD" hoặc Date -> chuỗi theo ngôn ngữ.
// VI: 31/12/2026 · EN: Dec 31, 2026
function makeFormatDate(lang, locale) {
  return function formatDate(value) {
    if (!value) return '';
    const isDateOnly = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = isDateOnly ? new Date(`${value}T00:00:00Z`) : new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    const options = lang === 'en'
      ? { year: 'numeric', month: 'short', day: 'numeric' }
      : { year: 'numeric', month: '2-digit', day: '2-digit' };
    if (isDateOnly) options.timeZone = 'UTC';
    return date.toLocaleDateString(locale, options);
  };
}

function makeFormatDateTime(locale) {
  return (value) => (value ? new Date(value).toLocaleString(locale, {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }) : '');
}

// Mã công việc: TF-12
function taskKey(id) {
  return `TF-${id}`;
}

// "Nguyễn Văn An" -> "NA"
function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toUpperCase();
}

// Nhúng JSON an toàn vào thẻ <script>.
function safeJson(value) {
  const unsafe = new RegExp(`[<>&${String.fromCharCode(0x2028, 0x2029)}]`, 'g');
  const backslash = String.fromCharCode(92);
  return JSON.stringify(value).replace(unsafe, (char) => `${backslash}u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

// Cần chạy sau middleware i18n (req.t, req.lang).
async function attachLocals(req, res, next) {
  const user = req.session.user;
  if (user) {
    const result = await pool.query('SELECT id FROM users WHERE id = $1 AND NOT disabled', [user.id]);
    if (!result.rowCount) {
      return req.session.destroy(() => res.redirect('/login'));
    }
  }
  res.locals.isAdmin = Boolean(user && String(user.id) === process.env.ADMIN_USER_ID);
  const { t } = req;
  res.locals.currentUser = req.session.user || null;
  res.locals.flash = req.session.flash || null;
  res.locals.currentPath = req.path;
  res.locals.currentQuery = req.query;
  res.locals.currentUrl = req.originalUrl;
  res.locals.STATUS_LABELS = Object.fromEntries(STATUSES.map((key) => [key, t(`status.${key}`)]));
  res.locals.PRIORITY_LABELS = Object.fromEntries(PRIORITIES.map((key) => [key, t(`priority.${key}`)]));
  res.locals.formatDate = makeFormatDate(req.lang, res.locals.locale);
  res.locals.formatDateTime = makeFormatDateTime(res.locals.locale);
  res.locals.taskKey = taskKey;
  res.locals.initials = initials;
  res.locals.clientI18n = safeJson({
    invalid: t('work.invalid'),
    'theme.toLight': t('theme.toLight'),
    'theme.toDark': t('theme.toDark'),
    'board.empty': t('board.empty'),
    'msg.statusError': t('msg.statusError'),
    'stats.percentDone': t('stats.percentDone'),
  });
  if (req.path !== '/workspace/alerts' || !req.query.count) delete req.session.flash;
  next();
}

module.exports = attachLocals;
