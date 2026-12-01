/* =========================================================
 * 작업 스케줄표 (1차 프로토타입)
 * - 데이터는 localStorage 에 저장, JSON 내보내기/불러오기 지원
 * - 추후 프로그램화 시 data 구조(아래 "데이터 구조")를 그대로 API/DB 스키마로 사용 가능
 *
 * 데이터 구조
 * {
 *   members:  [{ id, name, team }]                       // team: plan|design|pub|dev
 *   projects: [{
 *     id, name, client, memo, color,
 *     doneDate,                                          // 완료(오픈) 마일스톤
 *     phases: { plan:[Item], design:[Item], pub:[Item], dev:[Item], lang:[Item] }
 *   }]
 * }
 * Item = { id, memberId, role, start:'YYYY-MM-DD', end:'YYYY-MM-DD', note }
 * ======================================================= */
(function () {
  'use strict';

  /* ---------- 상수 ---------- */
  const STORAGE_KEY = 'work-schedule-v1';
  const UI_KEY = 'work-schedule-ui-v1';

  const PHASES = [
    { key: 'plan',   name: '기획',          team: 'plan',   color: '#7c6cf2' },
    { key: 'design', name: '디자인',        team: 'design', color: '#12b886' },
    { key: 'pub',    name: '퍼블',          team: 'pub',    color: '#f2b705', light: true },
    { key: 'dev',    name: '개발',          team: 'dev',    color: '#e64980' },
    { key: 'lang',   name: '퍼블 언어추가', team: 'pub',    color: '#f76707' }
  ];
  const PHASE_MAP = Object.fromEntries(PHASES.map(p => [p.key, p]));
  const TEAMS = [
    { key: 'plan',   name: '기획팀' },
    { key: 'design', name: '디자인팀' },
    { key: 'pub',    name: '퍼블팀' },
    { key: 'dev',    name: '개발팀' }
  ];
  const TEAM_MAP = Object.fromEntries(TEAMS.map(t => [t.key, t.name]));

  /* ---------- 설정 (단계 색상/명칭, 팀 명칭) ----------
   * data.settings = { phases: { plan: {name, color}, ..., qa: {...}, done: {...} }, teams: { plan: '기획팀', ... } }
   * 비어 있는 값은 기본값 사용 */
  const EXTRA = { qa: { key: 'qa', name: '검수', color: '#495057' }, done: { key: 'done', name: '완료', color: '#111827' } };
  const STYLE_KEYS = [...PHASES.map(p => p.key), 'qa', 'done'];
  const DEFAULTS = {
    phases: Object.fromEntries([...PHASES, EXTRA.qa, EXTRA.done].map(p => [p.key, { name: p.name, color: p.color }])),
    teams: Object.fromEntries(TEAMS.map(t => [t.key, t.name]))
  };
  const styleOf = k => PHASE_MAP[k] || EXTRA[k];
  // 단계(팀) 표시 순서: 설정의 phaseOrder (드래그로 변경), 없으면 기본 순서
  function orderedPhases() {
    const ord = Array.isArray(data.settings?.phaseOrder) ? data.settings.phaseOrder : [];
    const list = ord.map(k => PHASE_MAP[k]).filter(Boolean);
    PHASES.forEach(ph => { if (!list.includes(ph)) list.push(ph); });
    return list;
  }
  // 프로젝트 표시 순서: order(드래그로 변경) → 없으면 생성 순서
  const sortKey = p => (typeof p.order === 'number' ? p.order : (p.createdAt || 0));
  const sortProjects = () => data.projects.sort((a, b) => sortKey(a) - sortKey(b));
  // 밝은 색이면 글자를 어둡게
  function isLight(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return false;
    const n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.66;
  }
  function applySettings() {
    const st = data.settings || {};
    STYLE_KEYS.forEach(k => {
      const o = styleOf(k), d = DEFAULTS.phases[k], v = st.phases?.[k] || {};
      o.name = (v.name || '').trim() || d.name;
      o.color = /^#[0-9a-f]{6}$/i.test(v.color || '') ? v.color : d.color;
      o.light = isLight(o.color);
    });
    TEAMS.forEach(t => {
      t.name = (st.teams?.[t.key] || '').trim() || DEFAULTS.teams[t.key];
      TEAM_MAP[t.key] = t.name;
    });
    const root = document.documentElement.style;
    root.setProperty('--done-color', EXTRA.done.color);
    root.setProperty('--done-text', EXTRA.done.light ? '#1f2430' : '#fff');
  }
  const ROLE_PRESETS = ['메인', '서브', '상세페이지', '검수'];
  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  const DAY_MS = 86400000;

  /* ---------- 날짜 유틸 (UTC 기준으로 계산해 시차 문제 방지) ---------- */
  const parse = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const fmt = t => new Date(t).toISOString().slice(0, 10);
  const addDays = (s, n) => fmt(parse(s) + n * DAY_MS);
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / DAY_MS);
  const todayStr = () => { const d = new Date(); return fmt(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); };
  const short = s => { const [, m, d] = s.split('-'); return `${+m}/${+d}`; };
  const weekday = s => new Date(parse(s)).getUTCDay();
  const workDays = (a, b) => { let n = 0; for (let t = parse(a); t <= parse(b); t += DAY_MS) { const w = new Date(t).getUTCDay(); if (w && w !== 6) n++; } return n; };

  const uid = p => p + Math.random().toString(36).slice(2, 9);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- 샘플 데이터 ---------- */
  function sampleData() {
    const T = todayStr();
    const d = n => addDays(T, n);
    const members = [
      { id: 'm1', name: '김기획', team: 'plan' },
      { id: 'm2', name: '이디자', team: 'design' },
      { id: 'm3', name: '박디자', team: 'design' },
      { id: 'm4', name: '최디자', team: 'design' },
      { id: 'm5', name: '정퍼블', team: 'pub' },
      { id: 'm6', name: '한퍼블', team: 'pub' },
      { id: 'm7', name: '오개발', team: 'dev' },
      { id: 'm8', name: '윤개발', team: 'dev' }
    ];
    const it = (memberId, role, s, e, note = '') => ({ id: uid('i'), memberId, role, start: d(s), end: d(e), note });
    const projects = [
      {
        id: uid('p'), name: 'A사 기업 홈페이지 리뉴얼', client: 'A사', memo: '국/영문', color: '',
        doneDate: d(38),
        phases: {
          plan:   [it('m1', '메인', -20, -10)],
          design: [it('m2', '메인', -12, -2), it('m3', '서브', -6, 4), it('m4', '상세페이지', 0, 8)],
          pub:    [it('m5', '메인', -1, 14), it('m6', '서브', 5, 16)],
          dev:    [it('m7', '메인', 6, 24)],
          lang:   [it('m6', '영문', 22, 32)]
        }
      },
      {
        id: uid('p'), name: 'B브랜드 쇼핑몰 (Cafe24)', client: 'B브랜드', memo: '', color: '',
        doneDate: d(30),
        phases: {
          plan:   [it('m1', '메인', -4, 3)],
          design: [it('m3', '메인', 2, 13), it('m2', '상세페이지', 8, 16)],
          pub:    [it('m5', '메인', 12, 24)],
          dev:    [it('m8', '메인', 18, 27)],
          lang:   []
        }
      },
      {
        id: uid('p'), name: 'C재단 캠페인 랜딩', client: 'C재단', memo: '단일 페이지', color: '',
        doneDate: d(-3),
        phases: {
          plan:   [it('m1', '메인', -30, -26)],
          design: [it('m4', '메인', -25, -17)],
          pub:    [it('m6', '메인', -16, -8)],
          dev:    [it('m7', '메인', -10, -5)],
          lang:   []
        }
      }
    ];
    return { members, projects };
  }

  /* ---------- 상태 ---------- */
  // 아티팩트(claude.ai) 안에서는 팀 공유 DB 를 쓰고, 그 외(로컬 파일)에서는 localStorage 를 씀
  const inArtifact = typeof window.claude?.use === 'function';
  let data = inArtifact ? { members: [], projects: [] } : load();
  let ui = loadUi(); // { open: { [projectId]: true, [projectId:phase]: true }, zoom }
  const filter = { q: '', member: '' };
  let loading = inArtifact;

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (e) { /* ignore */ }
    return normalize(sampleData());
  }
  function loadUi() {
    try { return JSON.parse(localStorage.getItem(UI_KEY)) || { open: {}, zoom: 26 }; }
    catch (e) { return { open: {}, zoom: 26 }; }
  }
  function saveUi() {
    try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch (e) { /* ignore */ }
  }
  function saveLocal() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); } catch (e) { /* ignore */ }
  }
  function normalize(d) {
    d.members = Array.isArray(d.members) ? d.members : [];
    d.projects = Array.isArray(d.projects) ? d.projects : [];
    d.settings = d.settings && typeof d.settings === 'object' ? d.settings : {};
    d.projects.forEach((p, i) => { if (typeof p.order !== 'number' && !p.createdAt) p.createdAt = (i + 1) * 1000; });
    d.projects.forEach(p => {
      p.phases = p.phases || {};
      PHASES.forEach(ph => { p.phases[ph.key] = Array.isArray(p.phases[ph.key]) ? p.phases[ph.key] : []; });
    });
    return d;
  }

  const memberById = id => data.members.find(m => m.id === id);
  const memberName = id => memberById(id)?.name || '(미지정)';
  const projectById = id => data.projects.find(p => p.id === id);

  /* ---------- 계산 ---------- */
  function phaseRange(items) {
    const valid = items.filter(i => i.start && i.end);
    if (!valid.length) return null;
    let s = valid[0].start, e = valid[0].end;
    valid.forEach(i => { if (i.start < s) s = i.start; if (i.end > e) e = i.end; });
    return { start: s, end: e };
  }
  function projectSummary(p) {
    return orderedPhases().map(ph => ({ phase: ph, items: p.phases[ph.key], range: phaseRange(p.phases[ph.key]) }))
      .filter(x => x.range);
  }
  // 단계 간 겹치는 구간
  function overlaps(summary) {
    const out = [];
    for (let i = 0; i < summary.length; i++) {
      for (let j = i + 1; j < summary.length; j++) {
        const a = summary[i].range, b = summary[j].range;
        const s = a.start > b.start ? a.start : b.start;
        const e = a.end < b.end ? a.end : b.end;
        if (s <= e) out.push({ start: s, end: e, names: [summary[i].phase.name, summary[j].phase.name] });
      }
    }
    return out;
  }
  // 접힘 상태에서 한 줄에 표시하기 위한 레인 배치 (겹치면 레인을 나눔)
  function packLanes(summary) {
    const lanesEnd = [];
    return summary.map(x => {
      let lane = lanesEnd.findIndex(end => end < x.range.start);
      if (lane === -1) { lane = lanesEnd.length; lanesEnd.push(x.range.end); } else lanesEnd[lane] = x.range.end;
      return { ...x, lane };
    }).map((x, _, arr) => ({ ...x, laneCount: Math.max(...arr.map(a => a.lane)) + 1 }));
  }
  function projectStatus(p, summary) {
    const T = todayStr();
    // 완료: 검정 / 진행중: 담당 부서(단계) 색 / 대기: 회색
    if (p.doneDate && p.doneDate < T) return [{ label: EXTRA.done.name, cls: 'badge--done' }];
    const cur = summary.filter(x => x.range.start <= T && T <= x.range.end).map(x => x.phase);
    if (cur.length) return cur.map(ph => ({ label: ph.name, cls: 'badge--phase' + (ph.light ? ' badge--light' : ''), color: ph.color }));
    if (summary.length && summary[0].range.start > T) return [{ label: '대기', cls: '' }];
    return [{ label: '-', cls: '' }];
  }

  /* 담당팀 (구글시트 E열): 사람이 직접 정하는 현재 담당 부서. 예) 검수, 기획, 디자인+퍼, 기+디+퍼 */
  const DEPT_PRESETS = ['기획', '디자인', '퍼블', '개발', '퍼블언어', '검수', '완료', '디자인+퍼블', '기획+디자인+퍼블'];
  const DEPT_TOKENS = [
    [/^(퍼블언어|언어)$/, 'lang'],
    [/^(기|기획)$/, 'plan'],
    [/^(디|디자인)$/, 'design'],
    [/^(퍼|퍼블)$/, 'pub'],
    [/^(개|개발)$/, 'dev'],
    [/^검수$/, 'qa'],
    [/^완료$/, 'done']
  ];
  function deptParts(v) {
    return String(v || '').split(/[+/,·\s]+/).filter(Boolean).map(t => {
      const hit = DEPT_TOKENS.find(([re]) => re.test(t));
      if (!hit) return { name: t, color: '#868e96' };
      // 이름은 입력한 그대로(짧게), 색은 설정값
      const o = styleOf(hit[1]);
      const full = { 기: '기획', 디: '디자인', 퍼: '퍼블', 개: '개발' }[t] || t;
      return { name: full, color: o.color };
    });
  }
  function deptHtml(v) {
    const parts = deptParts(v);
    if (!parts.length) return '';
    return `<span class="dept" title="담당팀: ${esc(v)}">${parts.map(d =>
      `<span class="dept__item" style="--c:${d.color}">${esc(d.name)}</span>`).join('')}</span>`;
  }

  // 완료 프로젝트: 완료일이 지났거나 담당팀이 "완료"
  const isDone = p => (p.doneDate && p.doneDate < todayStr()) || String(p.dept || '').trim() === '완료';

  function visibleProjects() {
    const q = filter.q.trim().toLowerCase();
    return data.projects.filter(p => {
      const allItems = PHASES.flatMap(ph => p.phases[ph.key]);
      if (filter.member && !allItems.some(i => i.memberId === filter.member)) return false;
      if (ui.hideDone && isDone(p)) return false;
      // 보기 기간이 정해져 있으면 그 기간에 일정(또는 완료일)이 걸친 프로젝트만
      const rg = userRange();
      if (rg) {
        const hit = allItems.some(i => i.start <= rg.end && i.end >= rg.start) || (p.doneDate && p.doneDate >= rg.start && p.doneDate <= rg.end);
        if (!hit) return false;
      }
      if (!q) return true;
      if ((p.name + ' ' + (p.client || '')).toLowerCase().includes(q)) return true;
      if ((p.dept || '').toLowerCase().includes(q)) return true;
      return allItems.some(i => memberName(i.memberId).toLowerCase().includes(q));
    });
  }

  // 사용자가 지정한 보기 기간 (둘 다 있어야 적용)
  function userRange() {
    const a = ui.rangeStart, b = ui.rangeEnd;
    if (!a || !b) return null;
    return a <= b ? { start: a, end: b } : { start: b, end: a };
  }

  function viewRange(projects) {
    const rg = userRange();
    if (rg) return rg;
    const T = todayStr();
    let s = addDays(T, -14), e = addDays(T, 45);
    projects.forEach(p => {
      projectSummary(p).forEach(x => { if (x.range.start < s) s = x.range.start; if (x.range.end > e) e = x.range.end; });
      if (p.doneDate && p.doneDate > e) e = p.doneDate;
    });
    // 월 단위로 맞춤
    s = s.slice(0, 8) + '01';
    const ed = new Date(parse(e));
    e = fmt(Date.UTC(ed.getUTCFullYear(), ed.getUTCMonth() + 1, 0));
    return { start: addDays(s, 0), end: addDays(e, 7) };
  }

  /* ---------- 렌더 ---------- */
  const $gantt = document.getElementById('gantt');
  const $tooltip = document.getElementById('tooltip');
  let view = null; // { start, end, days, dayW, width }

  function syncHideDone() {
    const cb = document.getElementById('hideDone');
    const lb = document.getElementById('hideDoneCount');
    if (!cb) return;
    cb.checked = !!ui.hideDone;
    const n = data.projects.filter(isDone).length;
    lb.textContent = n ? `(${n})` : '';
  }

  // 펼쳐진 프로젝트가 하나라도 있으면 토글 버튼은 "전체 접기"
  const anyOpen = () => data.projects.some(p => ui.open[p.id]);
  function syncToggleAll() {
    const b = document.getElementById('toggleAll');
    if (!b) return;
    const open = anyOpen();
    b.textContent = open ? '전체 접기' : '전체 펼치기';
    b.setAttribute('aria-pressed', String(open));
  }

  function render() {
    if (drag) { needRender = true; return; }   // 막대를 끄는 중에는 다시 그리지 않음
    sortProjects();
    syncToggleAll();
    syncHideDone();
    const dayW = +ui.zoom || 26;
    document.documentElement.style.setProperty('--day-w', dayW + 'px');
    const projects = visibleProjects();
    const r = viewRange(data.projects);
    const days = diffDays(r.start, r.end) + 1;
    view = { start: r.start, end: r.end, days, dayW, width: days * dayW };

    renderLegend();
    renderMemberFilter();

    // 보기 기간 밖으로 나가는 막대는 기간 안쪽만 그림
    const clampS = s => (s < view.start ? view.start : s);
    const clampE = e => (e > view.end ? view.end : e);
    const x = s => diffDays(view.start, clampS(s)) * dayW;
    const w = (s, e) => Math.max(0, diffDays(clampS(s), clampE(e)) + 1) * dayW;

    let html = `<div class="gantt__inner" style="width:calc(var(--left-w) + ${view.width}px)">`;
    html += renderHead();
    html += renderBg();

    if (loading) {
      html += `<div class="empty">스케줄을 불러오는 중…</div>`;
    } else if (!projects.length) {
      html += data.projects.length
        ? `<div class="empty">${ui.hideDone && data.projects.every(isDone) ? '모든 프로젝트가 완료되어 숨겨져 있습니다.' : '검색 결과가 없습니다.'}</div>`
        : `<div class="empty">프로젝트가 없습니다. “+ 프로젝트 추가”로 시작하거나
            <button type="button" class="btn btn--sm" data-action="reset">샘플 데이터 넣기</button></div>`;
    }

    projects.forEach(p => {
      const summary = projectSummary(p);
      const open = !!ui.open[p.id];
      const ov = overlaps(summary);
      const st = projectStatus(p, summary);
      const people = new Set(PHASES.flatMap(ph => p.phases[ph.key].map(i => i.memberId))).size;

      /* 프로젝트 행 (접힘: 한 줄 요약) */
      html += `<div class="row row--project" data-project="${p.id}">
        <div class="row__left">
          <span class="row__grip" draggable="true" data-row-drag="project" data-id="${p.id}" title="끌어서 프로젝트 순서 이동" aria-hidden="true">⠿</span>
          <button type="button" class="row__toggle" data-action="toggle-project" data-id="${p.id}" aria-expanded="${open}" aria-label="펼치기/접기">▶</button>
          <button type="button" class="row__name row__name--btn" data-action="memo" data-id="${p.id}"
            data-tip="${esc(`<strong>${esc(p.name)}</strong>${p.memo ? esc(p.memo).replace(/\n/g, '<br>') : '메모 없음 · 클릭해서 메모 작성'}`)}">${esc(p.name)}${p.client ? `<small>${esc(p.client)}</small>` : ''}</button>
          <button type="button" class="memo-btn${p.memo ? ' is-on' : ''}" data-action="memo" data-id="${p.id}" aria-label="메모${p.memo ? ' 있음' : ' 쓰기'}" title="메모">✎</button>
          ${ov.length ? `<span class="badge badge--overlap" title="${esc(ov.map(o => o.names.join('↔')).join(', '))}">겹침 ${ov.length}</span>` : ''}
          <span class="status" title="담당팀 / 일정 기준 상태">
            ${deptHtml(p.dept)}${p.dept ? '<span class="status__sep" aria-hidden="true">/</span>' : ''}
            ${st.map(b => `<span class="badge ${b.cls}"${b.color ? ` style="background:${b.color}"` : ''}>${esc(b.label)}</span>`).join('')}
          </span>
          <button type="button" class="row__edit" data-action="project-edit" data-id="${p.id}">수정</button>
        </div>
        <div class="row__track" style="width:${view.width}px">`;

      if (!open) {
        const packed = packLanes(summary);
        // 한 줄 안에서 겹치는 단계는 레인을 나눠 위아래로 쌓음
        const H = 26, top0 = 5;
        packed.forEach(x2 => {
          const h = (H - (x2.laneCount - 1) * 2) / x2.laneCount;
          const top = top0 + x2.lane * (h + 2);
          html += barHtml({
            cls: 'bar--summary', phase: x2.phase, left: x(x2.range.start), width: w(x2.range.start, x2.range.end),
            top, height: h, label: h < 12 ? '' : `${x2.phase.name}${x2.items.length > 1 ? ` ${x2.items.length}명` : ''}`,
            tip: tipPhase(p, x2.phase, x2.items, x2.range), action: 'toggle-project', id: p.id,
            drag: { kind: 'project', pid: p.id }
          });
        });
        // 겹치는 구간은 하단에 얇은 빗금 띠로 표시
        ov.forEach(o => {
          html += `<div class="overlap overlap--strip" style="left:${x(o.start)}px;width:${w(o.start, o.end)}px"></div>`;
        });
      } else if (summary.length) {
        // 펼침 상태: 프로젝트 전체 기간
        const s = summary.reduce((a, b) => (b.range.start < a ? b.range.start : a), summary[0].range.start);
        const e = summary.reduce((a, b) => (b.range.end > a ? b.range.end : a), summary[0].range.end);
        html += `<div class="span-line" style="left:${x(s)}px;width:${w(s, e)}px" data-drag="project" data-pid="${p.id}"
          data-tip="${esc(`<strong>${esc(p.name)}</strong>전체 ${s} ~ ${e}<br>끌어서 프로젝트 전체 이동`)}"></div>`;
      }
      html += milestoneHtml(p, x, open ? 10 : 13);
      html += `</div></div>`;

      if (!open) return;

      /* 펼침: 단계별 행 */
      orderedPhases().forEach(ph => {
        const items = p.phases[ph.key];
        const range = phaseRange(items);
        const key = p.id + ':' + ph.key;
        const pOpen = !!ui.open[key];
        const hasDetail = items.length > 0;
        const names = [...new Set(items.map(i => memberName(i.memberId)))];

        html += `<div class="row row--phase" data-phase-row="${ph.key}" data-project="${p.id}">
          <div class="row__left">
            <span class="row__grip" draggable="true" data-row-drag="phase" data-id="${p.id}" data-phase="${ph.key}" title="끌어서 팀(단계) 순서 이동 · 모든 프로젝트에 적용" aria-hidden="true">⠿</span>
            <button type="button" class="row__toggle ${hasDetail ? '' : 'row__toggle--empty'}" data-action="toggle-phase" data-id="${key}" aria-expanded="${pOpen}" aria-label="작업자별 상세보기">▶</button>
            <span class="row__dot" style="background:${ph.color}"></span>
            <span class="row__name">${ph.name}${names.length ? `<small>${esc(names.join(', '))}</small>` : '<small>미배정</small>'}</span>
            ${range ? `<span class="row__meta">${short(range.start)}~${short(range.end)}</span>` : ''}
            <button type="button" class="row__edit" data-action="phase-edit" data-id="${p.id}" data-phase="${ph.key}">담당자</button>
          </div>
          <div class="row__track" style="width:${view.width}px">`;
        if (range) {
          html += barHtml({
            cls: 'bar--summary', phase: ph, left: x(range.start), width: w(range.start, range.end), top: 7, height: 20,
            label: `${ph.name} · ${items.length}명 · ${workDays(range.start, range.end)}일`,
            tip: tipPhase(p, ph, items, range), action: 'toggle-phase', id: key,
            drag: items.length === 1
              ? { kind: 'item', pid: p.id, phase: ph.key, item: items[0].id, resize: true }
              : { kind: 'phase', pid: p.id, phase: ph.key }
          });
          // 같은 단계 내 작업자 겹침 표시
          if (!pOpen && items.length > 1) {
            const ivs = items.map(i => ({ phase: { name: memberName(i.memberId) }, range: i }));
            overlaps(ivs).forEach(o => {
              html += `<div class="overlap" style="left:${x(o.start)}px;width:${w(o.start, o.end)}px;top:7px;height:20px"></div>`;
            });
          }
        } else {
          html += `<button type="button" class="btn btn--sm btn--ghost" style="position:sticky;left:calc(var(--left-w) + 8px);margin-top:4px" data-action="phase-edit" data-id="${p.id}" data-phase="${ph.key}">+ 일정 등록</button>`;
        }
        html += `</div></div>`;

        /* 상세: 작업자별 행 */
        if (pOpen) {
          [...items].sort((a, b) => a.start.localeCompare(b.start)).forEach(i => {
            const m = memberById(i.memberId);
            html += `<div class="row row--item">
              <div class="row__left">
                <span class="row__name">${esc(memberName(i.memberId))}<small>${esc(i.role || '')}${m ? ' · ' + TEAM_MAP[m.team] : ''}</small></span>
                <span class="row__meta">${short(i.start)}~${short(i.end)}</span>
                <button type="button" class="row__edit" data-action="phase-edit" data-id="${p.id}" data-phase="${ph.key}">수정</button>
              </div>
              <div class="row__track" style="width:${view.width}px">
                ${barHtml({
                  cls: 'bar--item', phase: ph, left: x(i.start), width: w(i.start, i.end), top: 5, height: 18,
                  label: `${memberName(i.memberId)}${i.role ? ' (' + i.role + ')' : ''}`,
                  tip: tipItem(p, ph, i), action: 'phase-edit', id: p.id, extra: `data-phase="${ph.key}"`,
                  drag: { kind: 'item', pid: p.id, phase: ph.key, item: i.id, resize: true }
                })}
              </div>
            </div>`;
          });
        }
      });
    });

    html += `</div>`;
    $gantt.innerHTML = html;
  }

  function renderHead() {
    const { start, days, dayW, width } = view;
    const T = todayStr();
    let months = '', ds = '';
    for (let i = 0; i < days; i++) {
      const s = addDays(start, i);
      const wd = weekday(s);
      const day = +s.slice(8);
      if (i === 0 || day === 1) {
        const ym = s.slice(0, 7);
        const ed = new Date(parse(s));
        const last = fmt(Date.UTC(ed.getUTCFullYear(), ed.getUTCMonth() + 1, 0));
        const span = Math.min(diffDays(s, last) + 1, days - i);
        months += `<div class="gantt__month" style="left:${i * dayW}px;width:${span * dayW}px">${ym.replace('-', '.')}</div>`;
      }
      const cls = s === T ? ' gantt__day--today' : (wd === 0 || wd === 6 ? ' gantt__day--weekend' : '');
      const label = dayW >= 14 ? day : '';
      ds += `<div class="gantt__day${cls}" style="left:${i * dayW}px;width:${dayW}px" title="${s} (${WEEK[wd]})">${label}</div>`;
    }
    return `<div class="gantt__head">
      <div class="gantt__corner">프로젝트 / 단계 / 담당자</div>
      <div class="gantt__scale" style="width:${width}px">
        <div class="gantt__months">${months}</div>
        <div class="gantt__days">${ds}</div>
      </div>
    </div>`;
  }

  function renderBg() {
    const { start, days, dayW, width } = view;
    let h = `<div class="gantt__bg" style="width:${width}px">`;
    for (let i = 0; i < days; i++) {
      const wd = weekday(addDays(start, i));
      if (wd === 0 || wd === 6) h += `<div class="gantt__bg-weekend" style="left:${i * dayW}px;width:${dayW}px"></div>`;
    }
    const ti = diffDays(start, todayStr());
    if (ti >= 0 && ti < days) h += `<div class="gantt__bg-today" style="left:${ti * dayW + dayW / 2 - 1}px"></div>`;
    return h + `</div>`;
  }

  function barHtml(o) {
    const d = o.drag;
    const dragAttr = d ? ` data-drag="${d.kind}" data-pid="${d.pid}"${d.phase ? ` data-dphase="${d.phase}"` : ''}${d.item ? ` data-item="${d.item}"` : ''}` : '';
    const handles = d && d.resize ? '<span class="bar__h bar__h--l" data-edge="l"></span><span class="bar__h bar__h--r" data-edge="r"></span>' : '';
    return `<div class="bar ${o.cls}${o.phase.light ? ' bar--light' : ''}"
      style="left:${o.left}px;width:${o.width}px;top:${o.top}px;height:${o.height}px;background:${o.phase.color}"
      data-tip="${esc(o.tip)}" data-action="${o.action}" data-id="${o.id}" ${o.extra || ''}${dragAttr}>${handles}<span class="bar__label">${esc(o.label)}</span></div>`;
  }

  function milestoneHtml(p, x, top) {
    if (!p.doneDate || p.doneDate < view.start || p.doneDate > view.end) return '';
    const left = x(p.doneDate) + view.dayW / 2;
    return `<div class="milestone" style="left:${left}px;top:${top}px" data-action="project-edit" data-id="${p.id}" data-drag="done" data-pid="${p.id}"
      data-tip="${esc(`<strong>${esc(EXTRA.done.name)}(오픈)</strong>${esc(p.name)}<br>${p.doneDate}<br>끌어서 날짜 이동`)}"></div>
      <span class="milestone-label" style="left:${left + 12}px;top:${top}px">${esc(EXTRA.done.name)} ${short(p.doneDate)}</span>`;
  }

  function tipPhase(p, ph, items, range) {
    const lines = items.map(i => `· ${esc(memberName(i.memberId))}${i.role ? ` (${esc(i.role)})` : ''} ${short(i.start)}~${short(i.end)}`);
    return `<strong>${esc(p.name)} — ${ph.name}</strong>${range.start} ~ ${range.end} (영업일 ${workDays(range.start, range.end)}일)<br>${lines.join('<br>')}`;
  }
  function tipItem(p, ph, i) {
    return `<strong>${esc(memberName(i.memberId))} · ${ph.name}${i.role ? ` (${esc(i.role)})` : ''}</strong>${esc(p.name)}<br>${i.start} ~ ${i.end} (영업일 ${workDays(i.start, i.end)}일)${i.note ? `<br>메모: ${esc(i.note)}` : ''}`;
  }

  function renderLegend() {
    document.getElementById('legend').innerHTML =
      orderedPhases().map(p => `<span class="legend__item"><span class="legend__swatch" style="background:${p.color}"></span>${esc(p.name)}</span>`).join('') +
      `<span class="legend__item"><span class="legend__swatch" style="background:var(--done-color);width:10px;transform:rotate(45deg)"></span>${esc(EXTRA.done.name)}(오픈)</span>
       <span class="legend__item"><span class="legend__swatch legend__swatch--overlap"></span>겹치는 구간</span>
       <span class="legend__item"><span class="legend__swatch legend__swatch--today"></span>오늘</span>
       <span class="legend__item"><span class="dept"><span class="dept__item" style="--c:#868e96">담당팀</span></span>테두리 = 담당팀 · 채움 = 일정 기준 상태</span>`;
  }

  function renderMemberFilter() {
    const sel = document.getElementById('memberFilter');
    const cur = filter.member;
    sel.innerHTML = `<option value="">전체 담당자</option>` + TEAMS.map(t => {
      const ms = data.members.filter(m => m.team === t.key);
      return ms.length ? `<optgroup label="${t.name}">${ms.map(m => `<option value="${m.id}">${esc(m.name)}</option>`).join('')}</optgroup>` : '';
    }).join('');
    sel.value = data.members.some(m => m.id === cur) ? cur : '';
  }

  /* ---------- 모달 ---------- */
  const $modal = document.getElementById('modal');
  const $mTitle = document.getElementById('modalTitle');
  const $mBody = document.getElementById('modalBody');
  const $mFoot = document.getElementById('modalFoot');
  let modalSubmit = null;

  let modalUndo = null;   // { id, snap, label } 모달 저장 시 되돌리기용
  function openModal(title, body, foot, onSubmit) {
    membersAdded = false;
    modalUndo = null;
    $mTitle.textContent = title;
    $mBody.innerHTML = body;
    $mFoot.innerHTML = foot;
    modalSubmit = onSubmit;
    $modal.showModal();
  }
  function closeModal() { $modal.close(); modalSubmit = null; }

  function memberOptions(selected, team) {
    const groups = [...TEAMS].sort((a, b) => (a.key === team ? -1 : b.key === team ? 1 : 0));
    return `<option value="">선택</option>` + groups.map(t => {
      const ms = data.members.filter(m => m.team === t.key);
      return ms.length ? `<optgroup label="${t.name}">${ms.map(m => `<option value="${m.id}" ${m.id === selected ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</optgroup>` : '';
    }).join('') + `<option value="__new__">+ 새 담당자 입력…</option>`;
  }

  // "+ 새 담당자 입력…" 선택 시 이름 입력칸 표시
  document.addEventListener('change', e => {
    const sel = e.target;
    if (sel.name !== 'memberId') return;
    const td = sel.closest('td');
    let inp = td.querySelector('[name="newMember"]');
    if (sel.value === '__new__') {
      if (!inp) {
        td.insertAdjacentHTML('beforeend', `<input class="input" name="newMember" placeholder="새 담당자 이름" style="margin-top:4px">`);
        inp = td.querySelector('[name="newMember"]');
      }
      inp.focus();
    } else if (inp) inp.remove();
  });

  // 행의 담당자 값 → memberId (새 이름이면 해당 단계 팀으로 담당자 등록)
  let membersAdded = false;
  function resolveMember(tr, team) {
    const v = tr.querySelector('[name="memberId"]').value;
    if (v !== '__new__') return v;
    const name = (tr.querySelector('[name="newMember"]')?.value || '').trim();
    if (!name) throw new Error('새 담당자 이름을 입력하세요.');
    const found = data.members.find(m => m.name === name);
    if (found) return found.id;
    const m = { id: uid('m'), name, team };
    data.members.push(m);
    membersAdded = true;
    return m.id;
  }

  function itemRowHtml(ph, i) {
    return `<tr data-item="${i.id}">
      <td><select class="input" name="memberId">${memberOptions(i.memberId, ph.team)}</select></td>
      <td><input class="input" name="role" list="rolePresets" value="${esc(i.role || '')}" placeholder="메인/서브"></td>
      <td><input class="input" type="date" name="start" value="${i.start || ''}"></td>
      <td><input class="input" type="date" name="end" value="${i.end || ''}"></td>
      <td><input class="input" name="note" value="${esc(i.note || '')}" placeholder="메모"></td>
      <td><button type="button" class="btn btn--sm btn--ghost" data-action="row-remove" aria-label="삭제">✕</button></td>
    </tr>`;
  }
  const rolePresets = `<datalist id="rolePresets">${ROLE_PRESETS.map(r => `<option value="${r}">`).join('')}</datalist>`;

  function readItemRows(tbody, team) {
    const rows = [...tbody.querySelectorAll('tr[data-item]')];
    const items = [];
    for (const tr of rows) {
      const g = n => tr.querySelector(`[name="${n}"]`).value.trim();
      const it = { id: tr.dataset.item, memberId: resolveMember(tr, team), role: g('role'), start: g('start'), end: g('end'), note: g('note') };
      if (!it.memberId && !it.start && !it.end) continue; // 빈 행 무시
      if (!it.start || !it.end) throw new Error('시작일과 종료일을 모두 입력하세요.');
      if (it.end < it.start) throw new Error(`종료일이 시작일보다 빠릅니다. (${memberName(it.memberId)})`);
      items.push(it);
    }
    return items;
  }

  /* 프로젝트 추가/수정 */
  function openProjectModal(id) {
    const isNew = !id;
    const p = isNew ? { id: uid('p'), name: '', client: '', memo: '', doneDate: '', phases: {} } : projectById(id);
    PHASES.forEach(ph => { p.phases[ph.key] = p.phases[ph.key] || []; });

    let body = `<div class="form-grid">
      <div class="form-field"><label for="fName">프로젝트명 *</label><input class="input" id="fName" required value="${esc(p.name)}"></div>
      <div class="form-field"><label for="fClient">고객사</label><input class="input" id="fClient" value="${esc(p.client || '')}"></div>
      <div class="form-field"><label for="fDone">완료(오픈)일</label><input class="input" type="date" id="fDone" value="${p.doneDate || ''}"></div>
      <div class="form-field"><label for="fDept">담당팀 (현재 단계)</label><input class="input" id="fDept" list="deptPresets" value="${esc(p.dept || '')}" placeholder="예) 검수, 디자인+퍼블">
        <datalist id="deptPresets">${DEPT_PRESETS.map(d => `<option value="${d}">`).join('')}</datalist></div>
      <div class="form-field form-field--full"><label for="fMemo">메모</label><textarea id="fMemo" rows="3">${esc(p.memo || '')}</textarea></div>
    </div>`;

    if (isNew) {
      body += `<h3 class="section-title">단계별 일정 / 담당자</h3>
      <table class="edit-table"><thead><tr><th>단계</th><th>담당자</th><th>역할</th><th>시작</th><th>종료</th></tr></thead><tbody>
      ${PHASES.map(ph => `<tr data-phase="${ph.key}">
        <td><span class="edit-table__phase"><span class="row__dot" style="background:${ph.color}"></span>${ph.name}</span></td>
        <td><select class="input" name="memberId">${memberOptions('', ph.team)}</select></td>
        <td><input class="input" name="role" list="rolePresets" value="메인"></td>
        <td><input class="input" type="date" name="start"></td>
        <td><input class="input" type="date" name="end"></td>
      </tr>`).join('')}
      </tbody></table>${rolePresets}
      <p class="edit-table__hint">디자인처럼 작업자가 여러 명인 단계는 생성 후 각 단계의 “담당자” 버튼에서 추가할 수 있습니다. 비워둔 단계는 건너뜁니다.</p>`;
    } else {
      body += `<h3 class="section-title">단계별 담당자</h3>
      <table class="edit-table"><tbody>
      ${PHASES.map(ph => {
        const r = phaseRange(p.phases[ph.key]);
        return `<tr><td><span class="edit-table__phase"><span class="row__dot" style="background:${ph.color}"></span>${ph.name}</span></td>
          <td>${p.phases[ph.key].map(i => esc(memberName(i.memberId))).join(', ') || '<span style="color:var(--muted)">미배정</span>'}</td>
          <td>${r ? `${r.start} ~ ${r.end}` : ''}</td>
          <td><button type="button" class="btn btn--sm" data-action="phase-edit" data-id="${p.id}" data-phase="${ph.key}">편집</button></td></tr>`;
      }).join('')}
      </tbody></table>`;
    }

    const foot = `${isNew ? '' : '<button type="button" class="btn btn--danger" data-action="project-delete" data-id="' + p.id + '">삭제</button>'}
      <button type="button" class="btn" data-action="modal-close">취소</button>
      <button type="submit" class="btn btn--primary" value="ok">${isNew ? '생성' : '저장'}</button>`;

    openModal(isNew ? '프로젝트 추가' : '프로젝트 수정', body, foot, () => {
      const name = document.getElementById('fName').value.trim();
      if (!name) throw new Error('프로젝트명을 입력하세요.');
      p.name = name;
      p.client = document.getElementById('fClient').value.trim();
      p.doneDate = document.getElementById('fDone').value;
      p.memo = document.getElementById('fMemo').value.trim();
      p.dept = document.getElementById('fDept').value.trim();
      if (isNew) {
        $mBody.querySelectorAll('tr[data-phase]').forEach(tr => {
          const g = n => tr.querySelector(`[name="${n}"]`).value.trim();
          const s = g('start'), e = g('end');
          if (!s && !e) return;
          if (!s || !e) throw new Error(`${PHASE_MAP[tr.dataset.phase].name}: 시작일과 종료일을 모두 입력하세요.`);
          if (e < s) throw new Error(`${PHASE_MAP[tr.dataset.phase].name}: 종료일이 시작일보다 빠릅니다.`);
          p.phases[tr.dataset.phase].push({ id: uid('i'), memberId: resolveMember(tr, PHASE_MAP[tr.dataset.phase].team), role: g('role'), start: s, end: e, note: '' });
        });
        p.createdAt = Date.now();
        data.projects.push(p);
        ui.open[p.id] = true;
      }
      return { project: p, members: membersAdded };
    });
    modalUndo = isNew ? { id: p.id, isNew: true, label: '프로젝트 추가' } : { id: p.id, snap: snapshotProject(p), label: `${p.name} · 프로젝트 수정` };
  }

  /* 단계 담당자/기간 편집 (작업자 여러 명) */
  function openPhaseModal(pid, phaseKey) {
    const p = projectById(pid);
    const ph = PHASE_MAP[phaseKey];
    const items = p.phases[phaseKey];
    const body = `<p style="margin:0 0 10px;color:var(--muted)">${esc(p.name)} · <b style="color:${ph.color}">${ph.name}</b> 단계의 작업자별 기간을 입력하세요. 차트에서는 합산(최소 시작~최대 종료)으로 표시되고, 펼치면 작업자별로 보입니다.</p>
      <table class="edit-table">
        <thead><tr><th style="width:22%">담당자</th><th style="width:16%">역할</th><th style="width:18%">시작</th><th style="width:18%">종료</th><th>메모</th><th></th></tr></thead>
        <tbody id="itemRows">${(items.length ? items : [{ id: uid('i'), memberId: '', role: '메인', start: '', end: '' }]).map(i => itemRowHtml(ph, i)).join('')}</tbody>
      </table>${rolePresets}
      <button type="button" class="btn btn--sm edit-table__add" data-action="row-add" data-phase="${ph.key}">+ 작업자 추가</button>`;
    const foot = `<button type="button" class="btn" data-action="modal-close">취소</button>
      <button type="submit" class="btn btn--primary" value="ok">저장</button>`;
    openModal(`${ph.name} 담당자 / 기간`, body, foot, () => {
      p.phases[phaseKey] = readItemRows(document.getElementById('itemRows'), ph.team);
      ui.open[p.id] = true;
      if (p.phases[phaseKey].length > 1) ui.open[p.id + ':' + phaseKey] = true;
      return { project: p, members: membersAdded };
    });
    modalUndo = { id: p.id, snap: snapshotProject(p), label: `${p.name} · ${ph.name} 담당자/기간 수정` };
  }

  /* 메모: 프로젝트명 클릭 또는 ✎ 버튼 */
  const mmdd = () => todayStr().slice(5).replace('-', '');
  function openMemoModal(id) {
    const p = projectById(id);
    if (!p) return;
    const body = `<p class="memo__title">${esc(p.name)}${p.dept ? ` · 담당팀 ${esc(p.dept)}` : ''}</p>
      <textarea id="memoText" class="memo__text" rows="9" placeholder="예) 퍼블 2차 대기중(${mmdd()}-확인)">${esc(p.memo || '')}</textarea>
      <div class="memo__tools">
        <button type="button" class="btn btn--sm" data-action="memo-stamp" data-stamp="(${mmdd()}-확인)">+ (${mmdd()}-확인)</button>
        <button type="button" class="btn btn--sm" data-action="memo-stamp" data-stamp="${mmdd()} ">+ 오늘 날짜</button>
        <button type="button" class="btn btn--sm" data-action="memo-stamp" data-stamp="\n">+ 줄바꿈</button>
      </div>
      <p class="edit-table__hint">한 줄에 하나씩 적으면 보기 편합니다. 프로젝트명에 마우스를 올리면 메모가 보입니다.</p>`;
    const foot = `<button type="button" class="btn" data-action="modal-close">닫기</button>
      <button type="submit" class="btn btn--primary" value="ok">저장</button>`;
    openModal('메모', body, foot, () => {
      p.memo = document.getElementById('memoText').value.replace(/\s+$/, '');
      return { project: p };
    });
    modalUndo = { id: p.id, snap: snapshotProject(p), label: `${p.name} · 메모 수정` };
    const ta = document.getElementById('memoText');
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  function insertAtCursor(ta, text) {
    const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
    ta.value = ta.value.slice(0, a) + text + ta.value.slice(b);
    ta.focus();
    ta.setSelectionRange(a + text.length, a + text.length);
  }

  /* 설정: 단계 색상/명칭, 팀 명칭 */
  function openSettingsModal() {
    const row = k => {
      const o = styleOf(k);
      const label = { qa: '검수 (담당팀 표시)', done: '완료 (마일스톤/상태)' }[k] || '단계';
      return `<tr data-key="${k}">
        <td><input type="color" class="color-input" name="color" value="${o.color}" aria-label="${esc(o.name)} 색상"></td>
        <td><input class="input" name="name" value="${esc(o.name)}" placeholder="${esc(DEFAULTS.phases[k].name)}"></td>
        <td class="settings__preview"><span class="bar-sample" style="background:${o.color};color:${o.light ? '#3b2f00' : '#fff'}">${esc(o.name)}</span></td>
        <td style="color:var(--muted);font-size:12px">${label}</td>
        <td><button type="button" class="btn btn--sm btn--ghost" data-action="settings-row-reset">기본값</button></td>
      </tr>`;
    };
    const body = `<h3 class="section-title">단계 색상 · 명칭</h3>
      <table class="edit-table">
        <thead><tr><th style="width:56px">색상</th><th>명칭</th><th>미리보기</th><th>구분</th><th></th></tr></thead>
        <tbody id="settingsPhases">${STYLE_KEYS.map(row).join('')}</tbody>
      </table>
      <h3 class="section-title">팀 명칭</h3>
      <table class="edit-table"><tbody id="settingsTeams">
        ${TEAMS.map(t => `<tr data-team="${t.key}"><td><input class="input" name="team" value="${esc(t.name)}" placeholder="${esc(DEFAULTS.teams[t.key])}"></td></tr>`).join('')}
      </tbody></table>
      <p class="edit-table__hint">저장하면 이 스케줄표를 보는 모든 사람에게 같이 적용됩니다. 이름을 비우면 기본값으로 돌아갑니다.</p>
      <h3 class="section-title">내 화면 설정 <small style="font-weight:400;color:var(--muted)">(이 브라우저에만 적용)</small></h3>
      <label class="confirm__skip"><input type="checkbox" id="optMoveConfirm" ${ui.skipMoveConfirm ? '' : 'checked'}> 막대·순서를 옮길 때 확인 문구 보기</label>`;
    const foot = `<button type="button" class="btn btn--danger" data-action="settings-reset-all">전체 기본값</button>
      <button type="button" class="btn" data-action="modal-close">취소</button>
      <button type="submit" class="btn btn--primary" value="ok">저장</button>`;
    openModal('설정', body, foot, () => {
      const phases = {}, teams = {};
      document.querySelectorAll('#settingsPhases tr[data-key]').forEach(tr => {
        const k = tr.dataset.key, d = DEFAULTS.phases[k];
        const name = tr.querySelector('[name="name"]').value.trim();
        const color = tr.querySelector('[name="color"]').value;
        const v = {};
        if (name && name !== d.name) v.name = name;
        if (color.toLowerCase() !== d.color.toLowerCase()) v.color = color;
        if (Object.keys(v).length) phases[k] = v;
      });
      document.querySelectorAll('#settingsTeams tr[data-team]').forEach(tr => {
        const v = tr.querySelector('[name="team"]').value.trim();
        if (v && v !== DEFAULTS.teams[tr.dataset.team]) teams[tr.dataset.team] = v;
      });
      data.settings = { ...(data.settings || {}), phases, teams };
      ui.skipMoveConfirm = !document.getElementById('optMoveConfirm').checked;
      applySettings();
      return { settings: true };
    });
  }
  // 설정 창: 입력 즉시 미리보기
  document.addEventListener('input', e => {
    const tr = e.target.closest('#settingsPhases tr[data-key]');
    if (!tr) return;
    const color = tr.querySelector('[name="color"]').value;
    const name = tr.querySelector('[name="name"]').value || DEFAULTS.phases[tr.dataset.key].name;
    const sample = tr.querySelector('.bar-sample');
    sample.style.background = color;
    sample.style.color = isLight(color) ? '#3b2f00' : '#fff';
    sample.textContent = name;
  });
  function resetSettingsRow(tr) {
    const d = DEFAULTS.phases[tr.dataset.key];
    tr.querySelector('[name="color"]').value = d.color;
    tr.querySelector('[name="name"]').value = d.name;
    tr.querySelector('[name="color"]').dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* 담당자 관리 */
  function openMemberModal() {
    const row = m => `<tr data-member="${m.id}" draggable="true">
      <td class="order-cell">
        <span class="drag-handle" title="끌어서 순서 변경" aria-hidden="true">⠿</span>
        <button type="button" class="btn btn--sm btn--ghost" data-action="member-up" aria-label="위로">▲</button>
        <button type="button" class="btn btn--sm btn--ghost" data-action="member-down" aria-label="아래로">▼</button>
      </td>
      <td><input class="input" name="name" value="${esc(m.name)}" placeholder="이름"></td>
      <td><select class="input" name="team">${TEAMS.map(t => `<option value="${t.key}" ${t.key === m.team ? 'selected' : ''}>${t.name}</option>`).join('')}</select></td>
      <td style="color:var(--muted);font-size:12px">${countAssign(m.id)}건</td>
      <td><button type="button" class="btn btn--sm btn--ghost" data-action="row-remove" aria-label="삭제">✕</button></td>
    </tr>`;
    const body = `<table class="edit-table">
        <thead><tr><th style="width:96px">순서</th><th>이름</th><th>팀</th><th>배정</th><th></th></tr></thead>
        <tbody id="memberRows">${TEAMS.flatMap(t => data.members.filter(m => m.team === t.key))
          .concat(data.members.filter(m => !TEAM_MAP[m.team])).map(row).join('')}</tbody>
      </table>
      <button type="button" class="btn btn--sm edit-table__add" data-action="member-row-add">+ 담당자 추가</button>
      <p class="edit-table__hint">▲▼ 버튼이나 ⠿ 를 끌어서 순서를 바꾸면 담당자 목록·필터에 그 순서로 보입니다 (팀별로 묶여 표시).<br>삭제한 담당자가 배정된 일정은 “(미지정)”으로 남습니다.</p>`;
    const foot = `<button type="button" class="btn" data-action="modal-close">취소</button>
      <button type="submit" class="btn btn--primary" value="ok">저장</button>`;
    openModal('담당자 관리', body, foot, () => {
      const list = [];
      document.querySelectorAll('#memberRows tr[data-member]').forEach(tr => {
        const name = tr.querySelector('[name="name"]').value.trim();
        if (!name) return;
        list.push({ id: tr.dataset.member, name, team: tr.querySelector('[name="team"]').value });
      });
      const removed = data.members.filter(m => !list.some(n => n.id === m.id)).map(m => m.id);
      data.members = list;
      return { members: true, removed };
    });
    openMemberModal.row = row;
  }
  // 담당자 행 끌어서 순서 바꾸기
  let dragRow = null;
  document.addEventListener('dragstart', e => {
    const tr = e.target.closest?.('#memberRows tr[data-member]');
    if (!tr) return;
    dragRow = tr; tr.classList.add('is-dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', tr.dataset.member); } catch (err) { /* ignore */ }
  });
  document.addEventListener('dragover', e => {
    if (!dragRow) return;
    const over = e.target.closest?.('#memberRows tr[data-member]');
    if (!over || over === dragRow) return;
    e.preventDefault();
    const r = over.getBoundingClientRect();
    if (e.clientY < r.top + r.height / 2) over.before(dragRow); else over.after(dragRow);
  });
  document.addEventListener('dragend', () => { dragRow?.classList.remove('is-dragging'); dragRow = null; });

  const countAssign = id => data.projects.reduce((n, p) => n + PHASES.reduce((k, ph) => k + p.phases[ph.key].filter(i => i.memberId === id).length, 0), 0);

  /* 확인 대화상자 대신: 버튼을 두 번 눌러 확정 (샌드박스 환경에서도 동작) */
  function armed(el, msg) {
    if (el.dataset.armed) return true;
    el.dataset.armed = '1';
    const old = el.textContent;
    el.textContent = msg;
    setTimeout(() => { delete el.dataset.armed; el.textContent = old; }, 3000);
    return false;
  }
  let toastTimer;
  function toast(msg, ok) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'alert'); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false;
    t.classList.toggle('toast--ok', !!ok);
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3000);
  }

  /* ---------- 이벤트 ---------- */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const { action, id } = el.dataset;
    switch (action) {
      case 'toggle-project': ui.open[id] = !ui.open[id]; saveUi(); render(); break;
      case 'toggle-phase': {
        const [pid] = id.split(':');
        ui.open[pid] = true;
        ui.open[id] = !ui.open[id]; saveUi(); render(); break;
      }
      case 'toggle-all':
        if (anyOpen()) { ui.open = {}; saveUi(); render(); break; }
        // falls through: 펼치기
      case 'expand-all':
        data.projects.forEach(p => { ui.open[p.id] = true; PHASES.forEach(ph => { if (p.phases[ph.key].length) ui.open[p.id + ':' + ph.key] = true; }); });
        saveUi(); render(); break;
      case 'collapse-all': ui.open = {}; saveUi(); render(); break;
      case 'go-today': scrollToToday(); break;
      case 'project-add': openProjectModal(); break;
      case 'project-edit': openProjectModal(id); break;
      case 'phase-edit': if ($modal.open) $modal.close(); openPhaseModal(id, el.dataset.phase); break;
      case 'member-manage': openMemberModal(); break;
      case 'settings': openSettingsModal(); break;
      case 'memo': openMemoModal(id); break;
      case 'memo-stamp': insertAtCursor(document.getElementById('memoText'), el.dataset.stamp.replace('\\n', '\n')); break;
      case 'settings-row-reset': resetSettingsRow(el.closest('tr')); break;
      case 'settings-reset-all':
        document.querySelectorAll('#settingsPhases tr[data-key]').forEach(resetSettingsRow);
        document.querySelectorAll('#settingsTeams tr[data-team]').forEach(tr => { tr.querySelector('input').value = DEFAULTS.teams[tr.dataset.team]; });
        break;
      case 'modal-close': closeModal(); break;
      case 'project-delete':
        if (armed(el, '한 번 더 누르면 삭제')) {
          const gone = projectById(id);
          const snap = gone ? snapshotProject(gone) : null;
          removeProjectById(id); closeModal(); render();
          if (snap) pushUndo(`${snap.name} · 삭제`, () => restoreProject(id, snap));
        }
        break;
      case 'row-add': {
        const ph = PHASE_MAP[el.dataset.phase];
        document.getElementById('itemRows').insertAdjacentHTML('beforeend', itemRowHtml(ph, { id: uid('i'), memberId: '', role: '서브', start: '', end: '' }));
        break;
      }
      case 'member-row-add':
        document.getElementById('memberRows').insertAdjacentHTML('beforeend', openMemberModal.row({ id: uid('m'), name: '', team: 'design' }));
        document.querySelector('#memberRows tr:last-child input').focus();
        break;
      case 'row-remove': el.closest('tr').remove(); break;
      case 'member-up': {
        const tr = el.closest('tr'), prev = tr.previousElementSibling;
        if (prev) { prev.before(tr); el.focus(); }
        break;
      }
      case 'member-down': {
        const tr = el.closest('tr'), next = tr.nextElementSibling;
        if (next) { next.after(tr); el.focus(); }
        break;
      }
      case 'export': exportJson(); break;
      case 'reset':
        if (armed(el, '한 번 더 누르면 초기화')) { const prev = data; data = normalize(sampleData()); applySettings(); ui.open = {}; saveUi(); persist({ replaceAll: prev }); render(); }
        break;
    }
  });

  document.getElementById('modalForm').addEventListener('submit', e => {
    e.preventDefault();
    if (!modalSubmit) return closeModal();
    try {
      const mu = modalUndo;
      const change = modalSubmit();
      saveUi(); persist(change || {}); closeModal(); render();
      if (mu) pushUndo(mu.label, () => mu.isNew ? removeProjectById(mu.id) : restoreProject(mu.id, mu.snap));
    } catch (err) {
      toast(err.message);
    }
  });

  // 검색: 버튼/Enter 로 적용, 입력을 지우면 바로 전체 보기
  const $search = document.getElementById('searchInput');
  const $count = document.getElementById('searchCount');
  function applySearch() {
    filter.q = $search.value;
    render();
    $count.textContent = filter.q.trim() ? `${visibleProjects().length}건` : '';
    if (filter.q.trim()) $gantt.scrollTop = 0;
  }
  document.getElementById('searchForm').addEventListener('submit', e => { e.preventDefault(); applySearch(); });
  $search.addEventListener('input', () => { if (!$search.value) applySearch(); });
  document.getElementById('memberFilter').addEventListener('change', e => { filter.member = e.target.value; render(); });
  const $rs = document.getElementById('rangeStart');
  const $re = document.getElementById('rangeEnd');
  $rs.value = ui.rangeStart || '';
  $re.value = ui.rangeEnd || '';
  const onRange = () => {
    ui.rangeStart = $rs.value; ui.rangeEnd = $re.value;
    saveUi(); render();
    if (!userRange()) return;
    $gantt.scrollLeft = 0;
  };
  $rs.addEventListener('change', onRange);
  $re.addEventListener('change', onRange);
  document.getElementById('rangeClear').addEventListener('click', () => {
    $rs.value = ''; $re.value = ''; onRange(); scrollToToday();
  });

  document.getElementById('hideDone').addEventListener('change', e => { ui.hideDone = e.target.checked; saveUi(); render(); });

  const $zoom = document.getElementById('zoomSelect');
  $zoom.value = String(ui.zoom || 26);
  $zoom.addEventListener('change', e => {
    const center = ($gantt.scrollLeft + $gantt.clientWidth / 2) / (view?.dayW || 26);
    ui.zoom = +e.target.value; saveUi(); render();
    $gantt.scrollLeft = center * view.dayW - $gantt.clientWidth / 2;
  });

  document.getElementById('importInput').addEventListener('change', e => {
    const f = e.target.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      try { const prev = data; data = normalize(JSON.parse(r.result)); applySettings(); persist({ replaceAll: prev }); render(); toast('불러왔습니다.', true); }
      catch (err) { toast('JSON 파일을 읽을 수 없습니다.'); }
      e.target.value = '';
    };
    r.readAsText(f);
  });

  async function exportJson() {
    const filename = `schedule-${todayStr()}.json`;
    const json = JSON.stringify(data, null, 2);
    if (inArtifact) {
      const dl = await window.claude.use('downloads');
      if (!dl) return toast('이 화면에서는 파일 저장을 사용할 수 없습니다.');
      try { await dl.save({ filename, data: json }); }
      catch (err) { if (err?.code !== 'declined') toast('파일을 저장하지 못했습니다.'); }
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function scrollToToday() {
    const i = diffDays(view.start, todayStr());
    $gantt.scrollLeft = Math.max(0, i * view.dayW - ($gantt.clientWidth - parseInt(getComputedStyle(document.documentElement).getPropertyValue('--left-w'))) / 3);
  }

  /* ---------- 막대 드래그: 이동 / 기간 조절 ----------
   * item    : 작업자 막대 (가운데=이동, 양끝=기간 조절)
   * phase   : 단계 막대 (단계 전체 이동)
   * project : 접힌 줄의 막대 / 펼친 줄의 전체 기간선 (프로젝트 전체 이동, 완료일 포함)
   * done    : 완료 ◆ (완료일 이동) */
  let drag = null, needRender = false, suppressClick = false;
  const shiftItem = (it, d) => { it.start = addDays(it.start, d); it.end = addDays(it.end, d); };

  $gantt.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const el = e.target.closest('[data-drag]');
    if (!el) return;
    const p = projectById(el.dataset.pid);
    if (!p) return;
    const edge = e.target.closest('.bar__h')?.dataset.edge || null;
    drag = {
      el, p, kind: el.dataset.drag, phase: el.dataset.dphase, itemId: el.dataset.item, edge,
      x0: e.clientX, left0: el.offsetLeft, width0: el.offsetWidth, delta: 0, moved: false,
      before: JSON.stringify({ phases: p.phases, doneDate: p.doneDate })
    };
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });

  $gantt.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x0;
    if (!drag.moved && Math.abs(dx) < 4) return;
    drag.moved = true;
    document.body.classList.add('is-bar-dragging');
    const dW = view.dayW;
    const d = Math.round(dx / dW);
    drag.delta = d;
    const el = drag.el;
    if (drag.edge === 'l') {
      const nd = Math.min(d, Math.round(drag.width0 / dW) - 1);
      drag.delta = nd;
      el.style.left = (drag.left0 + nd * dW) + 'px';
      el.style.width = (drag.width0 - nd * dW) + 'px';
    } else if (drag.edge === 'r') {
      const nd = Math.max(d, 1 - Math.round(drag.width0 / dW));
      drag.delta = nd;
      el.style.width = (drag.width0 + nd * dW) + 'px';
    } else {
      el.style.transform = `translateX(${d * dW}px)`;
    }
    el.classList.add('is-dragging');
    // 미리보기 툴팁
    const what = drag.edge === 'l' ? '시작일' : drag.edge === 'r' ? '종료일' : { project: '프로젝트 전체', phase: '단계 전체', item: '작업', done: '완료일' }[drag.kind];
    const sign = drag.delta > 0 ? '+' : '';
    $tooltip.innerHTML = `<strong>${what} ${sign}${drag.delta}일</strong>${previewText()}`;
    $tooltip.hidden = false;
    $tooltip.style.left = (e.clientX + 14) + 'px';
    $tooltip.style.top = (e.clientY + 14) + 'px';
  });

  function findItem(p, phase, id) { return (p.phases[phase] || []).find(i => i.id === id); }
  function previewText() {
    const { p, kind, phase, itemId, edge, delta } = drag;
    if (kind === 'item') {
      const it = findItem(p, phase, itemId);
      if (!it) return '';
      const s0 = edge === 'r' ? it.start : addDays(it.start, delta);
      const e0 = edge === 'l' ? it.end : addDays(it.end, delta);
      return `${s0} ~ ${e0}`;
    }
    if (kind === 'done') return addDays(p.doneDate, delta);
    return '';
  }

  function endDrag(apply) {
    const st = drag;
    drag = null;
    document.body.classList.remove('is-bar-dragging');
    $tooltip.hidden = true;
    if (!st) return;
    if (!st.moved) {               // 클릭만 한 경우: 원래 동작(펼치기/편집)이 실행되도록 다시 그리지 않음
      if (needRender) { needRender = false; setTimeout(render, 0); }
      return;
    }
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);   // 바로 뒤따르는 클릭 하나만 무시
    needRender = false;
    render();                                  // 끌던 모양은 일단 원래대로
    if (!(apply && st.moved && st.delta)) return;
    const { p, kind, phase, itemId, edge, delta } = st;
    const mutate = target => {
      if (kind === 'item') {
        const it = findItem(target, phase, itemId);
        if (!it) return;
        if (edge === 'l') it.start = addDays(it.start, delta) > it.end ? it.end : addDays(it.start, delta);
        else if (edge === 'r') it.end = addDays(it.end, delta) < it.start ? it.start : addDays(it.end, delta);
        else shiftItem(it, delta);
      } else if (kind === 'phase') {
        (target.phases[phase] || []).forEach(it => shiftItem(it, delta));
      } else if (kind === 'project') {
        PHASES.forEach(ph => (target.phases[ph.key] || []).forEach(it => shiftItem(it, delta)));
        if (target.doneDate) target.doneDate = addDays(target.doneDate, delta);
      } else if (kind === 'done' && target.doneDate) {
        target.doneDate = addDays(target.doneDate, delta);
      }
    };
    // 바뀐 결과 미리 계산해서 확인 문구에 보여줌
    const after = JSON.parse(JSON.stringify(p));
    mutate(after);
    const dir = delta > 0 ? `${delta}일 뒤로` : `${-delta}일 앞으로`;
    const rng = (pp, ph) => { const r = phaseRange(pp.phases[ph] || []); return r ? `${short(r.start)}~${short(r.end)}` : '-'; };
    const span = pp => { const sm = projectSummary(pp); if (!sm.length) return '-';
      const a = sm.reduce((m, x) => (x.range.start < m ? x.range.start : m), sm[0].range.start);
      const b = sm.reduce((m, x) => (x.range.end > m ? x.range.end : m), sm[0].range.end);
      return `${short(a)}~${short(b)}`; };
    let what, lines;
    if (kind === 'item') {
      const it0 = findItem(p, phase, itemId), it1 = findItem(after, phase, itemId);
      what = `${esc(memberName(it0.memberId))} · ${esc(PHASE_MAP[phase].name)} ${edge ? '기간을 조절' : `작업을 <b>${dir}</b> 이동`}`;
      lines = [`${short(it0.start)}~${short(it0.end)} → <b>${short(it1.start)}~${short(it1.end)}</b>`];
    } else if (kind === 'phase') {
      what = `${esc(PHASE_MAP[phase].name)} 단계 전체(${p.phases[phase].length}명)를 <b>${dir}</b> 이동`;
      lines = [`${rng(p, phase)} → <b>${rng(after, phase)}</b>`];
    } else if (kind === 'project') {
      what = `프로젝트 전체를 <b>${dir}</b> 이동`;
      lines = [`전체 ${span(p)} → <b>${span(after)}</b>`];
      if (p.doneDate) lines.push(`${esc(EXTRA.done.name)}일 ${short(p.doneDate)} → <b>${short(after.doneDate)}</b>`);
    } else {
      what = `${esc(EXTRA.done.name)}일을 <b>${dir}</b> 이동`;
      lines = [`${short(p.doneDate)} → <b>${short(after.doneDate)}</b>`];
    }
    confirmMove(`<p class="confirm__name">${esc(p.name)}</p><p>${what}할까요?</p><ul class="confirm__list">${lines.map(l => `<li>${l}</li>`).join('')}</ul>`, () => {
      const before = snapshotProject(p);
      mutate(p);
      persist({ project: p });
      pushUndo(`${p.name} · ${edge ? '기간 조절' : '이동'} (${delta > 0 ? '+' : ''}${delta}일)`, () => restoreProject(p.id, before));
    });
  }
  $gantt.addEventListener('pointerup', () => endDrag(true));
  $gantt.addEventListener('pointercancel', () => endDrag(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && drag) endDrag(false); });
  // 끌기가 끝난 직후의 클릭(펼치기/편집 열기)은 무시
  document.addEventListener('click', e => {
    if (!suppressClick) return;
    suppressClick = false;
    e.stopPropagation(); e.preventDefault();
  }, true);

  /* ---------- 행 드래그: 프로젝트 순서 / 팀(단계) 순서 ---------- */
  let rowDrag = null;
  $gantt.addEventListener('dragstart', e => {
    const g = e.target.closest?.('[data-row-drag]');
    if (!g) return;
    rowDrag = { type: g.dataset.rowDrag, id: g.dataset.id, phase: g.dataset.phase };
    const row = g.closest('.row');
    row.classList.add('is-row-dragging');
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', rowDrag.id); e.dataTransfer.setDragImage(row, 20, 16); } catch (err) { /* ignore */ }
  });
  function rowTarget(e) {
    if (!rowDrag) return null;
    const row = rowDrag.type === 'project' ? e.target.closest?.('.row--project') : e.target.closest?.('.row--phase');
    if (!row) return null;
    if (rowDrag.type === 'project' && row.dataset.project === rowDrag.id) return null;
    if (rowDrag.type === 'phase' && row.dataset.phaseRow === rowDrag.phase) return null;
    const r = row.getBoundingClientRect();
    return { row, after: e.clientY > r.top + r.height / 2 };
  }
  const clearDropMarks = () => $gantt.querySelectorAll('.drop-before,.drop-after').forEach(r => r.classList.remove('drop-before', 'drop-after'));
  $gantt.addEventListener('dragover', e => {
    const t = rowTarget(e);
    if (!t) return;
    e.preventDefault();
    clearDropMarks();
    t.row.classList.add(t.after ? 'drop-after' : 'drop-before');
  });
  $gantt.addEventListener('drop', e => {
    const t = rowTarget(e);
    clearDropMarks();
    if (!t) return;
    e.preventDefault();
    if (rowDrag.type === 'project') moveProject(rowDrag.id, t.row.dataset.project, t.after);
    else movePhase(rowDrag.phase, t.row.dataset.phaseRow, t.after);
  });
  $gantt.addEventListener('dragend', () => {
    clearDropMarks();
    $gantt.querySelectorAll('.is-row-dragging').forEach(r => r.classList.remove('is-row-dragging'));
    rowDrag = null;
  });

  function moveProject(id, targetId, after) {
    sortProjects();
    const p = projectById(id), target = projectById(targetId);
    const list = data.projects.filter(x => x.id !== id);
    let idx = list.findIndex(x => x.id === targetId);
    if (!p || idx < 0) return;
    if (after) idx++;
    const prev = list[idx - 1], next = list[idx];
    const newOrder = !prev ? sortKey(next) - 1000 : !next ? sortKey(prev) + 1000 : (sortKey(prev) + sortKey(next)) / 2;
    confirmMove(`<p class="confirm__name">${esc(p.name)}</p><p>이 프로젝트를 <b>${esc(target.name)}</b> ${after ? '아래' : '위'}로 옮길까요?</p>`, () => {
      // 되돌릴 때는 원래 앞뒤 프로젝트 사이로 다시 넣음
      const all = data.projects, at = all.indexOf(p);
      const origPrev = all[at - 1]?.id, origNext = all[at + 1]?.id;
      p.order = newOrder;
      persist({ project: p });
      pushUndo(`${p.name} · 순서 이동`, () => {
        const q = projectById(id); if (!q) return;
        const a = projectById(origPrev), b = projectById(origNext);
        q.order = !a ? sortKey(b) - 1000 : !b ? sortKey(a) + 1000 : (sortKey(a) + sortKey(b)) / 2;
        persist({ project: q });
      });
    });
  }
  function movePhase(key, targetKey, after) {
    const keys = orderedPhases().map(ph => ph.key).filter(k => k !== key);
    let idx = keys.indexOf(targetKey);
    if (idx < 0) return;
    if (after) idx++;
    keys.splice(idx, 0, key);
    confirmMove(`<p><b>${esc(PHASE_MAP[key].name)}</b> 줄을 <b>${esc(PHASE_MAP[targetKey].name)}</b> ${after ? '아래' : '위'}로 옮길까요?</p>
      <ul class="confirm__list"><li>${keys.map(k => esc(PHASE_MAP[k].name)).join(' → ')}</li><li>모든 프로젝트와 범례에 같이 적용됩니다</li></ul>`, () => {
      const old = data.settings?.phaseOrder;
      data.settings = { ...(data.settings || {}), phaseOrder: keys };
      persist({ settings: true });
      pushUndo('팀(단계) 순서 변경', () => {
        data.settings = { ...(data.settings || {}), phaseOrder: old || [] };
        persist({ settings: true });
      });
    });
  }

  function removeProjectById(id) {
    data.projects = data.projects.filter(p => p.id !== id);
    persist({ removeProject: id });
  }

  /* ---------- 이동 확인 ---------- */
  function confirmMove(html, apply) {
    if (ui.skipMoveConfirm) { apply(); render(); return; }
    const body = `<div class="confirm">${html}</div>
      <label class="confirm__skip"><input type="checkbox" id="skipMoveConfirm"> 다음부터 묻지 않기 <small>(⚙ 설정에서 다시 켤 수 있음)</small></label>`;
    const foot = `<button type="button" class="btn" data-action="modal-close">취소</button>
      <button type="submit" class="btn btn--primary" value="ok" id="confirmOk">이동</button>`;
    openModal('이동 확인', body, foot, () => {
      if (document.getElementById('skipMoveConfirm').checked) ui.skipMoveConfirm = true;
      apply();
      return {};
    });
    document.getElementById('confirmOk').focus();
  }

  /* ---------- 되돌리기 (Ctrl+Z / ⌘Z) ---------- */
  const undoStack = [];
  const snapshotProject = p => JSON.parse(JSON.stringify(p));
  function restoreProject(id, snap) {
    let p = projectById(id);
    if (!p) { p = JSON.parse(JSON.stringify(snap)); data.projects.push(p); }   // 삭제된 프로젝트 복구
    else { Object.keys(p).forEach(k => delete p[k]); Object.assign(p, JSON.parse(JSON.stringify(snap))); }
    persist({ project: p });
  }
  function pushUndo(label, fn) {
    const entry = { label, fn };
    undoStack.push(entry);
    if (undoStack.length > 50) undoStack.shift();
    toastUndo(label, entry);
  }
  function runUndo(entry) {
    const i = undoStack.indexOf(entry);
    if (i < 0) return;
    undoStack.splice(i, 1);
    entry.fn();
    render();
    const t = document.querySelector('.toast-undo');
    if (t) t.hidden = true;
    toast(`되돌렸습니다 · ${entry.label}`, true);
  }
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;  // 입력칸은 기본 되돌리기
    if ($modal.open || drag) return;
    e.preventDefault();
    const entry = undoStack[undoStack.length - 1];
    if (!entry) { toast('되돌릴 작업이 없습니다'); return; }
    runUndo(entry);
  });

  /* 되돌리기 버튼이 있는 알림 */
  let undoTimer;
  function toastUndo(msg, entry) {
    let t = document.querySelector('.toast-undo');
    if (!t) {
      t = document.createElement('div');
      t.className = 'toast-undo';
      t.setAttribute('role', 'status');
      t.innerHTML = '<span class="toast-undo__msg"></span><button type="button" class="toast-undo__btn">되돌리기 <kbd>Ctrl+Z</kbd></button>';
      document.body.appendChild(t);
    }
    t.querySelector('.toast-undo__msg').textContent = msg;
    t.querySelector('.toast-undo__btn').onclick = () => { clearTimeout(undoTimer); runUndo(entry); };
    t.hidden = false;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => { t.hidden = true; }, 7000);
  }

  /* 툴팁 */
  $gantt.addEventListener('mousemove', e => {
    if (drag) return;
    const el = e.target.closest('[data-tip]');
    if (!el) { $tooltip.hidden = true; return; }
    $tooltip.innerHTML = el.dataset.tip;
    $tooltip.hidden = false;
    const pad = 14;
    let x = e.clientX + pad, y = e.clientY + pad;
    const r = $tooltip.getBoundingClientRect();
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = e.clientY - r.height - pad;
    $tooltip.style.left = x + 'px';
    $tooltip.style.top = y + 'px';
  });
  $gantt.addEventListener('mouseleave', () => { $tooltip.hidden = true; });

  /* ---------- 저장소 (로컬 / 팀 공유 DB) ---------- */
  const $sync = document.getElementById('syncStatus');
  let db = null;           // 공유 DB 네임스페이스 (아티팩트 안에서만)
  let queue = Promise.resolve();
  let pending = 0;

  function setSync(text, cls) { $sync.textContent = text; $sync.className = 'sync' + (cls ? ' sync--' + cls : ''); }
  const plain = o => JSON.parse(JSON.stringify(o));
  const projectBody = p => { const { id, ...rest } = plain(p); return rest; };

  // 쓰기는 한 번에 하나씩 순서대로
  function enqueue(fn) {
    pending++; setSync('저장 중…', 'busy');
    queue = queue.then(fn).catch(err => {
      toast(err?.code === 'permission_denied' || err?.code === 'not_granted'
        ? '편집 권한이 없어 저장되지 않았습니다.' : '저장하지 못했습니다. 잠시 후 다시 시도하세요.');
    }).finally(() => { if (--pending === 0) setSync('팀 공유 · 실시간 저장됨', 'ok'); });
  }

  function persist(change) {
    if (!db) return saveLocal();
    if (change.project) {
      const p = change.project;
      enqueue(() => db.doc('projects/' + p.id).set(projectBody(p)));
    }
    if (change.removeProject) enqueue(() => db.doc('projects/' + change.removeProject).delete());
    if (change.members) {
      data.members.forEach((m, i) => enqueue(() => db.doc('members/' + m.id).set({ name: m.name, team: m.team, order: i })));
      (change.removed || []).forEach(id => enqueue(() => db.doc('members/' + id).delete()));
    }
    if (change.settings) {
      const body = plain(data.settings || {});
      enqueue(() => db.doc('settings/main').set(body));
    }
    if (change.replaceAll) {
      const prev = change.replaceAll;
      if (data.settings) { const body = plain(data.settings); enqueue(() => db.doc('settings/main').set(body)); }
      const now = Date.now();
      prev.projects.filter(p => !data.projects.some(n => n.id === p.id))
        .forEach(p => enqueue(() => db.doc('projects/' + p.id).delete()));
      prev.members.filter(m => !data.members.some(n => n.id === m.id))
        .forEach(m => enqueue(() => db.doc('members/' + m.id).delete()));
      data.members.forEach((m, i) => enqueue(() => db.doc('members/' + m.id).set({ name: m.name, team: m.team, order: i })));
      data.projects.forEach((p, i) => { p.createdAt = p.createdAt || now + i; enqueue(() => db.doc('projects/' + p.id).set(projectBody(p))); });
    }
  }

  async function connect() {
    setSync('불러오는 중…', 'busy');
    try { db = await window.claude.use('db'); } catch (e) { db = null; }
    if (!db) {
      // 공유 DB 를 쓸 수 없는 보기: 이 브라우저에만 저장
      loading = false; data = load(); applySettings();
      setSync('이 브라우저에만 저장', '');
      render(); scrollToToday();
      return;
    }
    let gotM = false, gotP = false, first = true;
    const timer = setTimeout(() => { if (loading) setSync('데이터 서버에 연결할 수 없습니다', 'err'); }, 10000);
    const done = () => {
      if (!(gotM && gotP)) return;
      loading = false; clearTimeout(timer);
      if (!pending) setSync('팀 공유 · 실시간 저장됨', 'ok');
      render();
      if (first) { first = false; scrollToToday(); }
    };
    const fail = () => { clearTimeout(timer); loading = false; setSync('데이터를 불러오지 못했습니다', 'err'); render(); };
    db.collection('members').orderBy('order').onSnapshot(snap => {
      data.members = snap.docs.map(d => ({ id: d.id, ...plain(d.data()) }));
      if (!snap.metadata.fromCache) gotM = true;
      done();
    }, fail);
    // 설정은 별도 문서 하나 (없으면 기본값)
    db.doc('settings/main').onSnapshot(snap => {
      data.settings = snap.exists ? plain(snap.data()) : {};
      applySettings();
      if (!loading) render();
    }, () => {});
    db.collection('projects').orderBy('createdAt').onSnapshot(snap => {
      data.projects = normalize({ projects: snap.docs.map(d => ({ id: d.id, ...plain(d.data()) })) }).projects;
      if (!snap.metadata.fromCache) gotP = true;
      done();
    }, fail);
  }

  /* 시작 */
  applySettings();
  render();
  if (inArtifact) connect();
  else { setSync('이 브라우저에 저장', ''); scrollToToday(); }
})();
