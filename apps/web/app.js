import {parseMaster,BOXES} from '/src/parser.js';
import {evaluate} from '/src/policy.js';
import {generateNotice} from '/src/templates.js';
import {assessCandidate} from '/src/audit.js';
import {previewCreate,previewFlags,previewDelete} from '/src/edit-preview.js';
import {submissionStatus} from '/src/submission-status.js';
import {fingerprint} from '/src/operation.js';
const $=id=>document.getElementById(id);
let snapshot=null,selected=null,loadVersion=0,liveSnapshot=false,capabilities={submissions:false},pending=null,busy=false,changeOperation=null,receiptComplete=false;
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
for(const [k,v] of Object.entries(BOXES)){
  for(const id of ['boxFilter','draftBox']){const opt=el('option',v);opt.value=k;$(id).append(opt);}
}
$('draftBox').value='PD';
function load(source,origin='ファイル',fetchedAt=null,cached=false){
  snapshot=parseMaster(source);liveSnapshot=origin==='WIKIWIKI API';selected=null;$('changePanel').hidden=true;
  $('knownPersons').replaceChildren(...[...new Set(snapshot.notices.flatMap(n=>n.persons))].sort((a,b)=>a.localeCompare(b,'ja')).map(x=>el('option',x)));
  $('message').textContent=snapshot.unknown.length?'未知の見出し '+snapshot.unknown.length+' 件。変更対象にはしません。':'読み取り専用で解析しました。実データの期限は未確認です。';
  $('sourceStatus').textContent=origin+(fetchedAt?' · '+new Date(fetchedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' JST'+(cached?'（キャッシュ）':''):'');
  $('count').textContent=snapshot.notices.length;
  $('review').textContent=snapshot.notices.filter(n=>n.issues.length).length;
  $('deadline').textContent=snapshot.notices.filter(n=>assessCandidate(n).status==='elapsed-candidate').length;
  $('detail').textContent='一覧からお知らせを選択してください。';render();
}
function render(){
  const q=$('search').value.toLowerCase(),box=$('boxFilter').value;
  $('rows').replaceChildren();
  if(!snapshot)return;
  for(const n of snapshot.notices.filter(n=>(!box||box===n.box)&&(!$('onlyReview').checked||n.issues.length)&&[n.title,n.category,...n.persons].join(' ').toLowerCase().includes(q))){
    const tr=el('tr'),td=el('td'),button=el('button',n.title);button.type='button';button.addEventListener('click',()=>detail(n));td.append(button,el('small',n.persons.join(' / ')||n.category));tr.append(td,el('td',n.box??'不明'),el('td',n.deadlineCandidates.join(' / ')||'—'),el('td',candidateLabel(n)));$('rows').append(tr);
  }
}
const candidateLabel=n=>({'structure-review':'構造要確認','protected':'保護','permanent':'常設','no-deadline':'期限未確認','date-review':'日時要確認','elapsed-candidate':'期限超過候補','upcoming-candidate':'終了間近候補','future-candidate':'期限候補あり'}[assessCandidate(n).status]);
function showPlan(plan,operation=null){
  changeOperation=operation;$('confirmChange').hidden=!operation||!capabilities.submissions||!liveSnapshot||!plan.changed;
  $('changeTitle').textContent=({create:'新規登録',edit:'掲載先の編集',delete:'掲載終了'})[plan.kind]+' — 差分確認';
  $('changeBefore').textContent=plan.patches.map(p=>p.before||'（追加）').join('\n\n');
  $('changeAfter').textContent=plan.patches.map(p=>p.after||'（削除）').join('\n\n');
  $('changePanel').hidden=false;$('changePanel').scrollIntoView({behavior:'smooth',block:'start'});
}
$('closeChange').onclick=()=>{$('changePanel').hidden=true;};
function detail(n){
  selected=n.id;const panel=$('detail');panel.replaceChildren(el('h3',n.title),el('p',n.category+' / '+n.format),el('p','告知日候補: '+(n.announcedCandidates.join(' / ')||'なし')),el('p','期限候補: '+(n.deadlineCandidates.join(' / ')||'なし')),el('p','FRONT: '+(n.front??'—')+' / BOXTOP: '+(n.boxTop??'—')),el('p','判定: '+evaluate(n).reason));
  if(n.issues.length)panel.append(el('p',n.issues.join(' / ')));
  if(!n.issues.length&&!n.protectedNotice){
    const controls=el('div');controls.className='editControls';
    const flags={};
    for(const [key,label,value] of [['FRONT','Wikiトップ',n.front],['BOXTOP','箱トップ',n.boxTop]]){
      if(!['ON','OFF'].includes(value))continue;
      const row=el('label'),check=el('input');check.type='checkbox';check.checked=value==='ON';check.disabled=n.format==='open-only';row.append(check,document.createTextNode(' '+label));controls.append(row);flags[key]=check;
    }
    const error=el('p');error.setAttribute('role','alert');
    if(Object.keys(flags).length&&n.format!=='open-only'){
      const edit=el('button','掲載先の変更を確認');edit.type='button';edit.onclick=async()=>{try{const values=Object.fromEntries(Object.entries(flags).map(([k,v])=>[k,v.checked?'ON':'OFF']));showPlan(previewFlags(snapshot,n.id,values),{kind:'edit',target:await fingerprint(snapshot,n),flags:values});error.textContent='';}catch(e){error.textContent=e.message;}};controls.append(edit);
    }
    const del=el('button','削除内容を確認');del.type='button';del.className='danger';del.onclick=async()=>{try{showPlan(previewDelete(snapshot,n.id),{kind:'delete',target:await fingerprint(snapshot,n)});error.textContent='';}catch(e){error.textContent=e.message;}};controls.append(del,error);panel.append(controls);
  }
  const raw=el('details');raw.append(el('summary','Wiki記法（詳細）'),el('pre',n.sections.map(i=>snapshot.sections[i].raw).join('\n\n')));panel.append(raw);
}
$('file').addEventListener('change',async e=>{const file=e.target.files?.[0];if(file){const version=++loadVersion;if(file.size>2_000_000){$('message').textContent='ファイルが大きすぎます（2 MBまで）';return;}try{const source=await file.text();if(version===loadVersion)load(source,'ローカルファイル');}catch{if(version===loadVersion)$('message').textContent='ファイルの読み込みに失敗';}}});
$('demo').addEventListener('click',async()=>{const version=++loadVersion;try{const res=await fetch('/demo.wiki');if(!res.ok)throw Error('サンプルの取得に失敗');const source=await res.text();if(version===loadVersion)load(source,'サンプル（架空データ）');}catch(e){if(version===loadVersion)$('message').textContent=e.message;}});
const errors={upstream_redirect:'Wiki APIが別のURLへの転送を要求しました。安全のため停止しました。',not_configured:'Wiki API未設定：サーバーの .env に WIKI_PASSWORD を設定し、再起動してください。',invalid_configuration:'Wiki API接続先が不正です。',auth_failed:'Wiki認証に失敗しました。APIパスワードを確認してください。',access_denied:'Wiki APIのアクセス権限を確認してください。',rate_limited:'Wiki APIのレート制限中です。時間をおいて再取得してください。',page_not_found:'マスターページが見つかりません。',timeout:'Wiki APIがタイムアウトしました。',network_error:'Wiki APIへの接続に失敗しました。',invalid_response:'Wiki APIの応答形式が不正です。'};
async function loadWiki(){
  const version=++loadVersion;
  $('refreshWiki').disabled=true;
  $('message').textContent='Wikiから最新のお知らせを取得中…';
  try{
    const res=await fetch('/api/wiki/master',{cache:'no-store'});
    const data=await res.json();
    if(!res.ok){const diagnostic=[data.stage==='auth'?'認証':data.stage==='page'?'マスター取得':null,Number.isInteger(data.upstreamStatus)?'HTTP '+data.upstreamStatus:null,data.detail||null].filter(Boolean).join(' / ');throw Error((errors[data.error]||'Wiki APIの取得に失敗しました。')+(diagnostic?'（'+diagnostic+'）':''));}
    if(version===loadVersion)load(data.source,'WIKIWIKI API',data.fetchedAt,data.cached);
  }catch(e){
    if(version===loadVersion)$('message').textContent=e.message+(snapshot?' 現在表示しているのは前回取得・読み込み分です。':'');
  }finally{$('refreshWiki').disabled=false;}
}
$('refreshWiki').addEventListener('click',loadWiki);
loadWiki();
for(const id of ['search','boxFilter','onlyReview'])$(id).addEventListener('input',render);
function tab(draft){$('list').hidden=draft;$('draft').hidden=!draft;$('draftTab').classList.toggle('active',draft);$('listTab').classList.toggle('active',!draft);}
$('draftTab').onclick=()=>tab(true);$('listTab').onclick=()=>tab(false);
const draftForm=$('draftForm');
const dateField=draftForm.elements.namedItem('announcedAt');
const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
dateField.value=parts;
function syncDraftFields(){const limited=draftForm.elements.namedItem('type').value==='GOODSLIMIT';$('saleEndLabel').hidden=!limited;draftForm.elements.namedItem('saleEndAt').required=limited;}
draftForm.elements.namedItem('type').addEventListener('change',syncDraftFields);syncDraftFields();
$('draftForm').addEventListener('submit',e=>{
  e.preventDefault();$('draftError').textContent='';$('output').value='';
  const f=new FormData(e.target),get=k=>String(f.get(k)??'');
  let end=get('saleEndAt').replace('T',' ');if(end.length===16)end+=':00';
  try{const draft={url:get('url'),title:get('title'),box:get('box'),type:get('type'),persons:get('persons').split(/[,、]/).map(x=>x.trim()).filter(Boolean),front:f.has('front'),boxTop:f.has('boxTop'),announcedAt:get('announcedAt'),saleEndAt:end};
  if(snapshot){const plan=previewCreate(snapshot,draft);$('output').value=generateNotice(draft);if(capabilities.submissions&&liveSnapshot){submitOperation({kind:'create',draft});}else showPlan(plan);}
  else{$('output').value=generateNotice(draft);$('draftError').textContent='マスター未取得のため、重複・登録位置は未確認です。';}
  }catch(err){$('draftError').textContent=err.message;}
});
$('copy').onclick=async()=>{if(!$('output').value)return;try{await navigator.clipboard.writeText($('output').value);$('draftError').textContent='コピーしました。';}catch{$('output').select();$('draftError').textContent='選択したソースをコピーしてください。';}};

const formSubmit=draftForm.querySelector('button[type=submit]');
let challengeWidget=null,challengeResolve=null,challengeReject=null,challengeLoading=null;
function challenge(){
  if(!capabilities.siteKey)return Promise.reject(Error('ボット確認の設定がありません。'));
  if(!challengeLoading)challengeLoading=new Promise((resolve,reject)=>{
    if(window.turnstile){resolve();return;}
    const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.onload=resolve;script.onerror=()=>{challengeLoading=null;reject(Error('ボット確認を読み込めませんでした。'));};document.head.append(script);
  });
  return challengeLoading.then(()=>new Promise((resolve,reject)=>{
    challengeResolve=resolve;challengeReject=reject;
    const fail=()=>{challengeResolve=null;challengeReject=null;reject(Error('ボット確認を完了できませんでした。'));};
    try{
      if(challengeWidget!==null)window.turnstile.remove(challengeWidget);
      challengeWidget=window.turnstile.render('#challengeWidget',{sitekey:capabilities.siteKey,action:'notice_submit',execution:'execute',appearance:'interaction-only',callback:token=>{challengeResolve=null;challengeReject=null;resolve(token);},'error-callback':fail,'expired-callback':fail,'timeout-callback':fail});
      window.turnstile.execute(challengeWidget);
    }catch{fail();}
  }));
}
async function postOperation(operation){const challengeToken=await challenge();return fetch('/api/operations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...operation,challengeToken}),signal:AbortSignal.timeout(15000)});}
function showReceipt(result){
  const s=submissionStatus(result);receiptComplete=s.canLeave;
  $('receipt').hidden=false;$('receiptTitle').textContent=s.title;
  $('receiptMessage').textContent=s.message+(result.state==='validated'?'（検証モードのためWikiは更新していません）':'');
  $('receiptSpinner').hidden=!s.spinning;
  $('checkReceipt').hidden=s.spinning||s.canLeave||!pending;
  $('nextDraft').hidden=!s.canLeave;$('backList').hidden=!s.canLeave;
  formSubmit.disabled=busy||!!pending||receiptComplete;
  $('confirmChange').disabled=busy||!!pending||receiptComplete;
  return s;
}
async function submitOperation(operation){
  if(busy||pending||receiptComplete)return;
  pending={...operation,operationId:crypto.randomUUID()};
  try{localStorage.setItem('notice-pending-id',pending.operationId);}catch{}
  busy=true;showReceipt({state:'validating'});$('receipt').scrollIntoView({block:'start',behavior:'smooth'});
  try{
    let res;try{res=await postOperation(pending);}catch(e){if(e.message.includes('ボット確認')){pending=null;try{localStorage.removeItem('notice-pending-id');}catch{}showReceipt({state:'rejected'});$('receiptMessage').textContent=e.message;return;}throw e;}
    const result=await res.json();
    if(res.status===202&&result.durablyAccepted===true){pending=null;try{localStorage.removeItem('notice-pending-id');}catch{}showReceipt(result);await refreshHistory();}
    else if([400,403,409,413,415,429,503].includes(res.status)&&['invalid-operation','idempotency-conflict','too-large','invalid-content-type','queue-full','submissions-disabled','queue-blocked','daily-limit','bot-check-failed','session-required','rate-identity-unavailable','request-unavailable'].includes(result.error)){pending=null;try{localStorage.removeItem('notice-pending-id');}catch{}showReceipt({state:'rejected'});$('receiptMessage').textContent+=' '+(result.error==='bot-check-failed'?'Bot確認に失敗しました。もう一度登録してください。'+(result.detail?'（'+result.detail+'）':''):result.error);}
    else showReceipt({state:'acceptance_unknown'});
  }catch{showReceipt({state:'acceptance_unknown'});}
  finally{busy=false;formSubmit.disabled=!!pending||receiptComplete;$('confirmChange').disabled=!!pending||receiptComplete;}
}
async function checkReceipt(){
  if(!pending||busy)return;
  busy=true;showReceipt({state:'saving'});
  try{
    const res=await fetch('/api/operations/'+encodeURIComponent(pending.operationId),{cache:'no-store'});
    if(res.ok){const result=await res.json();if(result.durablyAccepted===true){pending=null;try{localStorage.removeItem('notice-pending-id');}catch{}showReceipt(result);await refreshHistory();return;}}
    // A same-ID resubmission is explicit; do not invent a new ID.
    if(res.status===404&&pending.kind){const reply=await postOperation(pending);if(reply.status===202){const result=await reply.json();if(result.durablyAccepted===true){pending=null;try{localStorage.removeItem('notice-pending-id');}catch{}showReceipt(result);await refreshHistory();return;}}}
    showReceipt({state:'acceptance_unknown'});
    if(res.status===404&&!pending.kind){$('receiptMessage').textContent='受付記録がありません。入力内容は再訪前のため保持されていません。時間をおいて確認してください。';}
  }catch{showReceipt({state:'acceptance_unknown'});}
  finally{busy=false;formSubmit.disabled=!!pending||receiptComplete;$('confirmChange').disabled=!!pending||receiptComplete;}
}
$('checkReceipt').onclick=checkReceipt;
function resetReceipt(){receiptComplete=false;formSubmit.disabled=false;$('confirmChange').disabled=false;$('receipt').hidden=true;$('changePanel').hidden=true;changeOperation=null;}
$('nextDraft').onclick=()=>{resetReceipt();draftForm.reset();dateField.value=parts;syncDraftFields();$('output').value='';$('receipt').hidden=true;tab(true);};
$('backList').onclick=()=>{resetReceipt();draftForm.reset();dateField.value=parts;syncDraftFields();$('output').value='';tab(false);loadWiki();};
$('confirmChange').onclick=()=>{if(changeOperation)submitOperation(changeOperation);};
window.addEventListener('beforeunload',e=>{if(pending){e.preventDefault();e.returnValue='';}});
async function refreshHistory(){
  try{const res=await fetch('/api/operations',{cache:'no-store'});if(!res.ok)return;
    const entries=await res.json();$('history').hidden=false;
    $('historyRows').replaceChildren(...entries.map(item=>{const d=el('div');d.className='historyRow';d.append(el('strong',item.title),el('span',submissionStatus(item).title),el('small',new Date(item.updatedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})));return d;}));
  }catch{}
}
$('reloadHistory').onclick=refreshHistory;
async function initSubmission(){
  try{const res=await fetch('/api/capabilities');if(res.ok)capabilities=await res.json();}catch{}
  $('modeLabel').textContent=capabilities.submissions?(capabilities.dryRun?'検証モード / Wiki未反映':'登録受付可能'):'読み取り・プレビュー';
  formSubmit.textContent=capabilities.submissions?'登録する':'登録内容を確認';
  if(capabilities.submissions){
    await refreshHistory();
    try{const id=localStorage.getItem('notice-pending-id');if(id){pending={operationId:id};showReceipt({state:'acceptance_unknown'});await checkReceipt();}}catch{}
  }
}
initSubmission();
