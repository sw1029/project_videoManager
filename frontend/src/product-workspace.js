/** Product-first workspace for FRAME. UI only; existing API and state remain authoritative. */
let initialized = false;
let model;
const $ = selector => document.querySelector(selector);
const route = () => (location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'requirements');
const jump = target => { location.hash = '#/' + target; };

function button(label, className, handle) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = className;
  el.textContent = label;
  el.addEventListener('click', handle);
  return el;
}
function navLink(label, target, icon) {
  const el = button(`${icon}  ${label}`, 'product-nav-link', () => jump(target));
  el.dataset.productRoute = target;
  return el;
}
function mountShell() {
  const main = $('.workspace');
  if (!main || main.parentElement?.classList.contains('product-shell')) return;
  const shell = document.createElement('div');
  shell.className = 'product-shell';
  main.before(shell);
  const sidebar = document.createElement('aside');
  sidebar.className = 'product-sidebar';
  sidebar.setAttribute('aria-label', '주요 메뉴');
  const label = document.createElement('div');
  label.className = 'product-side-title';
  label.textContent = 'WORKSPACE';
  sidebar.append(label,
    navLink('새 영상 만들기', 'requirements', '✦'),
    navLink('내 프로젝트', 'projects', '▤'),
    navLink('생성 결과', 'generation', '▶'),
    navLink('검수·수정', 'review', '✎'));
  const secondary = document.createElement('div');
  secondary.className = 'product-side-secondary';
  secondary.textContent = '프로젝트를 열어 생성 결과를 확인하고, 필요한 경우에만 수정할 수 있습니다.';
  sidebar.append(secondary);
  shell.append(sidebar, main);
  mountAppearanceSettings(sidebar);
}
function mountCreation() {
  const page = $('#ux-page-requirements');
  const formSection = page?.querySelector(':scope > .panel-section');
  if (!formSection || $('.product-create-layout')) return;
  const layout = document.createElement('div');
  layout.className = 'product-create-layout';
  formSection.before(layout);
  layout.append(formSection);
  const aside = document.createElement('aside');
  aside.className = 'product-inspiration';
  aside.innerHTML = `<div class="product-hero-label">FROM IDEA TO VIDEO</div>
    <h2>아이디어를<br>영상으로 만드세요.</h2>
    <p>장면을 설명하면 FRAME이 요구사항을 정리하고 생성 과정을 연결합니다.</p>
    <div class="product-sequence"><span>01</span><div><strong>영상 설명하기</strong><small>자연어로 장면·대상·분위기를 작성</small></div></div>
    <div class="product-sequence"><span>02</span><div><strong>장면 구성 확인</strong><small>AI가 분석한 구조를 확인</small></div></div>
    <div class="product-sequence"><span>03</span><div><strong>생성하고 저장</strong><small>필요할 때만 검수·수정 작업으로 이동</small></div></div>`;
  layout.append(aside);
  const input = $('#prompt-input');
  if (input) input.placeholder = '예: 자연광이 비치는 카페에서 바리스타가 빨간 머그컵을 카메라에 보여준다. 두 번째 장면은 컵을 가까이 보여준다.';
  const create = $('#create-btn');
  if (create) create.textContent = '장면 분석하고 계속하기 →';
  const preset = $('#preset-select');
  if (preset) preset.closest('label')?.classList.add('product-preset-label');
  window.addEventListener('frame:presets-ready', chooseBlankPreset, {once:true});
  improveUploadPicker();
}
function mountGeneration() {
  const page = $('#ux-page-generation');
  if (!page || $('#product-video-result')) return;
  const banner = document.createElement('section');
  banner.id = 'product-video-result';
  banner.className = 'product-result-banner';
  banner.innerHTML = `<div class="product-result-copy"><span class="product-eyebrow">VIDEO STUDIO</span><h2>생성 결과</h2>
  <p id="product-result-description">프로젝트를 만들고 장면 구성을 확인하세요.</p>
  <p id="product-generation-error" class="product-error" hidden></p></div>
  <div class="product-result-actions"><button type="button" id="product-review-optional" class="product-btn-subtle" disabled>검수·수정하기 (선택)</button><a id="product-download" class="product-btn-primary" hidden download="FRAME-video.mp4">MP4 다운로드</a></div>`;
  page.prepend(banner);
  const monitor = document.createElement('section');
  monitor.id = 'product-generation-monitor';
  monitor.className = 'product-generation-monitor';
  monitor.hidden = true;
  monitor.setAttribute('aria-label', '영상 생성 작업 상태');
  monitor.innerHTML = `<div class="product-monitor-heading">
    <div><span id="product-monitor-state" class="product-monitor-state">대기 중</span>
      <h3>영상 생성 진행 상황</h3>
      <p id="product-monitor-detail">작업 정보를 불러오는 중입니다.</p></div>
    <button type="button" id="product-monitor-refresh" class="product-btn-subtle">상태 새로고침</button>
  </div>
  <div id="product-monitor-meter" class="product-monitor-meter" role="progressbar" aria-label="영상 생성 진행률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div id="product-monitor-fill"></div></div>
  <div class="product-monitor-foot"><span id="product-monitor-count"></span><span id="product-monitor-updated">서버에서 상태를 조회합니다</span></div>
  <ol id="product-monitor-stages" class="product-monitor-stages"></ol>`;
  banner.after(monitor);
  $('#product-monitor-refresh').addEventListener('click', async () => {
    const id = model?.state?.version?.version_id;
    if (!id || !model?.refreshVersion) return;
    const b = $('#product-monitor-refresh');
    b.disabled = true;
    try { await model.refreshVersion(id, {silent:true}); }
    catch (error) { model?.toast?.('상태 조회 실패: ' + error.message, 'error'); }
    finally { b.disabled = false; }
  });
  const review = $('#product-review-optional');
  review.textContent = '검수·수정';
  review.addEventListener('click', () => jump('review'));
  const originalNext = page.querySelector('.ux-page-actions');
  if (originalNext) originalNext.remove();
  const instruction = page.querySelector('.ux-page-instruction');
  if (instruction) instruction.remove();
  const versionHeading = page.querySelector(':scope > .panel-section > h2');
  if (versionHeading) versionHeading.textContent = '장면 구성';
  const cta = $('.ux-generate-cta h2');
  if (cta) cta.textContent = '장면을 확인하고 영상 생성';
  // The previous version banner is an internal debug detail, not a viewer action.
  $('#change-bar')?.setAttribute('aria-hidden', 'true');
}
function mountProjects() {
  const page = $('#ux-page-projects');
  if (!page || $('#product-projects-intro')) return;
  const heading = document.createElement('div');
  heading.id = 'product-projects-intro';
  heading.className = 'product-projects-header';
  heading.innerHTML = '<span class="product-eyebrow">MY WORK</span><h2>내 프로젝트</h2><p>진행 중인 영상을 이어서 만들거나, 완성된 영상을 확인하세요. 수정은 프로젝트를 연 뒤 선택할 수 있습니다.</p>';
  page.prepend(heading);
  const manager = page.querySelector('.ux-project-manager');
  manager?.classList.add('product-project-list');
}
function mountReview() {
  const page = $('#ux-page-review');
  if (!page || $('#product-review-intro')) return;
  const header = document.createElement('div');
  header.id = 'product-review-intro';
  header.className = 'product-review-intro';
  header.innerHTML = '<span class="product-eyebrow">OPTIONAL EDITING</span><h2>필요한 장면만 수정하세요</h2><p>검수가 필요하거나 결과가 마음에 들지 않을 때만 수정 작업을 진행합니다. 원본 버전은 그대로 유지됩니다.</p>';
  page.prepend(header);
  const timeline = page.querySelector(':scope > .timeline-card') || page.querySelector('.timeline-card');
  const editor = page.querySelector(':scope > .edit-panel') || page.querySelector('#edit');
  if (timeline && editor) { editor.before(timeline); timeline.classList.add('product-timeline-before-edit'); }
  mountInlineEditFields(page);
  const actions = page.querySelector('.ux-page-actions');
  actions?.replaceChildren(button('← 영상 결과로 돌아가기', 'product-btn-subtle', () => jump('generation')));
}
function mount() {
  if (initialized) return;
  initialized = true;
  mountShell();
  mountCreation();
  mountGeneration();
  mountProjects();
  mountReview();
  // Product navigation replaces the mandatory four-step wizard.
  const topTitle = $('#ux-stage-title');
  if (topTitle) topTitle.textContent = '새 영상 만들기';
  window.addEventListener('hashchange', updateProductWorkspace);
}
export function setupProductWorkspace(components) {
  model = components;
  mount();
  updateProductWorkspace();
}
export function updateProductWorkspace() {
  if (!initialized) return;
  const current = route();
  document.querySelectorAll('[data-product-route]').forEach(el => {
    const active = el.dataset.productRoute === current;
    el.classList.toggle('is-active', active);
    if (active) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
  });
  const v = model?.state?.version;
  const message = $('#product-result-description');
  const error = $('#product-generation-error');
  const download = $('#product-download');
  const review = $('#product-review-optional');
  renderGenerationMonitor(v);
  if (review) review.disabled = !v || !['COMPLETED','FAILED'].includes(v.state);
  updateCustomPredicateState();
  if (message) {
    const descriptions = {
      STRUCTURING:'요구사항을 분석하고 있습니다.',
      DRAFT:'장면 구성을 확인한 다음 영상 생성을 시작하세요.',
      QUEUED:'생성 요청을 접수했습니다. 순서를 기다리고 있습니다.',
      PROCESSING:'영상 생성 및 후속 처리가 진행 중입니다.',
      COMPLETED:'생성이 완료되었습니다. 결과를 저장하거나 필요한 경우에만 수정하세요.',
      FAILED:'생성이 완료되지 않았습니다. 아래 실패 사유를 확인하세요.'
    };
    message.textContent = v ? descriptions[v.state] || '프로젝트 상태를 확인하세요.' : '새 영상 만들기에서 요구사항을 입력하거나 내 프로젝트에서 작업을 선택하세요.';
  }
  if (error) {
    error.hidden = v?.state !== 'FAILED';
    error.textContent = v?.state === 'FAILED' ? `${v.error_code || '생성 실패'}: ${v.error_message || '상세 원인이 제공되지 않았습니다.'}` : '';
  }
  if (download) {
    const isVideo = v?.state === 'COMPLETED' && v.video_url && String(v.video_media_type || '').startsWith('video/');
    download.hidden = !isVideo;
    if (isVideo) download.href = v.video_url;
    else download.removeAttribute('href');
  }
}


