// Presentation only: never mutate source, targets or fingerprints.
// A box marker is decorative, not part of the title. Only remove leading squares.
export function stripLeadingBoxMarker(value){
 return String(value??'').replace(/^\s*(?:[◼■]\uFE0E?\uFE0F?\s*)+/u,'').trim();
}
export function displayWikiText(value){
 let s=String(value??'');
 s=s.replace(/&new\([^)]*\)\{[^{}]*\};/g,'');
 // Remove nested countdown annotations as a unit, when they match the existing syntax.
 s=s.replace(/&size\([^)]*\)\{（あと&countdown\([^)]*\)\{(?:&color\([^)]*\)\{[^{}]*\};|[^{}])*?\};(?:\};）|）\};|）)/g,'');
 for(let i=0;i<8;i++){
   const next=s.replace(/&(?:color|size|bold|italic)\([^)]*\)\{([^{}]*)\};/g,'$1');
   if(next===s)break;s=next;
 }
 s=s.replace(/&#(x[0-9a-f]+|\d+);/gi,(whole,n)=>{const cp=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return Number.isInteger(cp)&&cp>0&&cp<=0x10ffff&&!(cp>=0xd800&&cp<=0xdfff)?String.fromCodePoint(cp):whole;});
 s=s.replace(/\[\[([^\[\]\n>]+?)(?:>[^\[\]\n]+)?\]\]/g,'$1');
 if(/^\s*\|/.test(s)){
   const cells=s.split('|').slice(1).filter(x=>x.trim()&&!/^[hfc]$/.test(x.trim())).map(x=>x.replace(/^(?:(?:CENTER|LEFT|RIGHT|TOP|MIDDLE|BOTTOM):)+/i,'').replace(/''+/g,'').trim()).filter(Boolean);
   if(cells.length)s=cells.join(' / ');
 }
 s=s.replace(/^(?:(?:CENTER|LEFT|RIGHT):)+/i,'').replace(/''+/g,'');
 return stripLeadingBoxMarker(s);
}

// Only non-ASCII visible Unicode characters, not ASCII Wiki delimiters,
// control characters, whitespace or invisible formatting characters.
export function decodePlainTitleEntities(value){
 return String(value??'').replace(/&#(x[0-9a-f]+|\d+);/gi,(whole,n)=>{
  const cp=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);
  if(!Number.isInteger(cp)||cp<0xa0||cp>0x10ffff||cp>=0xd800&&cp<=0xdfff)return whole;
  const ch=String.fromCodePoint(cp);
  return /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u.test(ch)?ch:whole;
 });
}
