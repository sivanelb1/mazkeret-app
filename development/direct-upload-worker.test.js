// Run with node --experimental-default-type=module development/direct-upload-worker.test.js
import {promoteUpload} from './direct-upload-worker.js';
import assert from 'node:assert/strict';
const good={bytes:10,mime:'image/jpeg',etag:'abc'};
let locked=false, uncertain=false;
let final=null, copies=0, commits=0, releases=0, committed=false, fail=true;
const adapter={claim:async()=>{if(locked)return null;locked=true;return {id:1};},inspect:async()=>({authorized:true,reserved:!committed,committed,bytes:10,mime:'image/jpeg',stagingKey:'direct-staging/x',finalKey:'photos/x'}),head:async k=>k==='photos/x'?final:good,authorizeCopy:async()=>true,reserveWrite:async()=>true,copy:async()=>{copies++;final=good;if(fail){fail=false;throw Error('lost response');}},commit:async()=>{commits++;committed=true;return true;},release:async()=>{releases++;locked=false;},markUncertain:async()=>{uncertain=true;}};
await assert.rejects(promoteUpload(adapter,'x'),/lost response/);
assert.equal(uncertain,true);
assert.equal((await promoteUpload(adapter,'x')).state,'busy');
// Simulate an authorized recovery worker confirming the copy has finished.
locked=false;
assert.equal((await promoteUpload(adapter,'x')).state,'ready');
assert.equal((await promoteUpload(adapter,'x')).state,'ready');
assert.equal(copies,1);assert.equal(commits,1);assert.equal(releases,2);
assert.equal((await promoteUpload({...adapter,claim:async()=>null},'x')).state,'busy');
console.log('Promotion recovery and exclusive claim tests passed');