// Server-reported status is authoritative. Never pretend that a timer is generation progress.
function renderGenerationMonitor(v) {
  const root = $('#product-generation-monitor');
  if (!root) return;
  const hasRequest = !!v && ['QUEUED','PROCESSING','COMPLETED','FAILED'].includes(v.state);
  root.hidden = !hasRequest;
  if (!hasRequest) return;

  const names = {
    QUEUED: '작업 대기', PROCESSING: '생성 중', COMPLETED: '생성 완료', FAILED: '생성 실패'
  };
  const stageNames = {
    generate: '장면 영상 생성', assemble: '장면 연결',
    track: '객체 추적', check: '품질 검수', checks: '품질 검수',
    generation: '영상 생성', tracking: '객체 추적', assembly: '영상 조립'
  };
  const progress = v.progress || {};
  const stages = Array.isArray(progress.stages) ? progress.stages : [];
  const current = stages.find(s => s.status === 'PROCESSING' || s.status === 'IN_PROGRESS')
    || stages.find(s => s.status === 'FAILED')
    || stages.find(s => s.status === 'QUEUED')
    || stages[stages.length - 1];
  const total = Number(current?.total);
  const done = Number(current?.done);
  const hasCounts = Number.isFinite(total) && total > 0 && Number.isFinite(done);
  const percentage = hasCounts ? Math.max(0, Math.min(100, Math.round(done / total * 100)))
    : (v.state === 'COMPLETED' ? 100 : null);
  const stateLabel = $('#product-monitor-state');
  stateLabel.textContent = names[v.state] || v.state;
  stateLabel.dataset.state = v.state;
  const stage = progress.stage || current?.stage;
  const stageLabel = stageNames[stage] || stage || '영상 처리';
  const scene = current?.current ? ' · ' + current.current : '';
  const elapsed = Number.isFinite(Number(progress.elapsed_ms)) && progress.elapsed_ms != null
    ? ' · 경과 ' + Math.round(Number(progress.elapsed_ms) / 1000) + '초' : '';
  $('#product-monitor-detail').textContent =
    v.state === 'FAILED' ? '생성 작업이 실패했습니다. 위쪽의 오류 메시지를 확인하세요.'
    : v.state === 'COMPLETED' ? '모든 서버 작업이 완료됐습니다.'
    : stageLabel + scene + elapsed;
  const meter = $('#product-monitor-meter');
  meter.hidden = percentage === null || v.state === 'FAILED';
  meter.setAttribute('aria-valuenow', String(percentage ?? 0));
  $('#product-monitor-fill').style.width = (percentage ?? 0) + '%';
  $('#product-monitor-count').textContent = hasCounts
    ? `${Math.max(0, done)} / ${total}개 처리`
    : v.state === 'QUEUED' ? '서버 작업 대기 중'
    : v.state === 'COMPLETED' ? '완료'
    : '서버에서 세부 진행률을 제공하지 않습니다';
  $('#product-monitor-updated').textContent =
    ['QUEUED','PROCESSING'].includes(v.state) ? '약 2.5초마다 자동으로 상태 확인' : '서버 최종 상태';
  const list = $('#product-monitor-stages');
  list.replaceChildren();
  stages.forEach(s => {
    const li = document.createElement('li');
    const title = document.createElement('strong');
    title.textContent = stageNames[s.stage] || s.stage || '작업';
    const status = document.createElement('span');
    const states = {DONE:'완료',COMPLETED:'완료',PROCESSING:'진행 중',IN_PROGRESS:'진행 중',FAILED:'실패',QUEUED:'대기',PENDING:'대기'};
    status.textContent = states[s.status] || s.status || '대기';
    const n = Number(s.total), d = Number(s.done);
    if (Number.isFinite(n) && n > 0 && Number.isFinite(d)) status.textContent += ` · ${d}/${n}`;
    li.append(title,status);
    list.append(li);
  });
}

