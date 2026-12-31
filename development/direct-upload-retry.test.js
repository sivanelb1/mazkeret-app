// Mock regression tests; no real uploads. Snapshot of app.js retry functions.
const assert=(v,m)=>{if(!v)throw Error(m);};
async function test(){const cases=[{name:'already ready',state:'ready',finish:0,prepare:0},{name:'reserved completed',state:'reserved',finish:1,prepare:0},{name:'reserved incomplete retry',state:'reserved',finish:2,prepare:1}];for(const c of cases){let finishes=0,prepares=0,puts=0;const user={id:'test'},transfer={},navigator={onLine:true},DIRECT_UPLOAD_ENABLED=true,t=x=>x,status=()=>{},waitForUploadConnection=async()=>{},uploadRequest=async()=>{puts++;return {ok:true};};const URL=class{constructor(href){this.href=href;this.protocol='https:';this.hostname='test.r2.cloudflarestorage.com';}};const r2=async action=>{if(action==='upload_status')return {state:c.state};if(action==='direct_prepare'){prepares++;return {url:'https://test.r2.cloudflarestorage.com/object',used:0};}if(action==='direct_finish'){finishes++;if(c.name==='reserved incomplete retry'&&finishes===1)throw Error('missing object');return {ok:true};}throw Error(action);};
async function directUpload(p,kind,file){
 const uid=user?.id;
 const active=()=>{if(!uid||user?.id!==uid||transfer?.cancelled)throw Error('Upload cancelled');};
 active();
 const prepared=await r2('direct_prepare',p,kind,null,{bytes:file.size,type:file.type});
 active();
 if(prepared.ready)return {ok:true};
 const url=new URL(prepared.url);
 if(url.protocol!=='https:'||!url.hostname.endsWith('.r2.cloudflarestorage.com'))throw Error('Invalid storage endpoint');
 let response;try{response=await uploadRequest(url.href,{'Content-Type':file.type,'If-None-Match':'*'},file,file.size,kind,'PUT');}catch(e){active();try{return await r2('direct_finish',p,kind);}catch{throw e;}}
 active();
 if(!response.ok&&response.status!==412)throw Error('Direct upload incomplete');
 const result=await r2('direct_finish',p,kind);
 return {...result,warning:prepared.used>=9000000000?9:prepared.used>=8000000000?8:null};
}
async function uploadWithRetry(p,kind,file,checkFirst=false){
 const uid=user.id;let last;
 for(let attempt=0;attempt<3;attempt++){
 if(transfer?.cancelled||user?.id!==uid)throw Error(t('הפעולה בוטלה.'));
 if(!attempt&&navigator.onLine===false){status(t("ממתין לחיבור ומנסה שוב…"));await waitForUploadConnection(0,uid);}
 if(attempt){status(t("ממתין לחיבור ומנסה שוב…"));await waitForUploadConnection(attempt*2000,uid);if(transfer?.cancelled||user?.id!==uid)throw Error('cancelled');
 try{const check=await r2('upload_status',p,kind);if(check.state==='ready')return {ok:true};if(check.state==='reserved'&&DIRECT_UPLOAD_ENABLED){try{return await r2('direct_finish',p,kind);}catch(e){last=e;if([401,403,429].includes(e.httpStatus))throw e;}}else if(check.state!=='missing')continue;}catch(e){last=e;continue;}}
 if(!attempt&&checkFirst){try{const check=await r2('upload_status',p,kind);if(check.state==='ready')return {ok:true};if(check.state==='reserved'&&DIRECT_UPLOAD_ENABLED){try{return await r2('direct_finish',p,kind);}catch(e){last=e;if([401,403,429].includes(e.httpStatus))throw e;}}else if(check.state!=='missing')continue;}catch(e){last=e;continue;}}
 try{return DIRECT_UPLOAD_ENABLED?await directUpload(p,kind,file):await r2('upload',p,kind,file);}catch(e){last=e;if([400,401,403,404,413,429].includes(e.httpStatus))throw e;}
 }
 try{if(user?.id===uid&&(await r2('upload_status',p,kind)).state==='ready')return {ok:true};}catch{}
 throw last||Error('Upload pending');
}

const result=await uploadWithRetry({id:'test'},'original',{size:1,type:'image/jpeg'},true);assert(result.ok,c.name);assert(finishes===c.finish&&prepares===c.prepare&&puts===c.prepare,c.name+' counts '+[finishes,prepares,puts]);}return cases.map(c=>c.name);}
test().then(console.log).catch(error=>{console.error(error);throw error;});
