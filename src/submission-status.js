// Pure UI state contract. No transport, no implicit acceptance.
const pending={
  validating:'入力内容を確認しています',
  saving:'登録依頼を保存しています',
  dispatching:'更新処理へ引き渡しています',
};
const accepted={
  accepted:'登録依頼を受け付けました',
  dispatching:'受付済み・実行準備中',
  queued:'Actionsの実行待ちです',
  running:'Wikiに反映しています',
  verified:'Wikiへの反映が完了しました',
  validated:'検証完了（Wiki未反映）',
  conflict:'受付済み・編集競合の確認が必要です',
  write_unverified:'受付済み・Wiki反映結果が未確定です',
  failed:'受付済み・処理結果の確認が必要です',
};
export function submissionStatus(result={}){
  const state=result.state;
  const safe=result.durablyAccepted===true&&typeof result.operationId==='string'&&result.operationId.trim().length>0;
  if(Object.hasOwn(accepted,state)&&safe)return {
    title:result.queueBlocked===true&&['accepted','dispatching','queued','running'].includes(state)?'受付済み・前回の反映確認待ち':accepted[state],message:result.queueBlocked===true&&['accepted','dispatching','queued','running'].includes(state)?'登録依頼は保存済みです。安全確認後に順次処理します。再登録は不要です。':result.reason==='master-changed-retry'&&state==='accepted'?'他の編集を検出したため、最新のWikiを取得して自動的に再処理します。再登録は不要です。':state==='write_unverified'?'書き込みが行われた可能性があります。確認が終わるまで再登録しないでください。':'このページは閉じて大丈夫です。反映状況は一覧・履歴で確認できます。',
    spinning:false,canLeave:true,verified:state==='verified',accepted:true,
  };
  if(Object.hasOwn(pending,state))return {title:pending[state],message:'受付完了まで、このページを閉じないでください。',spinning:true,canLeave:false,verified:false,accepted:false};
  if(state==='rejected'&&!safe)return {title:'登録を受け付けられませんでした',message:'入力内容を保持しました。エラーを確認してください。',spinning:false,canLeave:false,verified:false,accepted:false};
  return {title:'受付結果を確認できませんでした',message:'同じ操作IDで受付状況を確認してください。再登録はまだ行わないでください。',spinning:false,canLeave:false,verified:false,accepted:false};
}
