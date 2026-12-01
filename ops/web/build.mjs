import {mkdir,cp,rm} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});await mkdir('dist/src',{recursive:true});
await cp('apps/web/index.html','dist/index.html');await cp('apps/web/app.js','dist/app.js');await cp('apps/web/style.css','dist/style.css');
for(const name of ['parser','policy','templates','audit','edit-preview','submission-status','operation','display-text','person-names','notice-schedule','content-edit'])await cp('src/'+name+'.js','dist/src/'+name+'.js');
for(const name of ['terms','privacy'])await cp('apps/web/'+name+'.html','dist/'+name+'.html');
