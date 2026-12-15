import {parseMaster,BOXES} from '/src/parser.js';
import {effectiveTopSchedule,standardSchedule,isEvent,isContinuousType} from '/src/notice-schedule.js';
import {editableContent} from '/src/content-edit.js';
import {generateNotice,extractTweetId} from '/src/templates.js';
import {assessCandidate} from '/src/audit.js';
import {previewCreate,previewFlags,previewDelete} from '/src/edit-preview.js';
import {submissionStatus} from '/src/submission-status.js';
import {fingerprint} from '/src/operation.js';
import {displayWikiText} from '/src/display-text.js';

import {personNames,personOptions,personSearchTerms,normalizePersonInput} from '/src/person-names.js';
const $=id=>document.getElementById(id);
let snapshot=null,selected=null,loadVersion=0,liveSnapshot=false,capabilities={submissions:false},pending=null,busy=false,changeOperation=null,receiptComplete=false,view='list',editorView='draft',receiptOrigin='draft',historyBusy=false,historyEntries=[],receiptId=null;
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
for(const [k,v] of Object.entries(BOXES)){
  for(const id of ['boxFilter','draftBox']){const opt=el('option',v);opt.value=k;$(id).append(opt);}
}
$('draftBox').value='PD';
function load(source,origin='ファイル',fetchedAt=null,cached=false){
  snapshot=parseMaster(source);liveSnapshot=origin==='WIKIWIKI API';selected=null;$('detailPane').hidden=true;
  syncPersonOptions();
  $('message').textContent=snapshot.unknown.length?'未知の見出し '+snapshot.unknown.length+' 件。変更対象にはしません。':'';
  $('sourceStatus').textContent=(fetchedAt?'更新: '+new Date(fetchedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' JST'+(cached?'（キャッシュ）':''):'');
  $('count').textContent=snapshot.notices.length;
  $('review').textContent=snapshot.notices.filter(n=>n.issues.length).length;
  $('deadline').textContent=snapshot.notices.filter(n=>assessCandidate(n).status==='elapsed-candidate').length;
  $('detail').textContent='一覧からお知らせを選択してください。';render();
}
function render(){
  const q=$('search').value.trim().toLowerCase(),box=$('boxFilter').value;
  $('rows').replaceChildren();
  if(!snapshot)return;
  for(const n of snapshot.notices.filter(n=>(!box||box===n.box)&&(!$('onlyReview').checked||n.issues.length)&&[displayWikiText(n.title),n.title,n.category,...personSearchTerms(n.box,n.persons)].join(' ').toLowerCase().includes(q))){
    const tr=el('tr'),td=el('td'),button=el('button',displayWikiText(n.title));button.type='button';button.addEventListener('click',()=>detail(n));td.append(button,el('small',personNames(n.box,n.persons).join(' / ')||displayWikiText(n.category)));const state=el('td'),pill=el('span',candidateLabel(n));pill.className='tableState '+assessCandidate(n).status;state.append(pill);const open=el('button','編集');open.className='rowAction';open.disabled=!!n.issues.length;open.onclick=e=>{e.stopPropagation();detail(n);startEdit(n);};const action=el('td');action.append(open);tr.onclick=e=>{if(!e.target.closest('button'))detail(n);};tr.append(td,el('td',BOXES[n.box]??'不明'),el('td',n.announcedCandidates.join(' / ')||'—'),el('td',n.schedule?.deleteAt?.replace('T',' ')||n.deadlineCandidates.join(' / ')||'—'),state,action);tr.dataset.id=n.id;tr.classList.toggle('selected',selected===n.id);$('rows').append(tr);
  }
  if(!$('rows').children.length){const tr=el('tr'),td=el('td','該当するお知らせがありません');td.colSpan=6;td.className='empty';tr.append(td);$('rows').append(tr);}
}
const candidateLabel=n=>({'structure-review':'構造要確認','permanent':'常設','no-deadline':'期限未確認','date-review':'日時要確認','elapsed-candidate':'期限超過候補','upcoming-candidate':'終了間近候補','future-candidate':'期限候補あり'}[assessCandidate(n).status]);
function showPlan(plan,operation=null){
  changeOperation=operation;$('confirmChange').hidden=!operation||!capabilities.submissions||!liveSnapshot||!plan.changed;
  $('changeTitle').textContent=({create:'新規登録',edit:'編集',delete:'掲載終了'})[plan.kind]+' — 差分確認';
  $('changeBefore').textContent=plan.patches.map(p=>p.before||'（追加）').join('\n\n');
  $('changeAfter').textContent=plan.patches.map(p=>p.after||'（削除）').join('\n\n');
  $('changeSummary').textContent=[plan.kind==='delete'?'全掲載先から削除します。':plan.kind==='edit'?'変更を保存します。':'',...(plan.warnings??[])].filter(Boolean).join(' ');openEditor('change');
}
$('closeChange').onclick=()=>{if(changeOperation?.kind==='edit')openEditor('edit');else if(changeOperation?.kind==='delete')closeEditor();else openEditor('draft');};
let editContext=null;
const labels={title:'タイトル',persons:'対象ライバー',announcedAt:'告知日',deadlineAt:'販売終了日時',eventStartAt:'開催日時',url:'Xの投稿URL',postedAt:'掲載日',hideAt:'箱トップ 非表示日時',showAt:'箱トップ 再表示日時',deleteAt:'削除日時'};
function detail(n){
 selected=n.id;$('detailPane').hidden=false;
 for(const row of $('rows').children)row.classList.toggle('selected',row.dataset.id===n.id);
 const panel=$('detail'),schedule=n.schedule??{},top=effectiveTopSchedule(n);
 panel.replaceChildren(el('h3',displayWikiText(n.title)));
 const dl=el('dl');dl.className='metadata';
 for(const [label,value] of [['所属',BOXES[n.box]??'—'],['分類',displayWikiText(n.category)],['ライバー',personNames(n.box,n.persons).join('、')||'—'],['告知日',n.announcedCandidates.join(' / ')||'—'],['期限',n.deadlineCandidates.join(' / ')||'—'],['掲載先',[n.front==='ON'?'Wikiトップ':'',n.boxTop==='ON'?'箱トップ':'',n.persons.length?'個人ページ':''].filter(Boolean).join('、')||'—'],['状態',candidateLabel(n)],['箱トップ運用',({WEEKLY:'標準',CONTINUOUS:'継続・手動',MANUAL:'日時指定'})[top.mode]],['非表示',top.hideAt],['再表示',top.showAt],['削除予定',schedule.deleteAt]]){
  if(value===undefined)continue;dl.append(el('dt',label),el('dd',typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)?value.replace('T',' '):String(value)));
 }
 panel.append(dl);
 const actions=el('div');actions.className='detailActions';
 if(!n.issues.length){
  const edit=el('button','編集');edit.className='primary';edit.onclick=()=>startEdit(n);actions.append(edit);
  {const del=el('button','削除');del.className='danger';del.onclick=async()=>{try{showPlan(previewDelete(snapshot,n.id),{kind:'delete',target:await fingerprint(snapshot,n),label:displayWikiText(n.title)});}catch(e){panel.append(el('p',e.message));}};actions.append(del);}
 }else panel.append(el('p','構造要確認。Wikiで編集してください。'));
 const link=el('a','Wikiで編集 ↗');link.href='https://wikiwiki.jp/jigjp/?cmd=edit&page='+encodeURIComponent('FrontPage/重要なお知らせ/マスター');link.target='_blank';link.rel='noopener noreferrer';actions.append(link);panel.append(actions);
 const raw=el('details');raw.append(el('summary','Wiki記法'),el('pre',n.sections.map(i=>snapshot.sections[i].raw).join('\n\n')));panel.append(raw);
 if(n.issues.length)raw.append(el('p',n.issues.join(' / ')));
}
function startEdit(n){
 if(busy||pending||n.issues.length)return;
 resetReceipt();const p=snapshot,initial=editableContent(p,n),fields=$('editFields');fields.replaceChildren();
 const inputs={},flags={},dates={};
 function field(parent,key,value,type='text',disabled=false){
  const row=el('label',labels[key]??key),input=el('input');input.type=type;input.value=value??'';input.disabled=disabled;
  if(type==='datetime-local')input.step='1';row.append(input);parent.append(row);return input;
 }
 const info=el('div');info.className='editIdentity';info.append(el('strong',BOXES[n.box]??'—'),el('small',displayWikiText(n.category)));fields.append(info);
 inputs.title=field(fields,'title',initial.title??displayWikiText(n.title),'text',initial.title===null);
 inputs.persons=field(fields,'persons',initial.persons.join('、'));inputs.persons.placeholder='複数は「、」区切り';
 inputs.announcedAt=field(fields,'announcedAt',initial.announcedAt,'date',initial.announcedAt===null);
 if(n.type==='GOODSLIMIT')inputs.deadlineAt=field(fields,'deadlineAt',initial.deadlineAt,'datetime-local',initial.deadlineAt===null);
 inputs.url=field(fields,'url',initial.url,'url',initial.url===null);
 if(initial.title===null||initial.announcedAt===null||initial.url===null||inputs.deadlineAt?.disabled)fields.append(el('small','編集できない項目はWikiで変更してください。'));
 const checks=el('div');checks.className='checks';
 for(const [key,label,value] of [['FRONT','Wikiトップ',n.front],['BOXTOP','箱トップ',n.boxTop]]){
  if(!['ON','OFF'].includes(value))continue;
  const row=el('label'),input=el('input');input.type='checkbox';input.checked=value==='ON';input.disabled=n.format==='open-only';row.append(input,document.createTextNode(label));checks.append(row);flags[key]=input;
 }
 fields.append(checks);
 {
  const schedule=el('details');schedule.className='scheduleFields';schedule.append(el('summary','掲載期間'));
  const modeRow=el('label','箱トップの運用'),mode=el('select');
  for(const [v,label] of [['WEEKLY','標準（7日ルール）'],['CONTINUOUS','継続表示・手動管理'],['MANUAL','日時を指定']]){const o=el('option',label);o.value=v;mode.append(o);}
  mode.value=effectiveTopSchedule(n).mode;mode.disabled=n.format!=='pair';modeRow.append(mode);schedule.append(modeRow);dates.topMode=mode;
  for(const [key,type] of [['eventStartAt','datetime-local'],['hideAt','datetime-local'],['showAt','datetime-local'],['deleteAt','datetime-local']]){
   if((key==='hideAt'||key==='showAt')&&n.format!=='pair')continue;if(key==='eventStartAt'&&!['EVENT','SCHOOL','COLAB'].includes(n.type))continue;
   dates[key]=field(schedule,key,(key==='hideAt'||key==='showAt'?effectiveTopSchedule(n)[key]:n.schedule?.[key])??'',type);
  }
  const syncMode=()=>{for(const key of ['hideAt','showAt'])if(dates[key])dates[key].parentElement.hidden=mode.value!=='MANUAL';if(dates.eventStartAt)dates.eventStartAt.parentElement.hidden=mode.value!=='WEEKLY';};mode.onchange=syncMode;syncMode();schedule.append(el('small','削除日時は任意。'));fields.append(schedule);
 }
 editContext={p,n,initial,inputs,flags,dates};$('editError').textContent='';openEditor('edit');
}
$('cancelEdit').onclick=()=>closeEditor();
$('editForm').onsubmit=async e=>{
 e.preventDefault();const ctx=editContext;if(!ctx||busy||pending)return;
 try{
  const {p,n,initial,inputs,flags,dates}=ctx,content={},values={};
  if(snapshot!==p)throw Error('一覧が更新されました。開き直してください。');
  for(const key of ['title','announcedAt','url','deadlineAt'])if(inputs[key]&&!inputs[key].disabled){const value=key==='deadlineAt'?fullScheduleDate(inputs[key].value):inputs[key].value;if(value!==initial[key])content[key]=value;}
  const persons=normalizePersonInput(n.box,inputs.persons.value);
  if(JSON.stringify(persons)!==JSON.stringify(initial.persons))content.persons=persons;
  for(const [k,v] of Object.entries(flags))if(!v.disabled&&(v.checked?'ON':'OFF')!==(k==='FRONT'?n.front:n.boxTop))values[k]=v.checked?'ON':'OFF';
  let schedule;
  const dateValues=Object.fromEntries(Object.entries(dates).filter(([k,v])=>!v.disabled).map(([k,v])=>[k,fullScheduleDate(v.value)]));
  const current=effectiveTopSchedule(n),mode=dateValues.topMode??'CONTINUOUS';
  const selectedModeChanged=mode!==current.mode;
  const timingChanged=['hideAt','showAt','deleteAt','eventStartAt'].some(k=>(dateValues[k]??'')!==(current[k]??n.schedule?.[k]??''));
  if(selectedModeChanged||timingChanged){
   schedule=mode==='WEEKLY'?standardSchedule({type:n.type,announcedAt:inputs.announcedAt.value,saleEndAt:inputs.deadlineAt?.value||n.deadlineCandidates[0],eventStartAt:dateValues.eventStartAt,deleteAt:dateValues.deleteAt,boxTop:true}):{deleteAt:dateValues.deleteAt??'',...(mode==='MANUAL'?{hideAt:dateValues.hideAt??'',showAt:dateValues.showAt??''}:{})};
  }
  if(values.BOXTOP&&schedule===undefined)schedule={deleteAt:n.schedule?.deleteAt??''};
  const changes=Object.keys(content).length?content:undefined;
  if(!Object.keys(values).length&&schedule===undefined&&!changes){closeEditor();return;}
  const plan=previewFlags(p,n.id,values,schedule,changes);
  showPlan(plan,{kind:'edit',target:await fingerprint(p,n),flags:values,label:displayWikiText(n.title),...(schedule===undefined?{}:{schedule}),...(changes?{content:changes}:{})});
 }catch(e){$('editError').textContent=e.message;}
};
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
const dialog=$('editorDialog');
function tab(next){view=next;$('list').hidden=next!=='list';$('history').hidden=next!=='history';$('listTab').classList.toggle('active',next==='list');$('historyTab').classList.toggle('active',next==='history');$('sourceStatus').hidden=next!=='list';$('message').hidden=next!=='list';if(next==='history')refreshHistory();}
function openEditor(next){
  editorView=next;
  $('draft').hidden=next!=='draft';$('editFormPane').hidden=next!=='edit';$('changePanel').hidden=next!=='change';$('receipt').hidden=next!=='receipt';
  $('dialogTitle').textContent=next==='draft'?'新規登録':next==='edit'?'お知らせを編集':next==='change'?'確認':'受付';
  $('closeEditor').disabled=busy||!!pending;
  if(!dialog.open)dialog.showModal();dialog.scrollTop=0;
}
function closeEditor(){if(busy||pending)return;if(dialog.open)dialog.close();if(receiptComplete){resetReceipt();clearDraft();}}
$('closeEditor').onclick=closeEditor;
dialog.addEventListener('cancel',e=>{e.preventDefault();closeEditor();});
$('draftTab').onclick=()=>{if(!busy&&!pending){resetReceipt();openEditor('draft');}};
$('listTab').onclick=()=>tab('list');
$('historyTab').onclick=()=>tab('history');
$('closeDetail').onclick=()=>{selected=null;$('detailPane').hidden=true;render();};
const draftForm=$('draftForm');
const dateField=draftForm.elements.namedItem('announcedAt');
const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
dateField.value=parts;

