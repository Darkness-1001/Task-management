const {
  LANGUAGES, DEFAULT_LANG, COOKIE_NAME, translate,
} = require('../i18n');

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  const match = header.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

// Chọn ngôn ngữ: cookie người dùng đã chọn > ngôn ngữ trình duyệt > tiếng Việt.
function detectLanguage(req) {
  const saved = readCookie(req, COOKIE_NAME);
  if (saved && LANGUAGES[saved]) return saved;
  const header = req.headers['accept-language'];
  if (!header || header.trim() === '*') return DEFAULT_LANG;
  return req.acceptsLanguages('vi', 'en') || DEFAULT_LANG;
}

function i18n(req, res, next) {
  const lang = detectLanguage(req);
  req.lang = lang;
  req.t = (key, params) => translate(lang, key, params);
  res.locals.lang = lang;
  res.locals.locale = LANGUAGES[lang].locale;
  res.locals.LANGUAGES = LANGUAGES;
  res.locals.t = req.t;
  next();
}

// Chỉ quay về đường dẫn nội bộ (bắt đầu bằng "/" nhưng không phải "//").
function safeLocalPath(value) {
  const target = String(value || '');
  return /^\/(?![/\\])/.test(target) ? target : '/';
}

function switchLanguage(req, res) {
  const lang = LANGUAGES[req.params.lang] ? req.params.lang : DEFAULT_LANG;
  res.cookie(COOKIE_NAME, lang, {
    maxAge: 365 * 24 * 60 * 60 * 1000,
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
  });
  res.redirect(safeLocalPath(req.query.next));
}

module.exports = { i18n, switchLanguage, safeLocalPath };