// UI appearance is local-only. No backend setting or video output is affected.
const APPEARANCE_KEY = 'frame-workspace-appearance-v2';
const THEMES = [
  ['default', 'FRAME 그린'],
  ['dark', '다크'],
  ['sand', '라이트 베이지']
];
function mountAppearanceSettings(sidebar) {
  if (sidebar.querySelector('#product-appearance')) return;
  const detail = document.createElement('details');
  detail.id = 'product-appearance';
  detail.className = 'product-appearance';
  detail.innerHTML = '<summary>◐　화면 테마</summary><p>화면 색상만 바뀌며 생성 영상에는 적용되지 않습니다.</p><div class="product-appearance-options" role="group" aria-label="화면 테마 선택"></div>';
  const wrap = detail.querySelector('.product-appearance-options');
  THEMES.forEach(([value, label]) => {
    const control = button(label, 'product-appearance-choice', () => setAppearance(value));
    control.dataset.appearance = value;
    wrap.append(control);
  });
  sidebar.append(detail);
  let saved = 'default';
  try { saved = localStorage.getItem(APPEARANCE_KEY) || 'default'; } catch (_) { /* no storage */ }
  setAppearance(THEMES.some(([k]) => k === saved) ? saved : 'default');
}
function setAppearance(value) {
  document.documentElement.dataset.productAppearance = value;
  try { localStorage.setItem(APPEARANCE_KEY, value); } catch (_) { /* no storage */ }
  document.querySelectorAll('[data-appearance]').forEach(b => {
    b.classList.toggle('is-selected', b.dataset.appearance === value);
    b.setAttribute('aria-pressed', String(b.dataset.appearance === value));
  });
}
// v3: a blank, user-authored brief is the default. Demo presets remain opt-in.
function chooseBlankPreset() {
  const preset = $('#preset-select');
  if (preset && !Array.from(preset.options).some(o => o.value === '')) {
    preset.add(new Option('직접 작성', ''), 0);
  }
  if (preset) {
    const custom = Array.from(preset.options).find(o => o.value === '');
    if (custom) custom.textContent = '직접 작성 (기본)';
    preset.value = '';
  }
  for (const id of ['title-input','prompt-input']) {
    const field = $('#'+id);
    if (field) field.value = '';
  }
}

