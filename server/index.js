import express from 'express';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'club.sqlite'));
db.exec(`PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, group_name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS attendance (id INTEGER PRIMARY KEY AUTOINCREMENT, member_id INTEGER NOT NULL REFERENCES members(id), attendance_date TEXT NOT NULL, checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(member_id, attendance_date));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS members_name_group ON members(name, group_name);`);
if (!db.prepare('PRAGMA table_info(attendance)').all().some(column => column.name === 'status')) {
  db.exec("ALTER TABLE attendance ADD COLUMN status TEXT NOT NULL DEFAULT 'attending'");
}

function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
function passwordValid(password, stored) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
if (!db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get()) {
  db.prepare("INSERT INTO settings (key, value) VALUES ('admin_password', ?)").run(passwordHash(process.env.INITIAL_ADMIN_PASSWORD || '123456!'));
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const isClubDay = date => [1, 3, 5].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
const tokenHash = token => createHash('sha256').update(token).digest('hex');
function getToken(req) { return (req.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith('court_admin='))?.slice(12); }
function isAdmin(req) {
  const token = getToken(req);
  return !!token && !!db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?').get(tokenHash(token), Date.now());
}
function requireAdmin(req, res, next) { if (!isAdmin(req)) return res.status(401).json({ error: '관리자 로그인이 필요합니다.' }); next(); }
function validName(value) { return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 60; }
function apiError(res, status, message) { return res.status(status).json({ error: message }); }
function checkOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && new URL(origin).host !== req.headers.host) return apiError(res, 403, '허용되지 않은 요청입니다.');
  next();
}
app.use('/api', checkOrigin);

app.get('/api/overview', (req, res) => {
  const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : today();
  const members = db.prepare(`SELECT m.id, m.name, m.group_name AS groupName, a.checked_at AS checkedAt, a.status
    FROM members m LEFT JOIN attendance a ON a.member_id = m.id AND a.attendance_date = ?
    ORDER BY m.name COLLATE NOCASE, m.id`).all(date);
  res.json({ today: today(), date, members });
});
app.post('/api/attendance', (req, res) => {
  const memberId = Number(req.body.memberId);
  const status = req.body.status;
  if (!isClubDay(today())) return apiError(res, 400, '참가 응답은 운영일인 월·수·금에만 가능합니다.');
  if (!Number.isSafeInteger(memberId) || memberId < 1) return apiError(res, 400, '회원을 선택해 주세요.');
  if (!['attending', 'absent'].includes(status)) return apiError(res, 400, '참석 또는 불참을 선택해 주세요.');
  if (!db.prepare('SELECT 1 FROM members WHERE id = ?').get(memberId)) return apiError(res, 404, '회원을 찾을 수 없습니다.');
  db.prepare(`INSERT INTO attendance (member_id, attendance_date, status) VALUES (?, ?, ?)
    ON CONFLICT(member_id, attendance_date) DO UPDATE SET status = excluded.status, checked_at = CURRENT_TIMESTAMP`).run(memberId, today(), status);
  res.json({ saved: true, status, date: today() });
});
app.get('/api/admin/session', (req, res) => res.json({ authenticated: isAdmin(req) }));
app.post('/api/admin/login', (req, res) => {
  const password = req.body.password;
  const stored = db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get().value;
  if (typeof password !== 'string' || !passwordValid(password, stored)) return apiError(res, 401, '비밀번호가 올바르지 않습니다.');
  const token = randomBytes(32).toString('hex');
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)').run(tokenHash(token), Date.now() + 7 * 86400000);
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `court_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}`);
  res.json({ authenticated: true });
});
app.post('/api/admin/logout', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(getToken(req)));
  res.setHeader('Set-Cookie', 'court_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ authenticated: false });
});
app.post('/api/admin/password', requireAdmin, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const stored = db.prepare("SELECT value FROM settings WHERE key = 'admin_password'").get().value;
  if (typeof currentPassword !== 'string' || !passwordValid(currentPassword, stored)) return apiError(res, 400, '현재 비밀번호가 올바르지 않습니다.');
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) return apiError(res, 400, '새 비밀번호는 8~128자로 입력해 주세요.');
  db.prepare("UPDATE settings SET value = ? WHERE key = 'admin_password'").run(passwordHash(newPassword));
  db.prepare('DELETE FROM sessions').run();
  res.setHeader('Set-Cookie', 'court_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ changed: true });
});
app.post('/api/admin/members', requireAdmin, (req, res) => {
  const name = req.body.name?.trim();
  const group = typeof req.body.groupName === 'string' ? req.body.groupName.trim() : '';
  if (!validName(name) || group.length > 60) return apiError(res, 400, '이름은 1~60자, 그룹은 60자 이내로 입력해 주세요.');
  try {
    const result = db.prepare('INSERT INTO members (name, group_name) VALUES (?, ?)').run(name, group);
    res.json({ id: result.lastInsertRowid });
  } catch { apiError(res, 409, '동일한 이름과 그룹의 회원이 이미 있습니다.'); }
});
app.post('/api/admin/members/import', requireAdmin, (req, res) => {
  const rows = req.body.rows;
  if (!Array.isArray(rows) || rows.length > 2000) return apiError(res, 400, '한 번에 최대 2,000명까지 가져올 수 있습니다.');
  let added = 0, skipped = 0;
  const insert = db.prepare('INSERT OR IGNORE INTO members (name, group_name) VALUES (?, ?)');
  db.exec('BEGIN');
  try {
    for (const row of rows) {
      const name = typeof row.name === 'string' ? row.name.trim() : '';
      const group = typeof row.groupName === 'string' ? row.groupName.trim() : '';
      if (!validName(name) || group.length > 60) { skipped++; continue; }
      if (insert.run(name, group).changes) added++; else skipped++;
    }
    db.exec('COMMIT');
    res.json({ added, skipped });
  } catch (err) { db.exec('ROLLBACK'); apiError(res, 400, '명단을 가져오지 못했습니다.'); }
});
app.delete('/api/admin/members/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return apiError(res, 400, '잘못된 회원 번호입니다.');
  db.prepare('DELETE FROM attendance WHERE member_id = ?').run(id);
  const result = db.prepare('DELETE FROM members WHERE id = ?').run(id);
  if (!result.changes) return apiError(res, 404, '회원을 찾을 수 없습니다.');
  res.json({ deleted: true });
});
app.use(express.static(path.join(root, 'dist')));
app.get('/{*path}', (req, res) => res.sendFile(path.join(root, 'dist', 'index.html')));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: '서버 오류가 발생했습니다.' }); });

const port = Number(process.env.PORT || 3000);
app.listen(port, '0.0.0.0', () => console.log(`COURT CLUB running on ${port}`));
