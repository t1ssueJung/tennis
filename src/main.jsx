import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Check, CheckCircle2, ChevronDown, CircleHelp, Clock3, LockKeyhole, LogOut, Menu, Search, ShieldCheck, Trash2, Upload, Users, X } from 'lucide-react';
import * as XLSX from 'xlsx';
import { demoApi } from './demoApi';
import Weather from './Weather';
import './style.css';

async function api(url, options = {}) {
  if (window.COURT_PAGES_DEMO) return demoApi(url, options);
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json', ...options.headers }, credentials: 'same-origin', ...options });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '요청에 실패했습니다.');
  return result;
}
const formatDate = date => new Date(`${date}T12:00:00`).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' });
const formatTime = value => value ? new Date(`${value.replace(' ', 'T')}Z`).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' }) : '';

function App() {
  const [tab, setTab] = useState('checkin');
  const [overview, setOverview] = useState(null);
  const [date, setDate] = useState('');
  const [memberId, setMemberId] = useState(() => localStorage.getItem('court-member') || '');
  const [memberOpen, setMemberOpen] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [admin, setAdmin] = useState(false);
  const [password, setPassword] = useState('');
  const [newName, setNewName] = useState('');
  const [newGroup, setNewGroup] = useState('');
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [mobileMenu, setMobileMenu] = useState(false);

  const load = async (forDate = date) => {
    try { const data = await api(`/api/overview${forDate ? `?date=${encodeURIComponent(forDate)}` : ''}`); setOverview(data); setDate(data.date); }
    catch (error) { setNotice(error.message); }
  };
  useEffect(() => { load(''); api('/api/admin/session').then(data => setAdmin(data.authenticated)).catch(() => {}); }, []);
  useEffect(() => { if (memberId) localStorage.setItem('court-member', memberId); }, [memberId]);
  const members = overview?.members || [];
  const selected = members.find(member => String(member.id) === String(memberId));
  const attendingCount = members.filter(member => member.status === 'attending').length;
  const absentCount = members.filter(member => member.status === 'absent').length;
  const unconfirmedCount = members.length - attendingCount - absentCount;
  const filtered = useMemo(() => members.filter(member => {
    const matchSearch = `${member.name} ${member.groupName}`.toLowerCase().includes(search.toLowerCase());
    return matchSearch && (status === 'all' || (status === 'unconfirmed' ? !member.status : member.status === status));
  }), [members, search, status]);
  const matchingMembers = members.filter(member => `${member.name} ${member.groupName}`.toLowerCase().includes(memberSearch.toLowerCase()));

  async function action(fn, success) {
    setBusy(true); setNotice('');
    try { await fn(); if (success) setNotice(success); }
    catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  const changeTab = value => { setTab(value); setMobileMenu(false); setNotice(''); if (value === 'checkin' && overview?.date !== overview?.today) load(''); };
  async function respond(choice) {
    if (!selected) return setNotice('먼저 회원 이름을 선택해 주세요.');
    await action(async () => {
      await api('/api/attendance', { method: 'POST', body: JSON.stringify({ memberId: selected.id, status: choice }) });
      await load('');
      setNotice(choice === 'attending' ? '참석으로 저장했습니다. 코트에서 만나요!' : '불참으로 저장했습니다. 다음에 함께해요!');
    }, '');
  }
  async function login(event) { event.preventDefault(); await action(async () => { await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password }) }); setAdmin(true); setPassword(''); }, '관리자 화면에 로그인했습니다.'); }
  async function logout() { await action(async () => { await api('/api/admin/logout', { method: 'POST' }); setAdmin(false); }, '로그아웃했습니다.'); }
  async function addMember(event) { event.preventDefault(); await action(async () => { await api('/api/admin/members', { method: 'POST', body: JSON.stringify({ name: newName, groupName: newGroup }) }); setNewName(''); setNewGroup(''); await load(date); }, '회원을 추가했습니다.'); }
  async function removeMember(member) {
    if (!window.confirm(`${member.name} 회원을 삭제하시겠습니까? 참가 기록도 함께 삭제됩니다.`)) return;
    await action(async () => { await api(`/api/admin/members/${member.id}`, { method: 'DELETE' }); if (String(member.id) === String(memberId)) { setMemberId(''); localStorage.removeItem('court-member'); } await load(date); }, '회원을 삭제했습니다.');
  }
  async function importFile(event) {
    const file = event.target.files?.[0]; if (!file) return;
    await action(async () => {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      if (!rows.length) throw new Error('파일에 회원 정보가 없습니다.');
      const header = rows[0].map(value => String(value).trim().toLowerCase());
      const nameIndex = header.findIndex(value => ['이름', '성명', 'name', '회원명'].includes(value));
      const groupIndex = header.findIndex(value => ['그룹', '조', 'group', '반'].includes(value));
      const start = nameIndex >= 0 ? 1 : 0;
      const mapped = rows.slice(start).map(row => ({ name: String(row[nameIndex >= 0 ? nameIndex : 0] ?? '').trim(), groupName: String(row[groupIndex >= 0 ? groupIndex : 1] ?? '').trim() })).filter(row => row.name);
      if (!mapped.length) throw new Error('가져올 회원이 없습니다. 이름 열을 확인해 주세요.');
      const result = await api('/api/admin/members/import', { method: 'POST', body: JSON.stringify({ rows: mapped }) });
      await load(date); setNotice(`${result.added}명 추가, ${result.skipped}명 중복 또는 제외되었습니다.`);
    }, '');
    event.target.value = '';
  }
  async function changePassword(event) { event.preventDefault(); await action(async () => { await api('/api/admin/password', { method: 'POST', body: JSON.stringify({ currentPassword: pwCurrent, newPassword: pwNew }) }); setAdmin(false); setPwCurrent(''); setPwNew(''); }, '비밀번호가 변경되었습니다. 새 비밀번호로 다시 로그인해 주세요.'); }

  return <div className="site-shell">
    {window.COURT_PAGES_DEMO && <div className="demo-banner">GitHub Pages 체험판 · 기록은 이 브라우저에만 저장됩니다. 동아리 전체 공유에는 서버 연결이 필요합니다.</div>}
    <header className="site-header">
      <button className="brand" onClick={() => changeTab('checkin')} aria-label="COURT CLUB 홈"><span className="brand-symbol"><span /></span><span>COURT <strong>CLUB</strong><small>TENNIS PARTICIPATION</small></span></button>
      <nav className={mobileMenu ? 'nav open' : 'nav'} aria-label="주 메뉴">
        <button className={tab === 'checkin' ? 'active' : ''} onClick={() => changeTab('checkin')}>참가 확인</button>
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => changeTab('overview')}>참가 현황</button>
        <button className={tab === 'admin' ? 'active' : ''} onClick={() => changeTab('admin')}>관리자</button>
      </nav>
      <div className="header-right"><span className="header-today">{overview ? formatDate(overview.today) : 'COURT CLUB'}</span><button className="menu-button" onClick={() => setMobileMenu(!mobileMenu)} aria-label="메뉴 열기">{mobileMenu ? <X size={22}/> : <Menu size={22}/>}</button></div>
    </header>

    <main>
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-line"/> THE DAILY COURT ROUTINE</div><h1>좋은 하루는,<br/><em>코트에서</em> 시작됩니다.</h1><p>함께 치는 즐거움, 함께 남기는 기록.<br/>오늘의 참가 여부를 간편하게 확인하세요.</p><button className="hero-action" onClick={() => changeTab('checkin')}>오늘 참가하기 <ArrowRight size={18}/></button></div>
          <div className="hero-art" aria-hidden="true"><div className="court-outline"><div className="court-mid"/><div className="court-inner"/><div className="court-inner-line"/></div><div className="tennis-ball"><div className="ball-curve one"/><div className="ball-curve two"/></div><span className="art-caption">SERVE · PLAY · REPEAT</span></div>
        </div>
        <div className="hero-footer"><span>EST. 2026 &nbsp; / &nbsp; TENNIS COMMUNITY</span><span>SCROLL TO EXPLORE &nbsp; ↓</span></div>
      </section>

      <section className="content-wrap">
        <div className="section-heading"><div><span className="kicker">OUR COURT, OUR ROUTINE</span><h2>{tab === 'checkin' ? '오늘의 참가' : tab === 'overview' ? '참가 현황' : '클럽 관리'}</h2><p>{tab === 'checkin' ? '이름을 선택하고 오늘의 플레이를 기록하세요.' : tab === 'overview' ? '나와 동료들의 참가을 한눈에 확인하세요.' : '회원 명단과 관리자 정보를 관리하세요.'}</p></div><div className="heading-index">0{tab === 'checkin' ? '1' : tab === 'overview' ? '2' : '3'} / 03</div></div>
        {notice && <div className="notice" role="status"><CircleHelp size={18}/><span>{notice}</span><button onClick={() => setNotice('')} aria-label="알림 닫기"><X size={16}/></button></div>}

        {tab === 'checkin' && <>
          <div className="checkin-grid">
            <div className="checkin-panel">
              <div className="panel-top"><span className="panel-label">TODAY'S PLAN</span><span className="today-pill"><span/> TODAY</span></div>
              <h3>오늘, 코트에서 만날까요?</h3>
              <p className="panel-description">이름을 고르고 참가 여부를 알려주세요. 선택은 다시 바꿀 수 있습니다.</p>
              <div className="select-wrap">
                <label>회원 선택</label>
                <button className="member-select" onClick={() => setMemberOpen(!memberOpen)} aria-expanded={memberOpen}><span>{selected ? <><strong>{selected.name}</strong>{selected.groupName && <small>{selected.groupName}</small>}</> : '이름을 선택해 주세요'}</span><ChevronDown size={18}/></button>
                {memberOpen && <div className="member-dropdown"><div className="dropdown-search"><Search size={16}/><input autoFocus value={memberSearch} onChange={e => setMemberSearch(e.target.value)} placeholder="이름 검색"/></div><div className="dropdown-list">{matchingMembers.length ? matchingMembers.map(member => <button key={member.id} onClick={() => { setMemberId(String(member.id)); setMemberOpen(false); setMemberSearch(''); }}><span>{member.name}<small>{member.groupName}</small></span>{String(memberId) === String(member.id) && <Check size={16}/>}</button>) : <p>회원이 없습니다. 관리자에게 문의해 주세요.</p>}</div></div>}
              </div>
              <div className="response-buttons"><button className={selected?.status === 'attending' ? 'response-button attending selected' : 'response-button attending'} onClick={() => respond('attending')} disabled={busy || !selected || overview?.date !== overview?.today}><Check size={19}/> 참석</button><button className={selected?.status === 'absent' ? 'response-button absent selected' : 'response-button absent'} onClick={() => respond('absent')} disabled={busy || !selected || overview?.date !== overview?.today}><X size={19}/> 불참</button></div>
              <div className="response-foot">{selected?.status ? `${selected.name}님 · ${selected.status === 'attending' ? '참석' : '불참'}으로 응답했습니다.` : '선택하면 아래 전체 현황에 바로 반영됩니다.'}</div>
            </div>
            <Weather date={date} today={overview?.today}/>
          </div>
        </>}

        {(tab === 'checkin' || tab === 'overview') && <section className="overview-layout" id="attendance-overview">
          <div className="overview-tools"><div className="overview-date"><span>전체 참가 현황</span><input type="date" value={date} max={overview?.today || undefined} onChange={e => load(e.target.value)} aria-label="조회 날짜"/>{date !== overview?.today && <button className="today-reset" onClick={() => load('')}>오늘</button>}</div><div className="overview-stats"><div><strong>{attendingCount}</strong><span>참석</span></div><div><strong>{absentCount}</strong><span>불참</span></div><div><strong>{unconfirmedCount}</strong><span>미확인</span></div></div></div>
          {selected && <div className="my-status"><div className="my-status-icon"><Users size={22}/></div><div><span>나의 참가 · {selected.name}</span><strong>{selected.status ? `${selected.status === 'attending' ? '참석' : '불참'} · ${formatTime(selected.checkedAt)}` : '아직 응답하지 않았습니다.'}</strong></div><span className={`badge ${selected.status || 'unconfirmed'}`}>{selected.status === 'attending' ? '참석' : selected.status === 'absent' ? '불참' : '미확인'}</span></div>}
          <div className="list-card"><div className="list-head"><div><span className="panel-label">MEMBER RESPONSES</span><h3>회원 참가 현황 <em>{filtered.length}</em></h3></div><div className="list-controls"><div className="search-box"><Search size={17}/><input placeholder="회원 이름 검색" value={search} onChange={e => setSearch(e.target.value)}/></div><select value={status} onChange={e => setStatus(e.target.value)} aria-label="참가 상태 필터"><option value="all">전체</option><option value="attending">참석</option><option value="absent">불참</option><option value="unconfirmed">미확인</option></select></div></div><div className="member-list">{filtered.length ? filtered.map((member, index) => <div className="member-row" key={member.id}><span className="row-index">{String(index + 1).padStart(2, '0')}</span><span className="member-avatar">{member.name.slice(0, 1)}</span><span className="member-info"><strong>{member.name}</strong><small>{member.groupName || 'COURT CLUB MEMBER'}</small></span><span className="member-time">{member.checkedAt ? formatTime(member.checkedAt) : '—'}</span><span className={`badge ${member.status || 'unconfirmed'}`}>{member.status === 'attending' ? '참석' : member.status === 'absent' ? '불참' : '미확인'}</span></div>) : <div className="empty-state">표시할 회원이 없습니다.</div>}</div></div>
        </section>}

        {tab === 'admin' && (!admin ? <div className="login-card"><div className="login-icon"><LockKeyhole size={28}/></div><span className="panel-label">ADMIN ACCESS</span><h3>관리자 로그인</h3><p>클럽 운영을 위한 공간입니다.<br/>관리자 비밀번호를 입력해 주세요.</p><form onSubmit={login}><label>비밀번호<input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="관리자 비밀번호" required/></label><button className="primary-button" disabled={busy}>로그인 <ArrowRight size={18}/></button></form><span className="login-footnote">처음 로그인한 뒤 비밀번호를 변경해 주세요.</span></div> : <div className="admin-layout"><div className="admin-bar"><div><span className="panel-label">ADMIN DASHBOARD</span><h3>회원 관리</h3></div><button className="outline-button" onClick={logout}><LogOut size={16}/> 로그아웃</button></div><div className="admin-grid"><div className="admin-main"><div className="admin-card"><div className="card-heading"><span className="number-icon">01</span><div><h4>회원 직접 추가</h4><p>회원의 이름과 그룹을 입력하세요.</p></div></div><form className="add-form" onSubmit={addMember}><label>이름 <em>*</em><input value={newName} onChange={e => setNewName(e.target.value)} placeholder="예: 김민준" required maxLength={60}/></label><label>그룹 <small>선택</small><input value={newGroup} onChange={e => setNewGroup(e.target.value)} placeholder="예: A조" maxLength={60}/></label><button className="dark-button" disabled={busy}>회원 추가 <ArrowRight size={17}/></button></form></div><div className="admin-card"><div className="card-heading"><span className="number-icon">02</span><div><h4>명단 파일 가져오기</h4><p>엑셀 또는 CSV 파일의 첫 번째 시트를 읽습니다.</p></div></div><label className="upload-zone"><Upload size={26}/><strong>엑셀 또는 CSV 파일 선택</strong><span>.xlsx, .xls, .csv · 최대 2,000명</span><input type="file" accept=".xlsx,.xls,.csv" onChange={importFile} disabled={busy}/></label><p className="upload-help">첫 열에 이름, 둘째 열에 그룹을 넣으세요. 제목 행의 “이름 / 그룹”도 인식합니다. 같은 이름과 그룹은 중복 등록되지 않습니다.</p></div><div className="admin-card members-admin"><div className="card-heading"><span className="number-icon">03</span><div><h4>등록된 회원 <em>{members.length}</em></h4><p>회원을 삭제하면 해당 회원의 참가 기록도 삭제됩니다.</p></div></div><div className="admin-members">{members.length ? members.map(member => <div key={member.id}><span className="member-avatar">{member.name.slice(0,1)}</span><strong>{member.name}</strong><small>{member.groupName || '그룹 없음'}</small><button onClick={() => removeMember(member)} aria-label={`${member.name} 삭제`}><Trash2 size={17}/></button></div>) : <p className="empty-state">등록된 회원이 없습니다.</p>}</div></div></div><div className="admin-side"><div className="admin-card password-card"><div className="card-heading"><span className="number-icon">04</span><div><h4>비밀번호 변경</h4><p>관리자 계정을 안전하게 관리하세요.</p></div></div><form onSubmit={changePassword}><label>현재 비밀번호<input type="password" value={pwCurrent} onChange={e => setPwCurrent(e.target.value)} required/></label><label>새 비밀번호<input type="password" value={pwNew} onChange={e => setPwNew(e.target.value)} minLength={8} maxLength={128} placeholder="8자 이상" required/></label><button className="dark-button" disabled={busy}>비밀번호 변경 <ArrowRight size={17}/></button></form></div><div className="side-note"><ShieldCheck size={25}/><strong>{window.COURT_PAGES_DEMO ? '이 브라우저에서만 사용하는 체험판입니다.' : '클럽 데이터는 이 서버에 저장됩니다.'}</strong><p>{window.COURT_PAGES_DEMO ? '회원과 참가 기록, 관리자 비밀번호가 현재 브라우저에만 저장됩니다. 다른 기기와 공유되지 않으며 브라우저 데이터를 지우면 사라집니다.' : '회원 명단과 참가 기록은 서버의 데이터 파일에 보관됩니다. 배포할 때 데이터 폴더를 영구 저장소에 연결해 주세요.'}</p></div></div></div></div>)}
      </section>
    </main>
    <footer><div className="footer-inner"><div className="footer-brand"><span className="brand-symbol"><span/></span><span>COURT <strong>CLUB</strong></span></div><p>좋은 사람들과, 더 좋은 테니스.</p><span>© 2026 COURT CLUB. ALL RIGHTS RESERVED.</span></div></footer>
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);
