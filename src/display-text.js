// Presentation only: never mutate source, targets or fingerprints.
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
 return s.trim();
}
