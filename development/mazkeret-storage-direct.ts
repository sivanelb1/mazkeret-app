import {createClient} from "npm:@supabase/supabase-js@2.49.4";
import {S3Client,GetObjectCommand,PutObjectCommand,DeleteObjectCommand,HeadObjectCommand} from "npm:@aws-sdk/client-s3@3.750.0";
import {getSignedUrl} from "npm:@aws-sdk/s3-request-presigner@3.750.0";
const allowedOrigins=new Set(["https://cozy-hummingbird-742939.netlify.app","https://testmazkeret.netlify.app","https://sivanelb1.github.io","https://mazkeret-app.pages.dev"]);
const baseCors={"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store"};
Deno.serve(async req=>{
 const origin=req.headers.get("Origin")||"";
 const cors={...baseCors,"Vary":"Origin",...(allowedOrigins.has(origin)?{"Access-Control-Allow-Origin":origin}:{})};
 const reply=(v:unknown,status=200)=>Response.json(v,{status,headers:cors});
 if(origin&&!allowedOrigins.has(origin))return reply({error:"origin forbidden"},403);
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return reply({error:"method"},405);
 try{
 const token=req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(!token)return reply({error:"unauthorized"},401);
 const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error}=await db.auth.getUser(token);
 if(error||!user)return reply({error:"unauthorized"},401);
 const multipart=req.headers.get("content-type")?.startsWith("multipart/form-data");
 if(multipart && Number(req.headers.get("content-length")||0)>51000000)return reply({error:"too large"},413);
 const form=multipart?await req.formData():null;
 const body=form?Object.fromEntries(form):await req.json();
 if(body.action==="preview_batch"){
 const ids=body.ids;
 if(!Array.isArray(ids)||ids.length<1||ids.length>24||ids.some(id=>typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)))return reply({error:"invalid ids"},400);
 const {data:members,error:me}=await db.from("album_members").select("album_id").eq("user_id",user.id);
 if(me)return reply({error:"membership unavailable"},503);
 const allowed=(members||[]).map(m=>m.album_id);if(!allowed.length)return reply({urls:{}});
 const {data:photos,error:pe}=await db.from("photos").select("id,album_id,albums!inner(deleted_at)").in("id",ids).in("album_id",allowed).is("deleted_at",null).is("albums.deleted_at",null);
 if(pe)return reply({error:"photos unavailable"},503);
 const authorized=new Map((photos||[]).map(p=>[p.id,p.album_id]));if(!authorized.size)return reply({urls:{}});
 const {data:objects,error:oe}=await db.from("r2_objects").select("photo_id,album_id,object_key").in("photo_id",[...authorized.keys()]).eq("kind","thumbnail").eq("state","ready");
 if(oe)return reply({error:"objects unavailable"},503);
 const s3=new S3Client({region:"auto",endpoint:"https://"+Deno.env.get("R2_ACCOUNT_ID")+".r2.cloudflarestorage.com",credentials:{accessKeyId:Deno.env.get("R2_ACCESS_KEY_ID")!,secretAccessKey:Deno.env.get("R2_SECRET_ACCESS_KEY")!},maxAttempts:1,requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED"});
 const urls:Record<string,string>={};for(const o of objects||[]){if(authorized.get(o.photo_id)!==o.album_id)continue;const budget=await db.rpc("r2_count_operation",{kind:"read"});if(budget.error||!budget.data)break;urls[o.photo_id]=await getSignedUrl(s3,new GetObjectCommand({Bucket:Deno.env.get("R2_BUCKET_NAME")!,Key:o.object_key}),{expiresIn:900});}
 return reply({urls});
 }
 if(body.action==="direct_capability"){
 const s3=new S3Client({region:"auto",endpoint:"https://"+Deno.env.get("R2_ACCOUNT_ID")+".r2.cloudflarestorage.com",credentials:{accessKeyId:Deno.env.get("R2_ACCESS_KEY_ID")!,secretAccessKey:Deno.env.get("R2_SECRET_ACCESS_KEY")!},maxAttempts:1,requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED"});
 const url=await getSignedUrl(s3,new PutObjectCommand({Bucket:Deno.env.get("R2_BUCKET_NAME")!,Key:"internal-probe/"+crypto.randomUUID(),ContentType:"image/jpeg",ContentLength:1,IfNoneMatch:"*"}),{expiresIn:60,signableHeaders:new Set(["content-type","content-length","if-none-match"])});
 const headers=new URL(url).searchParams.get("X-Amz-SignedHeaders")?.split(";")||[];
 const preflight=await fetch(url,{method:"OPTIONS",headers:{"Origin":origin||"https://sivanelb1.github.io","Access-Control-Request-Method":"PUT","Access-Control-Request-Headers":"content-type,if-none-match"}}).catch(()=>null);
 const result={sizeSigned:headers.includes("content-length"),typeSigned:headers.includes("content-type"),noOverwriteSigned:headers.includes("if-none-match"),corsOK:!!preflight?.ok&&preflight.headers.get("access-control-allow-origin")===(origin||"https://sivanelb1.github.io")&&["content-type","if-none-match"].every(h=>(preflight.headers.get("access-control-allow-headers")||"").toLowerCase().split(",").map(x=>x.trim()).includes(h)),enabled:false};
 if(Deno.env.get("R2_DIRECT_TEST")==="true"&&result.sizeSigned&&result.typeSigned&&result.noOverwriteSigned&&result.corsOK){
 const key="internal-probe/"+crypto.randomUUID();
 const probeBucket=Deno.env.get("R2_BUCKET_NAME")!;
 const signed=await getSignedUrl(s3,new PutObjectCommand({Bucket:probeBucket,Key:key,ContentType:"image/jpeg",ContentLength:1,IfNoneMatch:"*"}),{expiresIn:30,signableHeaders:new Set(["content-type","content-length","if-none-match"])});
 const put=(bytes:Uint8Array,type="image/jpeg")=>fetch(signed,{method:"PUT",headers:{"Content-Type":type,"If-None-Match":"*"},body:bytes,signal:AbortSignal.timeout(5000)});
 const checks={wrongSizeRejected:false,wrongTypeRejected:false,validAccepted:false,replayRejected:false,cleanup:false};
 try{
 const wrongSize=await put(new Uint8Array([1,2]));checks.wrongSizeRejected=[400,403].includes(wrongSize.status);
 const wrongType=await put(new Uint8Array([1]),"image/png");checks.wrongTypeRejected=[400,403].includes(wrongType.status);
 const valid=await put(new Uint8Array([1]));checks.validAccepted=valid.ok;
 const replay=await put(new Uint8Array([2]));checks.replayRejected=[409,412].includes(replay.status);
 }catch(e){console.warn("direct probe test failed",e?.name);}
 finally{try{await s3.send(new DeleteObjectCommand({Bucket:probeBucket,Key:key}));checks.cleanup=true;}catch{console.warn("direct probe cleanup failed");}}
 Object.assign(result,checks);
 }
 console.info("direct_capability",JSON.stringify(result));
 return reply(result);
 }
 const id=body.photo_id;
 if(typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return reply({error:"invalid id"},400);
 const {data:p,error:pe}=await db.from("photos").select("*").eq("id",id).maybeSingle();
 if(pe||!p)return reply({error:"not found"},404);
 const {data:m,error:me}=await db.from("album_members").select("user_id").eq("album_id",p.album_id).eq("user_id",user.id).maybeSingle();
 if(me||!m)return reply({error:"not found"},404);
 if(p.deleted_at){const {data:a,error:ae}=await db.from("albums").select("owner_id").eq("id",p.album_id).maybeSingle();if(ae||(p.uploader_id!==user.id&&a?.owner_id!==user.id)||body.action==="upload")return reply({error:"not found"},404);}
 const Bucket=Deno.env.get("R2_BUCKET_NAME")!;
 const s3=new S3Client({region:"auto",endpoint:"https://"+Deno.env.get("R2_ACCOUNT_ID")+".r2.cloudflarestorage.com",credentials:{accessKeyId:Deno.env.get("R2_ACCESS_KEY_ID")!,secretAccessKey:Deno.env.get("R2_SECRET_ACCESS_KEY")!},maxAttempts:1,requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED"});
 const kind=body.kind==="thumbnail"?"thumbnail":"original";
 if(body.action==="direct_prepare"||body.action==="direct_finish"){
 if(Deno.env.get("R2_DIRECT_ENABLED")!=="true")return reply({error:"direct disabled"},503);
 if(p.uploader_id!==user.id||p.deleted_at)return reply({error:"forbidden"},403);
 const {data:album,error:ae}=await db.from("albums").select("id").eq("id",p.album_id).is("deleted_at",null).maybeSingle();
 if(ae||!album)return reply({error:"not found"},404);
 if(body.action==="direct_prepare"){
 const bytes=body.bytes,type=body.type;
 if(!Number.isSafeInteger(bytes)||bytes<1||bytes>(kind==="thumbnail"?1000000:50000000)||typeof type!=="string"||!(/^image\/(jpeg|png|webp|gif|heic|heif|avif)$/.test(type)||(kind==="original"&&/^video\/(mp4|quicktime)$/.test(type))))return reply({error:"invalid file"},400);
 const {data:existing,error:lookup}=await db.from("r2_objects").select("*").eq("photo_id",id).eq("kind",kind).eq("album_id",p.album_id).eq("uploader_id",user.id).maybeSingle();
 if(lookup)return reply({error:"reservation unavailable"},503);
 if(existing?.state==="ready")return reply({ok:true,ready:true});
 // A direct reservation has a distinct key namespace and a fixed signing deadline.
 // Never renew a proxy reservation or extend a direct reservation's lifetime.
 if(existing&&(existing.state!=="reserved"||!existing.object_key.startsWith("photos/"+p.album_id+"/"+id+"/direct-")||Number(existing.bytes)!==bytes))return reply({error:"reservation pending"},409);
 if(kind==="original"&&type!==p.mime_type)return reply({error:"type mismatch"},400);
 const budget=await db.rpc("r2_count_operation",{kind:"write"});if(budget.error||!budget.data)return reply({error:"monthly upload operation limit"},429);
 const Key=existing?.object_key||"photos/"+p.album_id+"/"+id+"/direct-"+crypto.randomUUID();
 let used=null;
 if(!existing){const reservation=await db.rpc("r2_reserve",{k:Key,p:id,a:p.album_id,u:user.id,b:bytes,t:kind});if(reservation.error)return reply({error:"reservation failed"},409);used=reservation.data;}
 const {data:reserved,error:re}=await db.from("r2_objects").select("created_at,state").eq("object_key",Key).maybeSingle();
 if(re||reserved?.state!=="reserved")return reply({error:"reservation unavailable"},409);
 const signingDate=new Date();
 const expiresIn=Math.min(120,Math.floor((Date.parse(reserved.created_at)+120000-signingDate.getTime())/1000)-2);
 if(!Number.isFinite(expiresIn)||expiresIn<5)return reply({error:"reservation expired"},409);
 const url=await getSignedUrl(s3,new PutObjectCommand({Bucket,Key,ContentType:type,ContentLength:bytes,IfNoneMatch:"*"}),{expiresIn,signingDate,signableHeaders:new Set(["content-type","content-length","if-none-match"])});
 const headers=new URL(url).searchParams.get("X-Amz-SignedHeaders")?.split(";")||[];
 if(!["content-type","content-length","if-none-match"].every(h=>headers.includes(h)))return reply({error:"unsafe signature"},503);
 return reply({url,used,expiresIn});
 }
 const {data:obj,error:oe}=await db.from("r2_objects").select("*").eq("photo_id",id).eq("kind",kind).eq("album_id",p.album_id).eq("uploader_id",user.id).maybeSingle();
 if(oe||!obj)return reply({error:"not found"},404);
 if(obj.state==="ready")return reply({ok:true});
 if(obj.state!=="reserved"||!obj.object_key.startsWith("photos/"+p.album_id+"/"+id+"/direct-"))return reply({error:"invalid state"},409);
 const head=await s3.send(new HeadObjectCommand({Bucket,Key:obj.object_key}));
 if(head.ContentLength!==Number(obj.bytes))return reply({error:"size mismatch"},409);
 if(kind==="original"?head.ContentType!==p.mime_type:!/^image\/(jpeg|png|webp|gif|heic|heif|avif)$/.test(head.ContentType||""))return reply({error:"type mismatch"},409);
 const {data:updated,error:ue}=await db.from("r2_objects").update({state:"ready"}).eq("object_key",obj.object_key).eq("state","reserved").select("object_key").maybeSingle();
 if(ue)return reply({error:"finalization conflict"},409);
 if(!updated){const {data:current,error:ce}=await db.from("r2_objects").select("state").eq("object_key",obj.object_key).maybeSingle();if(ce||current?.state!=="ready")return reply({error:"finalization conflict"},409);}
 return reply({ok:true});
 }
 if(body.action==="upload_status"){
 if(p.uploader_id!==user.id||p.deleted_at)return reply({error:"forbidden"},403);
 const {data:existing,error:lookup}=await db.from("r2_objects").select("state").eq("photo_id",id).eq("kind",kind).maybeSingle();
 if(lookup)return reply({error:"status unavailable"},503);
 return reply({state:existing?.state||"missing"});
 }
 if(body.action==="upload"){
 if(p.uploader_id!==user.id)return reply({error:"forbidden"},403);
 const file=body.file;
 if(!(file instanceof File)||file.size<1||file.size>(kind==="thumbnail"?1000000:50000000)||!(/^image\/(jpeg|png|webp|gif|heic|heif|avif)$/.test(file.type)||(kind==="original"&&/^video\/(mp4|quicktime)$/.test(file.type))))return reply({error:"invalid file"},400);
 const budget=await db.rpc("r2_count_operation",{kind:"write"});if(budget.error||!budget.data)return reply({error:"monthly upload operation limit"},429);
 const Key="photos/"+p.album_id+"/"+id+"/"+crypto.randomUUID();
 const {data:used,error:reserve}=await db.rpc("r2_reserve",{k:Key,p:id,a:p.album_id,u:user.id,b:file.size,t:kind});
 if(reserve)return reply({error:reserve.message.includes("quota exceeded")?"quota exceeded":"reservation failed"},409);
 try{await s3.send(new PutObjectCommand({Bucket,Key,Body:new Uint8Array(await file.arrayBuffer()),ContentType:file.type}));
 const {error:e}=await db.from("r2_objects").update({state:"ready"}).eq("object_key",Key).eq("state","reserved");if(e)throw e;
 return reply({ok:true,used,warning:used>=9000000000?9:used>=8000000000?8:null});
 }catch{ return reply({error:"upload incomplete; reservation retained for reconciliation"},502);}
 }
 const {data:obj,error:oe}=await db.from("r2_objects").select("*").eq("photo_id",id).eq("kind",kind).eq("album_id",p.album_id).maybeSingle();
 if(oe||!obj)return reply({error:"not found"},404);
 if(body.action==="read"&&obj.state==="ready"){const budget=await db.rpc("r2_count_operation",{kind:"read"});if(budget.error||!budget.data)return reply({error:"monthly read link limit"},429);return reply({url:await getSignedUrl(s3,new GetObjectCommand({Bucket,Key:obj.object_key}),{expiresIn:900})});}
 if(body.action==="delete"){
 const {data:a}=await db.from("albums").select("owner_id").eq("id",p.album_id).maybeSingle();
 if(p.uploader_id!==user.id&&a?.owner_id!==user.id)return reply({error:"forbidden"},403);
 if(obj.state==="reserved")return reply({error:"upload pending"},409);
 if(obj.object_key.split("/").at(-1)?.startsWith("direct-")&&Date.now()<Date.parse(obj.created_at)+3600000)return reply({error:"upload cleanup pending"},409);
 const {error:e}=await db.from("r2_objects").update({state:"deleting"}).eq("object_key",obj.object_key);if(e)return reply({error:"delete failed"},500);
 await s3.send(new DeleteObjectCommand({Bucket,Key:obj.object_key}));
 const {error:d}=await db.from("r2_objects").delete().eq("object_key",obj.object_key);if(d)return reply({error:"cleanup pending"},500);
 return reply({ok:true});
 }
 return reply({error:"invalid action"},400);
 }catch(e){console.error("storage operation failed",e?.name);return reply({error:"request failed"},500);}
});