// A native input stays in the DOM for accessibility; the visible control is a file drop-like picker.
function improveUploadPicker() {
  const input = $('#ux-video-upload');
  if (!input || $('#product-upload-picker')) return;
  const label = input.closest('label');
  if (!label) return;
  label.classList.add('product-upload-label');
  const box = document.createElement('span');
  box.id = 'product-upload-picker';
  box.className = 'product-upload-picker';
  box.innerHTML = '<span class="product-upload-icon" aria-hidden="true">↑</span><span class="product-upload-copy"><strong>영상 파일 선택하기</strong><small>파일을 선택하면 이름이 표시됩니다 · MP4, MOV 등</small></span><span class="product-upload-chip">찾아보기</span>';
  input.after(box);
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    box.querySelector('strong').textContent = file ? file.name : '영상 파일 선택하기';
    box.querySelector('small').textContent = file ? `${(file.size / 1048576).toFixed(1)} MB · 선택 완료` : '파일을 선택하면 이름이 표시됩니다 · MP4, MOV 등';
  });
}

let customPredicateSelected = false;
function mountInlineEditFields(page) {
  const edit = page.querySelector('#edit');
  const request = edit?.querySelector('.edit-col.request');
  const select = $('#predicate-select');
  if (!request || !select || $('#product-custom-predicate')) return;
  const custom = document.createElement('label');
  custom.className = 'product-custom-predicate';
  custom.htmlFor = 'product-custom-predicate';
  custom.textContent = '직접 입력할 속성';
  const input = document.createElement('input');
  input.id = 'product-custom-predicate';
  input.placeholder = '예: material, lighting, hairstyle';
  input.maxLength = 100;
  input.autocomplete = 'off';
  custom.append(input);
  select.closest('label')?.after(custom);
  select.addEventListener('change', () => {
    customPredicateSelected = select.value === '__custom__';
    custom.hidden = !customPredicateSelected;
    if (customPredicateSelected) input.focus();
  });
  custom.hidden = true;
  const theme = document.createElement('label');
  theme.className = 'product-edit-theme';
  theme.textContent = '영상 전체 분위기 (향후 지원)';
  const themeSelect = document.createElement('select');
  themeSelect.id = 'product-edit-theme';
  for (const [value, label] of [
    ['keep','현재 영상 유지'], ['cinematic','시네마틱'], ['warm','따뜻한 감성'],
    ['minimal','미니멀'], ['retro','레트로'], ['custom','직접 지정']
  ]) themeSelect.add(new Option(label, value));
  theme.append(themeSelect);
  const note = document.createElement('small');
  note.className = 'product-edit-theme-note';
  note.textContent = '영상 테마 변경은 준비 중인 기능입니다. 선택 내용은 이 브라우저에만 보관되며 수정 영상에는 아직 적용되지 않습니다.';
  request.append(theme, note);
  const updateThemeKey = () => 'frame-edit-theme-v3:' + (model?.state?.version?.version_id || 'draft');
  themeSelect.addEventListener('change', () => {
    try { localStorage.setItem(updateThemeKey(), themeSelect.value); } catch (_) {/* storage unavailable */}
  });
  const memo = $('#request-text');
  if (memo) {
    memo.placeholder = '예: 컵을 들 때 손동작을 자연스럽게, 화면 전체는 조금 더 따뜻한 느낌으로';
    memo.parentElement?.querySelector('.field-label[for="request-text"]')?.replaceChildren('추가 수정 요청 (메모)');
  }
  request.querySelectorAll('.field-note').forEach(e => {
    e.textContent = '객체의 속성·새 값은 실제 수정 요청에 포함됩니다. 추가 요청 메모는 함께 기록되지만 영상 반영은 보장되지 않습니다.';
  });
}
function updateCustomPredicateState() {
  const select = $('#predicate-select');
  const custom = $('#product-custom-predicate');
  if (!select || !custom) return;
  if (!select.querySelector('option[value="__custom__"]')) select.add(new Option('직접 입력…', '__custom__'));
  if (customPredicateSelected) select.value = '__custom__';
  custom.closest('label').hidden = !customPredicateSelected;
  const theme = $('#product-edit-theme');
  if (theme) {
    const key = 'frame-edit-theme-v3:' + (model?.state?.version?.version_id || 'draft');
    if (theme.dataset.key !== key) {
      theme.dataset.key = key;
      try { theme.value = localStorage.getItem(key) || 'keep'; } catch (_) { theme.value = 'keep'; }
    }
  }
}
