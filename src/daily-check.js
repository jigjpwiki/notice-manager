import {createWikiReader,WikiError} from './wiki.js';
import {parseMaster} from './parser.js';
import {auditMaster} from './audit.js';
try{
  const snapshot=await createWikiReader().getMaster(),report=auditMaster(parseMaster(snapshot.source));
  const {entries,...summary}=report;
  console.log(JSON.stringify({...summary,fetchedAt:snapshot.fetchedAt}));
  if(!report.notices)process.exitCode=1;
}catch(e){console.error(JSON.stringify({mode:'read-only',error:e instanceof WikiError?e.code:'operation_failed'}));process.exitCode=1;}