function syncPersonOptions(){
 const field=$('personInput'),box=$('draftBox').value,parts=field.value.split(/[,、]/),prefix=parts.length>1?parts.slice(0,-1).map(x=>x.trim()).filter(Boolean).join('、')+'、':'';
 $('knownPersons').replaceChildren(...personOptions(box,snapshot?.notices??[]).filter(name=>!normalizePersonInput(box,prefix).includes(name)).map(name=>{const option=el('option');option.value=prefix+name;option.label=personSearchTerms(box,[name]).filter(x=>x!==name).join(' / ');return option;}));
}
$('draftBox').addEventListener('change',()=>{const field=$('personInput');if(field.value){field.value='';$('draftError').textContent='所属を変更したため、対象ライバーの選択をリセットしました。';}syncPersonOptions();});
$('personInput').addEventListener('input',syncPersonOptions);
function fullScheduleDate(value){return value.length===16?value+':00':value;}
let previousDraftType=null;
function syncDraftFields(){syncPersonOptions();const type=draftForm.elements.namedItem('type').value,limited=type==='GOODSLIMIT',mode=draftForm.elements.namedItem('topMode'),enabled=draftForm.elements.namedItem('boxTop').checked;if(isContinuousType(type))mode.value='CONTINUOUS';else if(previousDraftType!==null&&isContinuousType(previousDraftType))mode.value='WEEKLY';previousDraftType=type;mode.disabled=!enabled;$('eventStartLabel').hidden=!enabled||!isEvent(type)||mode.value!=='WEEKLY';draftForm.elements.namedItem('eventStartAt').required=enabled&&isEvent(type)&&mode.value==='WEEKLY';$('draftHideLabel').hidden=$('draftShowLabel').hidden=mode.value!=='MANUAL';$('saleEndLabel').hidden=!limited;draftForm.elements.namedItem('saleEndAt').required=limited;}
draftForm.elements.namedItem('topMode').addEventListener('change',syncDraftFields);draftForm.elements.namedItem('boxTop').addEventListener('change',syncDraftFields);
draftForm.elements.namedItem('type').addEventListener('change',syncDraftFields);syncDraftFields();
$('draftForm').addEventListener('submit',e=>{
  e.preventDefault();$('draftError').textContent='';$('output').value='';
  const f=new FormData(e.target),get=k=>String(f.get(k)??'');
  let end=get('saleEndAt').replace('T',' ');if(end.length===16)end+=':00';
  try{const draft={url:get('url'),title:get('title'),box:get('box'),type:get('type'),persons:normalizePersonInput(get('box'),get('persons')),front:f.has('front'),boxTop:f.has('boxTop'),announcedAt:get('announcedAt'),saleEndAt:end,schedule:get('topMode')==='WEEKLY'?standardSchedule({type:get('type'),announcedAt:get('announcedAt'),saleEndAt:end,eventStartAt:fullScheduleDate(get('eventStartAt')),deleteAt:fullScheduleDate(get('deleteAt')),boxTop:f.has('boxTop')}):{...(get('topMode')==='MANUAL'?{hideAt:fullScheduleDate(get('hideAt')),showAt:fullScheduleDate(get('showAt'))}:{}),deleteAt:fullScheduleDate(get('deleteAt'))}};
  if(snapshot){const plan=previewCreate(snapshot,draft);$('output').value=generateNotice(draft);if(capabilities.submissions&&liveSnapshot){const operation={kind:'create',draft};const queuedSame=historyEntries.some(x=>['accepted','dispatching','queued','running'].includes(x.state)&&x.tweetId===extractTweetId(draft.url));if(queuedSame&&!plan.warnings.length)plan.warnings.push('このXポストを使用する別のお知らせが受付済みです。異なる告知として登録できます。');if(plan.warnings.length)showPlan(plan,operation);else submitOperation(operation);}else showPlan(plan);}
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
  if(result.operationId)receiptId=result.operationId;openEditor('receipt');$('receiptTitle').textContent=s.title;
  $('receiptMessage').textContent=s.message+(result.state==='validated'?'（検証モードのためWikiは更新していません）':'');
  $('receiptSpinner').hidden=!s.spinning;
  $('checkReceipt').hidden=s.spinning||s.canLeave||!pending;
  $('nextDraft').hidden=!s.canLeave;$('backList').hidden=!s.canLeave;$('retryEditor').hidden=result.state!=='rejected';$('closeEditor').disabled=busy||!!pending;
  formSubmit.disabled=busy||!!pending||receiptComplete;
  $('confirmChange').disabled=busy||!!pending||receiptComplete;
  return s;
}
async function submitOperation(operation){
  if(busy||pending||receiptComplete)return;
  receiptOrigin=editorView;pending={...operation,operationId:crypto.randomUUID()};
  try{localStorage.setItem('notice-pending-id',pending.operationId);}catch{}
  busy=true;showReceipt({state:'validating'});
  try{
    let res;try{res=await postOperation(pending);}catch(e){if(e.message.includes('ボット確認')){pending=null;try{localStorage.removeItem('notice-pending-id');}catch{}showReceipt({state:'rejected'});$('receiptMessage').textContent=e.message;return;}throw e;}
    const result=await res.json();
    if(res.status===202&&result.durablyAccepted===true){historyEntries=[result,...historyEntries.filter(x=>x.operationId!==result.operationId)];pending=null;try{localStorage.removeItem('notice-pending-id');}catch{}showReceipt(result);await refreshHistory();}
    else if([400,403,409,413,415,429,503].includes(res.status)&&['invalid-operation','idempotency-conflict','too-large','invalid-content-type','queue-full','submissions-disabled','queue-blocked','daily-limit','bot-check-failed','session-required','rate-identity-unavailable','request-unavailable'].includes(result.error)){pending=null;try{localStorage.removeItem('notice-pending-id');}catch{}showReceipt({state:'rejected'});$('receiptMessage').textContent+=' '+(result.error==='bot-check-failed'?'Bot確認に失敗しました。もう一度登録してください。'+(result.detail?'（'+result.detail+'）':''):result.error==='queue-blocked'?'前回の更新結果を確認中のため、一時的に登録を停止しています。管理者に連絡してください。':result.error);}
    else showReceipt({state:'acceptance_unknown'});
  }catch{showReceipt({state:'acceptance_unknown'});}
  finally{busy=false;$('closeEditor').disabled=!!pending;formSubmit.disabled=!!pending||receiptComplete;$('confirmChange').disabled=!!pending||receiptComplete;}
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
  finally{busy=false;$('closeEditor').disabled=!!pending;formSubmit.disabled=!!pending||receiptComplete;$('confirmChange').disabled=!!pending||receiptComplete;}
}
$('checkReceipt').onclick=checkReceipt;
function resetReceipt(){receiptComplete=false;receiptId=null;formSubmit.disabled=false;$('confirmChange').disabled=false;$('receipt').hidden=true;$('changePanel').hidden=true;changeOperation=null;}
$('retryEditor').onclick=()=>{if(!pending&&!busy)openEditor(receiptOrigin);};
function clearDraft(){draftForm.reset();previousDraftType=null;dateField.value=parts;syncDraftFields();$('output').value='';$('draftError').textContent='';}
$('nextDraft').onclick=()=>{resetReceipt();clearDraft();openEditor('draft');};
$('backList').onclick=()=>{clearDraft();closeEditor();tab('list');loadWiki();};
$('confirmChange').onclick=()=>{if(changeOperation)submitOperation(changeOperation);};
window.addEventListener('beforeunload',e=>{if(pending){e.preventDefault();e.returnValue='';}});
async function refreshHistory(){
  if(historyBusy)return;historyBusy=true;
  try{const res=await fetch('/api/operations',{cache:'no-store'});if(!res.ok)return;
    const entries=await res.json();if(!Array.isArray(entries))return;historyEntries=entries;
    const active=entries.filter(x=>['accepted','dispatching','queued','running'].includes(x.state)).length;$('historyPending').hidden=!active;$('historyPending').textContent=String(active);
    $('historyRows').replaceChildren(...entries.map(item=>{const tr=el('tr'),state=el('td'),pill=el('span',historyLabel(item));pill.className='tableState '+item.state;state.append(pill);tr.append(el('td',displayWikiText(item.title)),el('td',({create:'新規登録',edit:'編集',delete:'削除'})[item.kind]??item.kind),state,el('td',new Date(item.updatedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})));return tr;}));
    $('historyMessage').textContent=entries.length?'':'操作履歴はまだありません。';
    const current=entries.find(x=>x.operationId===receiptId);if(current&&dialog.open&&editorView==='receipt'&&receiptComplete&&!busy){$('receiptTitle').textContent=historyLabel(current);$('receiptMessage').textContent=current.state==='validated'?'検証が完了しました。Wikiは変更していません。':submissionStatus(current).message;}
  }catch{$('historyMessage').textContent='履歴の取得に失敗しました。';}finally{historyBusy=false;}
}
function historyLabel(item){if(item.queueBlocked===true&&['accepted','dispatching','queued','running'].includes(item.state))return '受付済み・確認待ち';return ({accepted:'受付済み',dispatching:'実行準備中',queued:'実行待ち',running:item.dryRun?'検証中':'反映中',validated:'検証完了（未反映）',verified:'反映完了',conflict:'編集競合',failed:'処理失敗',write_unverified:'反映結果未確定'})[item.state]??submissionStatus(item).title;}
setInterval(()=>{if(!document.hidden&&capabilities.submissions&&(view==='history'||!!receiptId||historyEntries.some(x=>['accepted','dispatching','queued','running'].includes(x.state))))refreshHistory();},5000);
$('reloadHistory').onclick=refreshHistory;
async function initSubmission(){
  try{const res=await fetch('/api/capabilities');if(res.ok)capabilities=await res.json();}catch{}
  $('modeLabel').textContent=capabilities.submissions?(capabilities.dryRun?'検証モード':''):'閲覧のみ';
  formSubmit.textContent=capabilities.submissions?'登録する':'登録内容を確認';
  if(capabilities.submissions){
    await refreshHistory();
    try{const id=localStorage.getItem('notice-pending-id');if(id){pending={operationId:id};showReceipt({state:'acceptance_unknown'});await checkReceipt();}}catch{}
  }
}
initSubmission();
