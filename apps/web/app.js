import {parseMaster,BOXES} from '/src/parser.js';
import {evaluate} from '/src/policy.js';
import {generateNotice} from '/src/templates.js';
const $=id=>document.getElementById(id);
let snapshot=null,selected=null,loadVersion=0;
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
for(const [k,v] of Object.entries(BOXES)){
  for(const id of ['boxFilter','draftBox']){const opt=el('option',v);opt.value=k;$(id).append(opt);}
}
$('draftBox').value='PD';
function load(source,origin='ファイル',fetchedAt=null,cached=false){
  snapshot=parseMaster(source);selected=null;
  $('message').textContent=snapshot.unknown.length?'未知の見出し '+snapshot.unknown.length+' 件。変更対象にはしません。':'読み取り専用で解析しました。実データの期限は未確認です。';
  $('sourceStatus').textContent=origin+(fetchedAt?' · '+new Date(fetchedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' JST'+(cached?'（キャッシュ）':''):'');
  $('count').textContent=snapshot.notices.length;
  $('review').textContent=snapshot.notices.filter(n=>n.issues.length).length;
  $('deadline').textContent=snapshot.notices.filter(n=>n.deadlineCandidates.length).length;
  $('detail').textContent='一覧からお知らせを選択してください。';render();
}
function render(){
  const q=$('search').value.toLowerCase(),box=$('boxFilter').value;
  $('rows').replaceChildren();
  if(!snapshot)return;
  for(const n of snapshot.notices.filter(n=>(!box||box===n.box)&&(!$('onlyReview').checked||n.issues.length)&&[n.title,n.category,...n.persons].join(' ').toLowerCase().includes(q))){
    const tr=el('tr'),td=el('td'),button=el('button',n.title);button.type='button';button.addEventListener('click',()=>detail(n));td.append(button,el('small',n.persons.join(' / ')||n.category));tr.append(td,el('td',n.box??'不明'),el('td',n.deadlineCandidates.join(' / ')||'—'),el('td',n.issues.length?'構造要確認':n.protectedNotice?'保護':'期限未確認'));$('rows').append(tr);
  }
}
function detail(n){
  selected=n.id;const panel=$('detail');panel.replaceChildren(el('h3',n.title),el('p',n.category+' / '+n.format),el('p','告知日候補: '+(n.announcedCandidates.join(' / ')||'なし')),el('p','期限候補: '+(n.deadlineCandidates.join(' / ')||'なし')),el('p','FRONT: '+(n.front??'—')+' / BOXTOP: '+(n.boxTop??'—')),el('p','判定: '+evaluate(n).reason));
  if(n.issues.length)panel.append(el('p',n.issues.join(' / ')));
  panel.append(el('pre',n.sections.map(i=>snapshot.sections[i].raw).join('\n\n')));
}
$('file').addEventListener('change',async e=>{const file=e.target.files?.[0];if(file){const version=++loadVersion;if(file.size>2_000_000){$('message').textContent='ファイルが大きすぎます（2 MBまで）';return;}try{const source=await file.text();if(version===loadVersion)load(source,'ローカルファイル');}catch{if(version===loadVersion)$('message').textContent='ファイルの読み込みに失敗';}}});
$('demo').addEventListener('click',async()=>{const version=++loadVersion;try{const res=await fetch('/demo.wiki');if(!res.ok)throw Error('サンプルの取得に失敗');const source=await res.text();if(version===loadVersion)load(source,'サンプル（架空データ）');}catch(e){if(version===loadVersion)$('message').textContent=e.message;}});
const errors={not_configured:'Wiki API未設定：サーバーの .env に WIKI_PASSWORD を設定し、再起動してください。',invalid_configuration:'Wiki API接続先が不正です。',auth_failed:'Wiki認証に失敗しました。APIパスワードを確認してください。',access_denied:'Wiki APIのアクセス権限を確認してください。',rate_limited:'Wiki APIのレート制限中です。時間をおいて再取得してください。',page_not_found:'マスターページが見つかりません。',timeout:'Wiki APIがタイムアウトしました。',network_error:'Wiki APIへの接続に失敗しました。',invalid_response:'Wiki APIの応答形式が不正です。'};
async function loadWiki(){
  const version=++loadVersion;
  $('refreshWiki').disabled=true;
  $('message').textContent='Wikiから最新のお知らせを取得中…';
  try{
    const res=await fetch('/api/wiki/master',{cache:'no-store'});
    const data=await res.json();
    if(!res.ok){throw Error(errors[data.error]||'Wiki APIの取得に失敗しました。');}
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
$('draftForm').addEventListener('submit',e=>{
  e.preventDefault();$('draftError').textContent='';$('output').value='';
  const f=new FormData(e.target),get=k=>String(f.get(k)??'');
  let end=get('saleEndAt').replace('T',' ');if(end.length===16)end+=':00';
  try{$('output').value=generateNotice({url:get('url'),title:get('title'),box:get('box'),type:get('type'),persons:get('persons').split(/[,、]/).map(x=>x.trim()).filter(Boolean),front:f.has('front'),boxTop:f.has('boxTop'),announcedAt:get('announcedAt'),saleEndAt:end});
  if(snapshot&&parseMaster($('output').value).notices.some(n=>n.tweetIds.some(id=>snapshot.notices.some(old=>old.tweetIds.includes(id)))))$('draftError').textContent='同じ投稿IDが既存のマスターにあります。重複を確認してください。';
  }catch(err){$('draftError').textContent=err.message;}
});
$('copy').onclick=async()=>{if(!$('output').value)return;try{await navigator.clipboard.writeText($('output').value);$('draftError').textContent='コピーしました。';}catch{$('output').select();$('draftError').textContent='選択したソースをコピーしてください。';}};
