// Development-only R2 adapter. Inject the pinned AWS SDK commands and authenticated server client.
// No credentials, browser access, or production wiring.
export function createPromotionStorage(s3,bucket,{HeadObjectCommand,CopyObjectCommand}){
 const valid=(key,prefix)=>typeof key==='string'&&key.startsWith(prefix)&&/^([a-z-]+)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.test(key);
 async function head(key){
  if(!valid(key,'photos/')&&!valid(key,'direct-staging/'))throw Error('Invalid key');
  try{const h=await s3.send(new HeadObjectCommand({Bucket:bucket,Key:key}));return {bytes:h.ContentLength,mime:h.ContentType,etag:h.ETag};}
  catch(e){if(e?.$metadata?.httpStatusCode===404)return null;throw e;}
 }
 async function copy(source,target,etag){
  if(!valid(source,'direct-staging/')||!valid(target,'photos/')||source.slice(15)!==target.slice(7)||!etag)throw Error('Invalid promotion');
  await s3.send(new CopyObjectCommand({Bucket:bucket,Key:target,CopySource:encodeURIComponent(bucket)+'/'+source.split('/').map(encodeURIComponent).join('/'),CopySourceIfMatch:etag,MetadataDirective:'COPY'}));
 }
 return {head,copy};
}
