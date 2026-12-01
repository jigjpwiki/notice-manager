import {readFile} from 'node:fs/promises';
import {parseMaster} from './parser.js';
const path=process.argv[2];
if(!path){console.error('Usage: npm run inspect -- /path/to/master.wiki');process.exitCode=1;}
else{
  const source=await readFile(path,'utf8');
  const result=parseMaster(source);
  console.log(JSON.stringify({sections:result.sections.length,notices:result.notices.length,formats:Object.fromEntries([...new Set(result.notices.map(n=>n.format))].map(f=>[f,result.notices.filter(n=>n.format===f).length])),review:result.notices.filter(n=>n.issues.length).map(n=>({title:n.title,issues:n.issues})),unknown:result.unknown,deadlineCandidates:result.notices.filter(n=>n.deadlineCandidates.length).length,protected:result.notices.filter(n=>n.protectedNotice).length},null,2));
}
