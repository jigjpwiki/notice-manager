import {createWikiReader,WikiError} from './wiki.js';
import {parseMaster} from './parser.js';
try{
  const result=await createWikiReader().getMaster();
  const parsed=parseMaster(result.source);
  // Only aggregate counts; never emit page source, password, token or titles.
  const summary={connected:true,page:result.page,fetchedAt:result.fetchedAt,sections:parsed.sections.length,notices:parsed.notices.length,review:parsed.notices.filter(n=>n.issues.length).length,unknownHeadings:parsed.unknown.length};
  if(!summary.notices){console.error(JSON.stringify({...summary,error:'no_notices_parsed'}));process.exitCode=1;}else console.log(JSON.stringify(summary));
}catch(e){console.error(JSON.stringify({connected:false,error:e instanceof WikiError?e.code:'operation_failed'}));process.exitCode=1;}
