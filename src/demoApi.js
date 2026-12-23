const storeKey = 'court-club-pages-demo-v1';
const sessionKey = 'court-club-pages-admin-session';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const isClubDay = date => [1, 3, 5].includes(new Date(`${date}T00:00:00Z`).getUTCDay());
function read() {
  try { return JSON.parse(localStorage.getItem(storeKey)) || { members: [], attendance: [], password: '123456!', nextId: 1 }; }
  catch { return { members: [], attendance: [], password: '123456!', nextId: 1 }; }
}
function save(data) { localStorage.setItem(storeKey, JSON.stringify(data)); }
function fail(message) { throw new Error(message); }
function requireAdmin() { if (sessionStorage.getItem(sessionKey) !== 'yes') fail('관리자 로그인이 필요합니다.'); }
export async function demoApi(url, options = {}) {
  const data = read();
  const body = options.body ? JSON.parse(options.body) : {};
  const method = options.method || 'GET';
  const [pathname, query] = url.split('?');
  if (pathname === '/api/overview' && method === 'GET') {
    const date = new URLSearchParams(query || '').get('date') || today();
    return { today: today(), date, members: data.members.map(member => { const row = data.attendance.find(row => row.memberId === member.id && row.date === date); return { ...member, status: row ? row.status || 'attending' : null, checkedAt: row?.checkedAt || null }; }).sort((a, b) => a.name.localeCompare(b.name, 'ko')) };
  }
  if (pathname === '/api/attendance' && method === 'POST') {
    if (!isClubDay(today())) fail('참가 응답은 운영일인 월·수·금에만 가능합니다.');
    const memberId = Number(body.memberId);
    const status = body.status;
    if (!data.members.some(member => member.id === memberId)) fail('회원을 찾을 수 없습니다.');
    if (!['attending', 'absent'].includes(status)) fail('참석 또는 불참을 선택해 주세요.');
    const existing = data.attendance.find(row => row.memberId === memberId && row.date === today());
    if (existing) { existing.status = status; existing.checkedAt = new Date().toISOString().slice(0, 19).replace('T', ' '); }
    else data.attendance.push({ memberId, date: today(), status, checkedAt: new Date().toISOString().slice(0, 19).replace('T', ' ') });
    save(data);
    return { saved: true, status, date: today() };
  }
  if (pathname === '/api/admin/session') return { authenticated: sessionStorage.getItem(sessionKey) === 'yes' };
  if (pathname === '/api/admin/login' && method === 'POST') {
    if (body.password !== data.password) fail('비밀번호가 올바르지 않습니다.');
    sessionStorage.setItem(sessionKey, 'yes'); return { authenticated: true };
  }
  if (pathname === '/api/admin/logout' && method === 'POST') { requireAdmin(); sessionStorage.removeItem(sessionKey); return { authenticated: false }; }
  requireAdmin();
  if (pathname === '/api/admin/password' && method === 'POST') {
    if (body.currentPassword !== data.password) fail('현재 비밀번호가 올바르지 않습니다.');
    if (typeof body.newPassword !== 'string' || body.newPassword.length < 8) fail('새 비밀번호는 8자 이상 입력해 주세요.');
    data.password = body.newPassword; save(data); sessionStorage.removeItem(sessionKey); return { changed: true };
  }
  if (pathname === '/api/admin/members' && method === 'POST') {
    const name = String(body.name || '').trim(); const groupName = String(body.groupName || '').trim();
    if (!name || name.length > 60 || groupName.length > 60) fail('이름은 1~60자, 그룹은 60자 이내로 입력해 주세요.');
    if (data.members.some(member => member.name === name && member.groupName === groupName)) fail('동일한 이름과 그룹의 회원이 이미 있습니다.');
    const id = data.nextId++; data.members.push({ id, name, groupName }); save(data); return { id };
  }
  if (pathname === '/api/admin/members/import' && method === 'POST') {
    if (!Array.isArray(body.rows) || body.rows.length > 2000) fail('한 번에 최대 2,000명까지 가져올 수 있습니다.');
    let added = 0, skipped = 0;
    for (const row of body.rows) {
      const name = String(row.name || '').trim(); const groupName = String(row.groupName || '').trim();
      if (!name || name.length > 60 || groupName.length > 60 || data.members.some(member => member.name === name && member.groupName === groupName)) { skipped++; continue; }
      data.members.push({ id: data.nextId++, name, groupName }); added++;
    }
    save(data); return { added, skipped };
  }
  if (pathname.startsWith('/api/admin/members/') && method === 'DELETE') {
    const id = Number(pathname.split('/').pop());
    if (!data.members.some(member => member.id === id)) fail('회원을 찾을 수 없습니다.');
    data.members = data.members.filter(member => member.id !== id);
    data.attendance = data.attendance.filter(row => row.memberId !== id);
    save(data); return { deleted: true };
  }
  fail('지원하지 않는 요청입니다.');
}
