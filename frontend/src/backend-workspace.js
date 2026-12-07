/** FRAME backend-driven creator controls. Server responses are authoritative. */
const $ = q => document.querySelector(q);
const el = (tag, cls, text) => {const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
const esc = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let ctx, activeVersion='', refreshToken=0, lastPlan=null, naturalPlan=null, uploadedRefs=[];
let trackRecords=[], overlayVideo=null, overlayListener=null, previousState='';
let naturalPlanSequence=0;
const api = (method,path,body) => ctx.api(method,path,body);
const projectId = () => ctx?.state?.version?.project_id || ctx?.state?.project?.project_id;
const versionId = () => ctx?.state?.version?.version_id;
const canEditDraft = () => ctx?.state?.version?.state === 'DRAFT';
const note=(host,message)=>{if(host)host.textContent=message;};
const fmtMoney=n=> n==null ? '정보 없음' : '$'+Number(n).toFixed(3);
function section(title,intro,cls='') {const n=el('section','integration-panel '+cls);n.innerHTML='<h3>'+esc(title)+'</h3><p>'+esc(intro)+'</p>';return n;}
function button(label,cb) {const b=el('button','integration-button',label);b.type='button';b.addEventListener('click',cb);return b;}
function item(label,value){const d=el('div','integration-detail');d.append(el('strong','',label),el('span','',value??'—'));return d;}
async function notifyError(prefix,error){ctx.toast(prefix+': '+(error?.message||String(error)),'error');}
function insertPanels(){
  const page=$('#ux-page-requirements');
  if(page&&!$('#integration-references')) {
    const panel=section('영상 기준 이미지','인물·소품의 외형을 유지하기 위한 PNG/JPEG/WebP 이미지를 첨부할 수 있습니다. 각 이미지의 대상 객체 키는 영상 설명과 동일하게 입력하세요.','integration-references');
    panel.id='integration-references';
    panel.innerHTML += '<label>기준 이미지 (최대 10MB/파일)<input id="integration-ref-files" type="file" accept="image/png,image/jpeg,image/webp" multiple></label><label>적용할 객체 키 (생략하면 전체 장면)<input id="integration-ref-entity" placeholder="예: barista 또는 cup"></label><p id="integration-ref-info">영상을 만들 때 업로드한 이미지가 함께 전달됩니다.</p>';
    const form=$('#create-form');form?.append(panel);
    const ir=section('구조화 데이터로 시작하기','자연어 대신 JSON 형식의 장면·객체 데이터를 직접 입력할 수 있습니다.','integration-ir-create');
    ir.innerHTML+='<details><summary>IR JSON 직접 입력 (고급)</summary><textarea id="integration-ir-input" rows="7" spellcheck="false" placeholder=\'{ "schema_version": 1, "entities": [], "scenes": [] }\'></textarea><p>값이 있으면 자연어 대신 JSON을 사용합니다. 서버에서 조건 검증·보정을 수행합니다.</p></details>';
    form?.append(ir);
    const irInput=$('#integration-ir-input'),prompt=$('#prompt-input');
    irInput?.addEventListener('input',()=>{if(prompt)prompt.required=!irInput.value.trim();});
  }
  const generation=$('#ux-page-generation');
  if(generation&&!$('#integration-draft')) {
    const p=section('장면 구성 직접 수정','영상 생성 전(DRAFT)에 장면 설명·객체·속성을 JSON으로 수정할 수 있습니다. 생성 후에는 새로운 수정 버전을 만드세요.','integration-draft');
    p.id='integration-draft';p.innerHTML+='<details><summary>구조화 결과 편집</summary><textarea id="integration-draft-text" rows="9" spellcheck="false"></textarea><div class="integration-actions"><button type="button" id="integration-draft-save">변경 내용 저장</button></div><small id="integration-draft-info"></small></details>';
    generation.append(p);
    $('#integration-draft-save')?.addEventListener('click',async()=>{
      const id=versionId();if(!id||!canEditDraft()){ctx.toast('생성 준비 상태(DRAFT)에서만 편집할 수 있습니다.','error');return;}
      try{const body=JSON.parse($('#integration-draft-text').value);const data=await api('PUT','/api/versions/'+encodeURIComponent(id)+'/ir',body);await ctx.refreshVersion(id,{silent:true});note($('#integration-draft-info'),'저장 완료. 서버 보정: '+((data.repair_notes||[]).join('; ')||'없음'));ctx.toast('구조화 결과를 저장했습니다.');}catch(e){notifyError('IR 저장 실패',e);}
    });
  }
  const projects=$('#ux-page-projects');
  if(projects&&!$('#integration-dashboard')) {
    const p=section('버전 이력','이 프로젝트의 원본·수정 버전을 선택해 열 수 있습니다.','integration-dashboard');p.id='integration-dashboard';
    p.innerHTML+='<div id="integration-versions">프로젝트를 선택하면 버전 이력이 표시됩니다.</div>';
    projects.append(p);
    p.addEventListener('click',e=>{const b=e.target.closest('[data-open-version]');if(!b)return;ctx.openVersion(b.dataset.openVersion).then(()=>{location.hash='#/generation';}).catch(err=>notifyError('버전 열기 실패',err));});
  }
  const review=$('#ux-page-review');
  if(review&&!$('#integration-edit-tools')) {
    const panel=section('수정 전 확인','실제 수정에 들어가기 전에 영향 장면·편집 방식·비용을 확인합니다.','integration-edit-tools');
    panel.id='integration-edit-tools';panel.innerHTML+='<div class="integration-actions"><button type="button" id="integration-plan-refresh">상세 수정 계획 보기</button></div><div id="integration-plan-output" aria-live="polite">먼저 수정할 객체와 속성을 지정하세요.</div>';
    const editor=$('#edit');if(editor)editor.after(panel);else review.append(panel);
    $('#integration-plan-refresh')?.addEventListener('click',()=>previewPlan());
    const natural=section('자연어로 수정 조건 해석','문장으로 작성한 변경 사항을 백엔드가 구조화하도록 요청할 수 있습니다. 결과를 확인한 뒤 적용합니다.','integration-nlp');
    natural.id='integration-nlp';
    natural.innerHTML+='<label>수정 요청<textarea id="integration-natural-text" rows="3" placeholder="예: 컵 색상을 파란색으로 바꾸고 배경은 그대로 유지해줘"></textarea></label><div class="integration-actions"><button id="integration-natural-plan" type="button">요청 해석하기</button><button id="integration-natural-apply" type="button" disabled>확인 후 수정 버전 만들기</button></div><div id="integration-natural-result"></div>';
    panel.after(natural);
    $('#integration-natural-plan').addEventListener('click',interpretNatural);
    $('#integration-natural-apply').addEventListener('click',applyNatural);
    const scene=section('장면 전체 조건 수정','특정 객체가 아닌 장면의 장소·조명·분위기·카메라 조건을 변경할 수 있습니다.','integration-scene-edit');
    scene.id='integration-scene-edit';
    scene.innerHTML+='<label>장면 속성<select id="integration-scene-predicate"><option value="lighting">조명 (lighting)</option><option value="mood">분위기 (mood)</option><option value="location">장소 (location)</option><option value="camera">카메라 (camera)</option><option value="style">스타일 (style)</option></select></label><label>변경할 값<input id="integration-scene-value" maxlength="300" placeholder="예: warm evening light"></label><label><input type="checkbox" id="integration-scene-all" checked> 모든 등장 장면에 적용</label><div class="integration-actions"><button id="integration-scene-plan" type="button">변경 계획 확인</button><button id="integration-scene-apply" type="button">장면 조건 수정</button></div><small>장면 범위를 제한하면 기존 수정 패널에서 고른 장면에만 적용합니다.</small>';
    natural.after(scene);
    $('#integration-scene-plan').addEventListener('click',()=>sceneEdit(false));
    $('#integration-scene-apply').addEventListener('click',()=>sceneEdit(true));
    const repair=section('실패한 요구조건 다시 맞추기','선택한 객체의 현재 요구조건은 바꾸지 않고, 조건을 어긴 장면만 다시 생성·검수합니다.','integration-repair');
    repair.id='integration-repair';
    repair.innerHTML+='<div class="integration-actions"><button id="integration-repair-plan" type="button">재검수 계획 확인</button><button id="integration-repair-run" type="button">재수정 버전 만들기</button></div><small>사용 중인 영상 생성·검수 모델에 따라 결과가 달라질 수 있습니다.</small>';
    scene.after(repair);
    $('#integration-repair-plan').addEventListener('click',()=>repairCondition(false));
    $('#integration-repair-run').addEventListener('click',()=>repairCondition(true));
    const comparison=section('장면별 원본·수정 비교','어떤 장면을 재사용했고 새로 만들었는지 비교합니다.','integration-comparison');
    comparison.id='integration-comparison';comparison.innerHTML+='<div id="integration-comparison-data">수정 버전을 열면 비교 결과가 표시됩니다.</div>';
    repair.after(comparison);
    const track=section('영상 위 객체 위치','실제 추적 박스가 있을 경우 재생 중 선택된 객체의 위치를 표시합니다.','integration-track');
    track.id='integration-track';track.innerHTML+='<small id="integration-track-help">추적 결과 조회 전</small>';comparison.after(track);
  }
  const props=$('#predicate-select');
  if(props) api('GET','/api/vocabulary/predicates').then(data=>{
    const out=$('#integration-vocab');if(out)out.remove();
    const hints=el('small','integration-vocab');hints.id='integration-vocab';
    const v=data?.predicates||data?.items||[];
    hints.textContent='서버 속성 사전: '+(Array.isArray(v)?v.length:0)+'개 · 목록에 없으면 직접 입력을 사용하세요.';
    props.closest('label')?.append(hints);
    if(Array.isArray(v)){
      let choices=$('#integration-predicate-choices');
      if(!choices){choices=el('datalist');choices.id='integration-predicate-choices';document.body.append(choices);}
      choices.replaceChildren();
      for(const p of v){const opt=el('option');opt.value=p.name;opt.label=p.name+' · '+(p.description||p.value_kind||'');choices.append(opt);}
      const custom=$('#product-custom-predicate');if(custom)custom.setAttribute('list','integration-predicate-choices');
      const scene=$('#integration-scene-predicate');
      if(scene){
        const names=new Set(Array.from(scene.options).map(o=>o.value));
        for(const p of v){if(names.has(p.name))continue;const opt=el('option','',p.name+' · '+(p.description||p.value_kind||''));opt.value=p.name;scene.append(opt);}
      }
    }
  }).catch(()=>{});
}
export async function uploadReferences(){
  const picker=$('#integration-ref-files'),files=Array.from(picker?.files||[]);
  if(!files.length)return [];
  const entityKey=$('#integration-ref-entity')?.value.trim()||null;
  const refs=[];
  for(const file of files){
    if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('PNG, JPEG, WebP 이미지만 업로드할 수 있습니다.');
    if(file.size>10*1024*1024)throw new Error(file.name+': 기준 이미지의 크기가 10MB를 초과했습니다.');
    const fd=new FormData();fd.append('file',file);
    const res=await fetch('/api/reference-images',{method:'POST',body:fd});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw new Error(data.error_message||data.detail?.message||file.name+' 업로드 실패 (HTTP '+res.status+')');
    refs.push({image_uri:data.image_uri,entity_key:entityKey});
  }
  note($('#integration-ref-info'),refs.length+'개 이미지가 서버에 업로드됐습니다.');
  uploadedRefs=refs;
  return refs;
}
export function creationIR(){const raw=$('#integration-ir-input')?.value.trim();if(!raw)return null;try{return JSON.parse(raw);}catch{throw new Error('IR JSON 형식이 올바르지 않습니다.');}}
export function initBackendWorkspace(components){
  ctx=components;insertPanels();syncBackendWorkspace();
}
export function syncBackendWorkspace(){
  if(!ctx)return;
  const v=ctx.state.version,vid=v?.version_id||'';
  const draft=$('#integration-draft'), editor=$('#integration-draft-text'), save=$('#integration-draft-save');
  if(draft)draft.hidden=!v;
  if(save)save.disabled=!canEditDraft();
  if(vid!==activeVersion){
    activeVersion=vid;lastPlan=null;naturalPlan=null;trackRecords=[];
    naturalPlanSequence++;
    const naturalApply=$('#integration-natural-apply');if(naturalApply)naturalApply.disabled=true;
    note($('#integration-natural-result'),'');
    note($('#integration-plan-output'),'먼저 수정할 객체와 속성을 지정하세요.');
    if(editor)editor.value=v?.ir?JSON.stringify({schema_version:v.ir.schema_version||1,
      entities:(v.ir.entities||[]).map(e=>({entity_key:e.entity_key,kind:e.kind,description:e.description,display_name:e.display_name})),
      scenes:(v.ir.scenes||[]).map(s=>({scene_key:s.scene_key,planned_start_ms:s.planned_start_ms,planned_end_ms:s.planned_end_ms,description:s.description,entity_keys:s.entity_keys,requirements:(s.requirements||[]).map(r=>({entity_key:r.entity_key,related_entity_key:r.related_entity_key,predicate:r.predicate,expected_value:r.expected_value}))}))
    },null,2):'';
    previousState=v?.state||'';
    loadVersionData(vid,projectId());
  }else if(vid && previousState!==v.state){
    previousState=v.state;
    if(['COMPLETED','FAILED'].includes(v.state))loadVersionData(vid,projectId());
  }
  renderClipProduction(v);
  updateTrackingOverlay();
}
async function loadVersionData(id,pid){
  const token=++refreshToken;if(!id)return;
  if(pid) api('GET','/api/projects/'+encodeURIComponent(pid)+'/dashboard').then(d=>{if(token===refreshToken)showDashboard(d);}).catch(e=>note($('#integration-versions'),'버전 이력 조회 실패: '+e.message));
  if(ctx.state.version?.parent_version_id)api('GET','/api/versions/'+encodeURIComponent(id)+'/comparison').then(d=>{if(token===refreshToken)showComparison(d);}).catch(e=>note($('#integration-comparison-data'),'비교 결과 조회 실패: '+e.message));
  else note($('#integration-comparison-data'),'원본 버전입니다. 수정 버전을 선택하면 장면별 비교가 표시됩니다.');
  api('GET','/api/versions/'+encodeURIComponent(id)+'/tracks').then(d=>{if(token===refreshToken){trackRecords=Array.isArray(d.records)?d.records:[];note($('#integration-track-help'),trackRecords.length?'추적 데이터 '+trackRecords.length+'개 · 영상 재생 시 선택 객체 표시':'객체 위치 추적 결과가 없습니다.');updateTrackingOverlay();}}).catch(e=>note($('#integration-track-help'),'추적 정보 없음: '+e.message));
}
function showDashboard(data){
  const host=$('#integration-versions');if(!host||!data)return;
  host.replaceChildren();
  const summary=el('p','',`총 ${data.summary?.version_count??data.versions?.length??0}개 버전 · 최신 완료: ${data.summary?.latest_completed_version_id||'없음'}`);host.append(summary);
  for(const v of data.versions||[]){
    const row=el('button','integration-version');
    row.type='button';row.dataset.openVersion=v.version_id;
    row.append(el('span','',('↳ ').repeat(Math.min(4,v.depth||0))+(v.depth?'수정 버전':'원본')+' · '+v.state),
      el('small','',v.version_id+' · 변경 장면 '+(v.changed_scene_count??'—')+'개'));
    if(v.version_id===versionId())row.classList.add('current');
    host.append(row);
  }
}
function showComparison(data){
  const host=$('#integration-comparison-data');if(!host)return;host.replaceChildren();
  if(!data?.scenes?.length){host.textContent='비교할 장면이 없습니다.';return;}
  host.append(el('p','',`원본 대비 변경 장면 ${data.summary?.changed_scene_keys?.length??0}개 · 재사용/재생성 상태를 확인하세요.`));
  for(const s of data.scenes){
    const card=el('article','integration-scene-card');
    card.append(el('strong','',s.scene_key+' · '+({REUSED:'기존 클립 재사용',REGENERATED:'수정/재생성',ADDED:'새 장면',REMOVED:'삭제된 장면',UNAVAILABLE:'영상 미생성'}[s.status]||s.status)));
    const changed=(s.requirements||[]).filter(r=>r.change!=='UNCHANGED');
    if(changed.length)card.append(el('p','',changed.map(r=>(r.entity_key||'장면')+'.'+r.predicate+': '+(r.before_value??'—')+' → '+(r.after_value??'—')).join(' | ')));
    const media=el('div','integration-clips');
    for(const [label,side] of [['수정 전',s.before],['수정 후',s.after]]){
      if(side?.clip_url&&String(side.clip_media_type||'').startsWith('video/')){
        const wrapper=el('div','integration-clip');wrapper.append(el('small','',label));
        const video=el('video');video.controls=true;video.preload='none';video.src=side.clip_url;wrapper.append(video);media.append(wrapper);
      }
    }
    card.append(media);host.append(card);
  }
}
function renderClipProduction(v){
  const host=$('#integration-production');const generation=$('#ux-page-generation');
  if(!generation)return;
  let box=host;
  if(!box){box=section('장면별 생성 방식','실제 서버 기록입니다. EDITED는 부모 클립 편집, GENERATED는 새 생성입니다.','integration-production');box.id='integration-production';generation.append(box);}
  box.hidden=!(v?.ir?.scenes?.length);
  box.querySelectorAll('.integration-scene-card').forEach(e=>e.remove());
  for(const s of v?.ir?.scenes||[]){
    const p=s.clip_production;if(!p)continue;
    const c=el('div','integration-scene-card');
    c.append(el('strong','',s.scene_key+' · '+(p.method==='EDITED'?'부모 클립 편집':'새 영상 생성')+' · '+(p.model||'모델 미기록')));
    if(p.edit_fallback_reason)c.append(el('p','integration-error','편집 실패 후 재생성: '+p.edit_fallback_reason));
    if(p.provisional)c.append(el('small','','임시 재생성 결과 · 재편집 가능성 확인 필요'));
    if(p.cost_usd!=null)c.append(el('small','','기록된 비용: '+fmtMoney(p.cost_usd)));
    box.append(c);
  }
}
async function previewPlan(body){
  const id=versionId();if(!id){ctx.toast('먼저 프로젝트를 여세요.','error');return null;}
  try {
    const request=body||ctx.revisionRequest();
    const data=await api('POST','/api/versions/'+encodeURIComponent(id)+'/revision-plans',request);
    lastPlan=data;showPlan(data);return data;
  }catch(e){note($('#integration-plan-output'),'계획 조회 실패: '+e.message);notifyError('수정 계획 확인 실패',e);return null;}
}
export function showPlan(data){
  const host=$('#integration-plan-output');if(!host||!data)return;host.replaceChildren();
  const e=data.estimate||{};
  host.append(item('수정 장면',e.regenerated_scene_count??data.target_scene_keys?.length??0),
    item('재사용 장면',e.reused_scene_count??0),item('부모 영상 편집 예정',e.edit_scene_count??0),
    item('예상 추가 비용',fmtMoney(e.cost_usd)),
    item('예상 처리 시간',e.seconds==null?'정보 없음':Math.round(e.seconds)+'초'));
  if(data.notes)host.append(el('p','',data.notes));
  for(const s of data.scenes||[]){
    const row=el('article','integration-scene-card');
    const p=s.production;
    row.append(el('strong','',s.scene_key+' · '+(!s.will_regenerate?'기존 장면 재사용':p?.method==='EDIT'?'원본 클립 편집 예정':'새 영상 생성 예정')));
    if(p?.edit_unavailable_reason)row.append(el('small','integration-error','편집 불가: '+p.edit_unavailable_reason));
    if(p?.model)row.append(el('small','',p.model));
    host.append(row);
  }
}
async function interpretNatural(){
  const request_text=$('#integration-natural-text')?.value.trim();if(!request_text)return ctx.toast('수정 내용을 입력하세요.','error');
  const id=versionId();if(!id)return ctx.toast('프로젝트를 먼저 여세요.','error');
  $('#integration-natural-apply').disabled=true;naturalPlan=null;
  const requestSequence=++naturalPlanSequence;
  const isCurrentRequest=()=>requestSequence===naturalPlanSequence && id===versionId();
  try{
    const options={request_text,entity_key:ctx.state.selectedEntity||null,scope:ctx.state.scope,scene_keys:ctx.state.scope==='SCENES'?[ctx.state.selectedScene]:[],keep:ctx.revisionRequestKeep?.()||[]};
    const plan=await api('POST','/api/versions/'+encodeURIComponent(id)+'/revision-plans',options);
    if(!isCurrentRequest())return;
    naturalPlan=plan;showPlan(plan);
    note($('#integration-natural-result'),`해석 결과: ${plan.revision_request?.entity_key||'장면'}.${plan.revision_request?.predicate||'?'} → ${plan.revision_request?.new_value||'?'} · 수정 장면 ${(plan.target_scene_keys||[]).join(', ')}`);
    $('#integration-natural-apply').disabled=!plan.revision_request;
  }catch(e){
    if(!isCurrentRequest())return;
    notifyError('자연어 요청 해석 실패',e);note($('#integration-natural-result'),e.message);
  }
}
async function applyNatural(){
  const plan=naturalPlan;
  if(!plan?.revision_request || plan.version_id!==versionId())return;
  if(!confirm('표시된 조건으로 새 수정 버전을 생성하겠습니까?'))return;
  await executeRevision(plan.revision_request,plan.version_id);
}
async function sceneEdit(apply){
  const val=$('#integration-scene-value')?.value.trim(),predicate=$('#integration-scene-predicate')?.value;
  if(!val||!predicate)return ctx.toast('장면 속성과 변경할 값을 입력하세요.','error');
  const all=$('#integration-scene-all').checked;
  const body={entity_key:null,predicate,new_value:val,scope:all?'ALL_APPEARANCES':'SCENES',scene_keys:all?[]:[ctx.state.selectedScene],keep:ctx.revisionRequestKeep?.()||[]};
  if(!apply)await previewPlan(body);else await executeRevision(body);
}
async function repairCondition(apply){
  const v=ctx?.state?.version,entity=ctx?.state?.selectedEntity;
  if(!v||!entity)return ctx.toast('재검수할 프로젝트와 객체를 먼저 선택하세요.','error');
  const select=$('#predicate-select');
  const predicate=select?.value==='__custom__' ? $('#product-custom-predicate')?.value.trim() : select?.value;
  const scenes=v.ir?.scenes||[];
  const selected=scenes.find(x=>x.scene_key===ctx.state.selectedScene);
  const match=(selected?.requirements||[]).find(r=>r.entity_key===entity&&r.predicate===predicate)
    ||scenes.flatMap(x=>x.requirements||[]).find(r=>r.entity_key===entity&&r.predicate===predicate);
  if(!match)return ctx.toast('기존 요구조건이 있는 속성만 재검수할 수 있습니다.','error');
  const body={entity_key:entity,predicate,new_value:match.expected_value,kind:'REPAIR',
    scope:ctx.state.scope,scene_keys:ctx.state.scope==='SCENES'?[ctx.state.selectedScene]:[],
    keep:ctx.revisionRequestKeep?.()||[]};
  if(!apply)await previewPlan(body);else await executeRevision(body);
}
async function executeRevision(body,id=versionId()){
  if(!id || id!==versionId())return;
  try{
    const result=await api('POST','/api/versions/'+encodeURIComponent(id)+'/revisions',body);
    await ctx.openVersion(result.version_id);location.hash='#/generation';
    ctx.toast('수정 버전이 만들어졌습니다. 영상 생성 버튼으로 수정 영상을 생성하세요.');
  }catch(e){notifyError('수정 버전 생성 실패',e);}
}
function updateTrackingOverlay(){
  const review=$('#ux-page-review'),videos=review?.querySelectorAll('#video-grid video'),viewer=videos?.[videos.length-1]||null;
  if(overlayVideo&&overlayVideo!==viewer&&overlayListener){overlayVideo.removeEventListener('timeupdate',overlayListener);overlayVideo.removeEventListener('seeked',overlayListener);}
  overlayVideo=viewer;
  if(!viewer)return;
  const holder=viewer.parentElement;
  holder.style.position='relative';
  let box=holder.querySelector('.integration-bbox');
  if(!box){box=el('div','integration-bbox');box.setAttribute('aria-hidden','true');holder.append(box);}
  const paint=()=>{
    const key=ctx.state.selectedEntity,time=Math.round((viewer.currentTime||0)*1000);
    let nearest=null,delta=Infinity;
    for(const rec of trackRecords){
      if(rec.entity_key!==key)continue;
      for(const seg of rec.segments||[]){
        if(time<seg.start_ms||time>seg.end_ms)continue;
        for(const b of seg.boxes||[]){const d=Math.abs(Number(b.t_ms)-time);if(d<delta){nearest=b;delta=d;}}
      }
    }
    if(!nearest||delta>1500){box.hidden=true;return;}
    box.hidden=false;box.style.left=Math.max(0,nearest.x*100)+'%';box.style.top=Math.max(0,nearest.y*100)+'%';
    box.style.width=Math.max(0,nearest.w*100)+'%';box.style.height=Math.max(0,nearest.h*100)+'%';
  };
  if(overlayListener&&overlayVideo===viewer){viewer.removeEventListener('timeupdate',overlayListener);viewer.removeEventListener('seeked',overlayListener);}
  overlayListener=paint;viewer.addEventListener('timeupdate',paint);viewer.addEventListener('seeked',paint);paint();
}
