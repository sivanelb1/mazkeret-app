(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const albumMenu=document.querySelector('.album-menu');const closeAlbumMenu=()=>{albumMenu.open=false;};document.addEventListener('click',e=>{if(albumMenu.open&&!albumMenu.contains(e.target))closeAlbumMenu();});albumMenu.addEventListener('click',e=>{if(e.target.closest('.actions button'))closeAlbumMenu();});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&albumMenu.open){closeAlbumMenu();albumMenu.querySelector('summary').focus();}});
const node = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };

const dictionaries=window.MAZKERET_TRANSLATIONS;
let language='he';
try { language=localStorage.getItem('mazkeret-language')||'he'; } catch {}
const locales={he:'he-IL',en:'en-IL',ar:'ar-IL',ru:'ru-RU',fr:'fr-FR',am:'am-ET'};
if(!locales[language])language='he';
const locale=()=>locales[language];
const t=(key,...args)=>(dictionaries[key]?.[language]||key).replace(/\{(\d+)\}/g,(_,i)=>String(args[i]??''));
function applyLanguage(){
 document.documentElement.lang=language;document.documentElement.dir=['he','ar'].includes(language)?'rtl':'ltr';
 document.querySelectorAll('dialog').forEach(e=>e.dir=document.documentElement.dir);
 document.title=t('מזכרת — כל הזיכרונות שלנו');
 document.querySelectorAll('[data-i18n]').forEach(e=>e.textContent=t(e.dataset.i18n));document.querySelectorAll('[data-placeholder]').forEach(e=>e.placeholder=t(e.dataset.placeholder));
 document.querySelectorAll('[aria-label],[title]').forEach(e=>{for(const a of ['aria-label','title']){if(!e.hasAttribute(a))continue;const k='i18n'+(a==='title'?'Title':'Aria');if(!e.dataset[k])e.dataset[k]=e.getAttribute(a);if(dictionaries[e.dataset[k]])e.setAttribute(a,t(e.dataset[k]));}});
 for(const [id,key] of [['email-form','שליחת קוד כניסה'],['code-form','כניסה']]){const b=$(id).querySelector('button[type=submit]');if(!b.disabled)b.textContent=t(key);}
 $('language').value=language;$('language').setAttribute('aria-label',t('שפה'));
 $('prev-month').textContent=document.documentElement.dir==='rtl'?'❯':'❮';$('next-month').textContent=document.documentElement.dir==='rtl'?'❮':'❯';
}

const config = window.MAZKERET_CONFIG || {};
let client = null, user = null, albums = [], currentAlbum = null, photos = [], selectedDay = null, viewing = null;
let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1), loading = false;
const BUCKET = 'mazkeret-private';
const libraryFlights=new Map();const optionalLibraries={JSZip:'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',exifr:'https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/lite.umd.js',qrcode:'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js',jsQR:'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js'};
function loadLibrary(name){if(window[name])return Promise.resolve(window[name]);if(!libraryFlights.has(name)){const flight=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=optionalLibraries[name];script.onload=()=>window[name]?resolve(window[name]):reject(Error(name+' unavailable'));script.onerror=()=>{script.remove();reject(Error(name+' unavailable'));};document.head.append(script);}).catch(e=>{libraryFlights.delete(name);throw e;});libraryFlights.set(name,flight);}return libraryFlights.get(name);}
const isR2=p=>p.storage_path?.endsWith('.r2');
async function r2(action,p,kind='original',file=null){
 const session=ok(await client.auth.getSession()).session;
 if(!session)throw Error(t('שלחו קוד תחילה'));
 let body={action,photo_id:p.id,kind};
 const headers={Authorization:'Bearer '+session.access_token,apikey:config.key};
 if(file){const form=new FormData();for(const [k,v] of Object.entries(body))form.append(k,v);form.append('file',file,p.file_name);body=form;}else{headers['Content-Type']='application/json';body=JSON.stringify(body);}
 const response=file&&transfer?await uploadRequest(config.url+'/functions/v1/mazkeret-storage',headers,body,file.size,kind):await fetch(config.url+'/functions/v1/mazkeret-storage',{method:'POST',headers,body});
 const data=await response.json();if(!response.ok||data.error){const e=Error(data.error==='quota exceeded'?t('מכסת האחסון מלאה'):t('פעולה נכשלה'));e.httpStatus=response.status;throw e;}return data;
}
async function r2Url(p,kind='original'){return (await r2('read',p,kind)).url;}

const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const parseDay = (k) => { const [y,m,d] = k.split('-').map(Number); return new Date(y,m-1,d); };
const labelDay = (k) => parseDay(k).toLocaleDateString(locale(),{day:'numeric',month:'long',year:'numeric'});
const ok = (r) => { if (r.error) throw r.error; return r.data; };
const status = (m) => { $('status').textContent = m || ''; };
const action = (fn) => async (...args) => { try { await fn(...args); } catch (e) { console.error(e); status(t("שגיאה: ") + (e?.message || t("פעולה נכשלה"))); } };
const isPhoto = (p) => p.mime_type?.startsWith('image/');
let defaultMode='all', mode='all', query='', favorites=new Set(), selecting=false, selectedPhotos=new Set();
const hasTaggedLocation=p=>Boolean(p.place?.trim())&&p.latitude!=null&&p.longitude!=null&&Number.isFinite(Number(p.latitude))&&Number.isFinite(Number(p.longitude));
const current = () => (globalFavorites?favoritePhotos:photos).filter(p => (mode!=='map'||hasTaggedLocation(p)) && (!selectedDay || p.taken_on === selectedDay) && (mode!=='favorites'||favorites.has(p.id)) && (mode!=='memories'||(p.taken_on?.slice(5)===dateKey(new Date()).slice(5)&&p.taken_on?.slice(0,4)!==String(new Date().getFullYear()))) && (!query||[p.file_name,p.place,p.event_name,p.taken_on,...(p.people||[])].join(' ').toLocaleLowerCase().includes(query)));

function makeCover(album) {
  const url=coverUrl(album);
  $('album-cover').style.backgroundImage = url ? `url(${JSON.stringify(url)})` : '';
}
const albumCoverCache=new Map();let coverRun=0;
function coverUrl(a){if(!a)return '';const cached=albumCoverCache.get(user?.id+':'+a.id);const valid=cached&&cached.cover===a.cover_photo_id&&cached.until>Date.now();const local=photos.filter(p=>p.album_id===a.id&&isPhoto(p));const chosen=local.find(p=>p.id===a.cover_photo_id);if(chosen&&(chosen.thumbUrl||chosen.url))return chosen.thumbUrl||chosen.url;if(valid)return cached.url;if(a.cover_photo_id)return '';const p=local.find(p=>p.thumbUrl||p.url);return p?.thumbUrl||p?.url||'';}
async function loadAlbumCovers(){
 const run=++coverRun,uid=user?.id;if(!uid)return;
 const snapshot=albums.slice();const valid=new Set(snapshot.map(a=>uid+':'+a.id));for(const k of albumCoverCache.keys())if(!valid.has(k))albumCoverCache.delete(k);
 const pending=snapshot.filter(a=>{const c=albumCoverCache.get(uid+':'+a.id);return !c||c.cover!==a.cover_photo_id||c.until<Date.now();});
 for(let j=0;j<pending.length;j+=4){await Promise.all(pending.slice(j,j+4).map(async a=>{try{
 let p=a.cover_photo_id?ok(await client.from('photos').select('id,album_id,storage_path,thumbnail_path,mime_type').eq('album_id',a.id).eq('id',a.cover_photo_id).maybeSingle()):null;
 if(!p||!isPhoto(p))p=ok(await client.from('photos').select('id,album_id,storage_path,thumbnail_path,mime_type').eq('album_id',a.id).like('mime_type','image/%').order('taken_on',{ascending:false}).limit(1).maybeSingle());
 if(!p||run!==coverRun||user?.id!==uid)return;
 const existing=photos.find(x=>x.id===p.id)||previewCache.get(uid+':'+p.id);let url=existing?.previewUntil>Date.now()?(existing.thumbUrl||existing.url):null;
 if(!url){if(isR2(p)){url=p.thumbnail_path?await r2Url(p,'thumbnail').catch(()=>null):null;if(!url)url=await r2Url(p);}else{url=ok(await client.storage.from(BUCKET).createSignedUrl(p.thumbnail_path||p.storage_path,900)).signedUrl;}}
 if(run===coverRun&&user?.id===uid&&url){albumCoverCache.set(uid+':'+a.id,{cover:a.cover_photo_id,url,until:Date.now()+240000});const tile=[...$('album-tiles').children].find(x=>x.dataset.albumId===a.id);if(tile)tile.querySelector('.tile-pic').style.backgroundImage='url('+JSON.stringify(url)+')';if(currentAlbum?.id===a.id)makeCover(a);}
 }catch(e){console.debug(e);}}));if(run!==coverRun||user?.id!==uid)return;}
}
function renderTiles() {
  $('album-tiles').replaceChildren(...albums.map(a => {
    const btn = node('button', undefined, 'album-tile' + (a.id === currentAlbum?.id ? ' active' : ''));
    btn.dataset.albumId=a.id;const pic = node('div', undefined, 'tile-pic');const cached=albumCoverCache.get(user?.id+':'+a.id);if(cached&&cached.cover===a.cover_photo_id&&cached.until>Date.now())pic.style.backgroundImage='url('+JSON.stringify(cached.url)+')';
    const url=coverUrl(a);if(url)pic.style.backgroundImage=`url(${JSON.stringify(url)})`;
    btn.type='button';btn.setAttribute('aria-pressed',String(a.id===currentAlbum?.id));const caption=node('div',undefined,'album-tile-caption');caption.append(node('strong',a.name),node('small',a.owner_id===user?.id?t("האלבום שלי"):t("אלבום משותף")));btn.append(pic,caption);
    btn.addEventListener('click', action(async () => { if(loading)return;$('workspace').classList.remove('albums-page');globalFavorites=false;mode='all';$('view-mode').value=mode;currentAlbum = a; selectedDay = null; selectedPhotos.clear();selecting=false; await refresh(); }));
    return btn;
  }));
}
function renderCalendar() {
  loadJournalMonth().catch(console.debug);
  const parent = $('calendar'); parent.replaceChildren();
  $('month-label').textContent = month.toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
  for (const weekday of Array.from({length:7},(_,i)=>new Intl.DateTimeFormat(locale(),{weekday:'short'}).format(new Date(2024,0,7+i)))) parent.append(node('div',weekday,'weekday'));
  const year = month.getFullYear(), mon = month.getMonth();
  for (let i=0; i<new Date(year,mon,1).getDay(); i++) parent.append(node('div',undefined,'calendar-spacer'));
  for (let d=1;d<=new Date(year,mon+1,0).getDate();d++) {
    const k = dateKey(new Date(year,mon,d));
    const p = photos.find(p => p.taken_on === k && isPhoto(p) && (p.thumbUrl||p.url));
    const button = node('button',undefined,'day'+(p?' has-photo':' empty')+(selectedDay===k?' active':''));
    button.type = 'button'; button.setAttribute('aria-label',labelDay(k) + (p ? t(" עם תמונות") : ''));
    if (p) { const image=node('img'); image.src=p.thumbUrl||p.url; image.alt=''; image.loading='lazy'; button.append(image); }
    button.append(node('span',String(d)));button.dataset.journalDate=k;markJournalDay(button,k);
    button.addEventListener('click',()=>{ selectedDay = k; renderCalendar(); renderGallery(); });
    parent.append(button);
  }
}
function syncSelection(){const items=current(),count=items.filter(p=>selectedPhotos.has(p.id)).length;const he=language==='he';$('selection-bar').hidden=!selecting;$('multi-download-entry').hidden=selecting;$('selection-count').textContent=he?count+' נבחרו מתוך '+items.length:count+' of '+items.length+' selected';$('select-all-photos').textContent=count===items.length&&count?(he?'ביטול הכול':'Deselect all'):(he?'בחירת הכול':'Select all');$('download-selected').disabled=$('share-selected').disabled=!count;$('download-selected').textContent=t('הורדה')+' ('+count+')';$('share-selected').textContent=he?'שמירה למכשיר':'Save to device';$('gallery').classList.toggle('is-selecting',selecting);}
function togglePhotoSelection(p,tile){if(selectedPhotos.has(p.id))selectedPhotos.delete(p.id);else selectedPhotos.add(p.id);tile.classList.toggle('selected-photo',selectedPhotos.has(p.id));const mark=tile.querySelector('.selection-mark');mark.textContent=selectedPhotos.has(p.id)?'✓':'';mark.setAttribute('aria-pressed',String(selectedPhotos.has(p.id)));syncSelection();}
let galleryDensity=3;
$('gallery-density').onclick=()=>{galleryDensity=galleryDensity===3?2:galleryDensity===2?4:3;renderGallery();};function syncGalleryDensity(){$('gallery').style.setProperty('--gallery-columns',galleryDensity);$('gallery-density').textContent=galleryDensity+' × '+galleryDensity;$('gallery-density').setAttribute('aria-label',language==='he'?'שינוי גודל התמונות':'Change photo size');}
function renderGallery() {syncGalleryDensity();
  $('workspace').dataset.mode=mode;for(const [id,m] of [['tab-feed','all'],['tab-map','map'],['tab-calendar','dates'],['tab-plans','plans']]){$(id).classList.toggle('active',mode===m);$(id).setAttribute('aria-pressed',String(mode===m));} $('nav-home').classList.toggle('active',mode!=='favorites'&&mode!=='map'&&!$('workspace').classList.contains('albums-page'));$('nav-favorites').classList.toggle('active',mode==='favorites');$('nav-map').classList.toggle('active',mode==='map');$('nav-albums').classList.toggle('active',$('workspace').classList.contains('albums-page'));
  $('share-selected').hidden=!selecting;  $('calendar-heading').hidden=mode!=='dates'; $('calendar').hidden=mode!=='dates'; $('download-selected').hidden=!selecting; $('download-selected').textContent=t('הורדת נבחרים')+' ('+selectedPhotos.size+')'; $('select-mode').textContent=selecting?(language==='he'?'ביטול בחירה':'Cancel selection'):(language==='he'?'↓ בחירת תמונות להורדה':'↓ Select photos to download');$('select-mode').hidden=mode==='plans'||mode==='map';
  $('gallery-label').textContent = selectedDay ? t("הזיכרונות של {0}",labelDay(selectedDay)) : t("כל הזיכרונות");
  $('download-day').hidden = !selectedDay || !current().length;$('journal-day-open').hidden=mode!=='dates'||!selectedDay;
  const items = current(); syncSelection();renderMap(items); const grid=$('gallery'); grid.replaceChildren();$('plans-panel').hidden=mode!=='plans';grid.hidden=mode==='plans';if(mode==='plans'){loadPlans().catch(e=>{$('plans-list').textContent=e.message;});return;}
  if (!items.length) { grid.append(node('p',mode==='map'?t('תמונות עם מיקום: {0}',0):selectedDay?t("עדיין אין תמונות ביום הזה. אפשר להוסיף תמונות."):t("עוד לא העליתם זיכרונות לאלבום הזה."),'empty-note')); return; }
  const dateGrouped=mode==='dates';const groupKey=p=>mode==='people'?(p.people||[]).join(', '):mode==='places'?p.place:mode==='events'?p.event_name:mode==='dates'?p.taken_on:'';
  const ordered=dateGrouped?[...items].sort((a,b)=>String(b.taken_on||'').localeCompare(String(a.taken_on||''))||String(b.created_at||'').localeCompare(String(a.created_at||''))):['people','places','events'].includes(mode)?[...items].sort((a,b)=>(groupKey(a)||'').localeCompare(groupKey(b)||'')):items;
  grid.classList.toggle('memory-mosaic',mode==='all');let previous=null,photoIndex=0;
  for (const p of ordered) {
    const group=groupKey(p)||t('ללא סיווג'); if((dateGrouped||['people','places','events'].includes(mode))&&group!==previous){const heading=node('h3',dateGrouped&&/^\d{4}-\d{2}-\d{2}$/.test(group)?labelDay(group):group,'group-heading');grid.append(heading);previous=group;}
    const tile=node('div',undefined,'photo');tile.dataset.photoId=p.id;tile.id='gallery-photo-'+p.id;
    const view=node(p.mime_type.startsWith('video/')?'video':'img');
    const preview=isPhoto(p)?p.thumbUrl||p.url:p.url;if(preview)view.src=preview;else tile.classList.add('photo-pending');view.loading=photoIndex++<12?'eager':'lazy';view.decoding='async';view.addEventListener('error',async()=>{if(view.dataset.retried||!user||!view.isConnected)return;view.dataset.retried='1';try{const kind=isPhoto(p)&&p.thumbnail_path?'thumbnail':'original';const path=kind==='thumbnail'?p.thumbnail_path:p.storage_path;const url=isR2(p)?await r2Url(p,kind):ok(await client.storage.from(BUCKET).createSignedUrl(path,3600)).signedUrl;if(!view.isConnected)return;if(kind==='thumbnail')p.thumbUrl=url;else p.url=url;view.src=url;tile.classList.remove('photo-pending');}catch(e){console.debug(e);}});view.setAttribute('aria-label',p.file_name);
    if(view.tagName==='VIDEO'){view.muted=true;view.playsInline=true;view.preload='none';tile.append(node('span','▶','video-marker'));}
    view.addEventListener('click',()=>{if(!selecting)return openViewer(p);togglePhotoSelection(p,tile);}); if(selecting){tile.classList.toggle('selected-photo',selectedPhotos.has(p.id));const check=node('button',selectedPhotos.has(p.id)?'✓':'','selection-mark');check.type='button';check.setAttribute('aria-label',p.file_name);check.setAttribute('aria-pressed',String(selectedPhotos.has(p.id)));check.onclick=()=>togglePhotoSelection(p,tile);tile.append(check);}
    const button=node('button','↓','download-btn'); button.type='button'; button.setAttribute('aria-label',t("הורדת ")+p.file_name);
    button.addEventListener('click',action(()=>downloadOne(p)));
    const star=node('button',favorites.has(p.id)?'♥':'♡','favorite-btn');star.setAttribute('aria-label',t('מועדפים'));star.classList.toggle('is-favorite',favorites.has(p.id));star.onclick=action(async()=>{if(favorites.has(p.id)){ok(await client.from('photo_favorites').delete().eq('user_id',user.id).eq('photo_id',p.id));favorites.delete(p.id);}else{ok(await client.from('photo_favorites').insert({user_id:user.id,photo_id:p.id}));favorites.add(p.id);}if(mode==='favorites')renderGallery();else{star.textContent=favorites.has(p.id)?'♥':'♡';star.classList.toggle('is-favorite',favorites.has(p.id));}});
    tile.append(view,button,star);if(mode==='all'&&!selecting)tile.style.setProperty('--memory-ratio', ['4/5','1/1','5/4','3/4'][((photoIndex-1)%4)]); grid.append(tile);
  }
}
function render() {
  $('album-area').hidden = !currentAlbum;
  renderTiles(); if (!currentAlbum) return;
  $('album-name').textContent = currentAlbum.name;
  $('album-meta').textContent = t("{0} זיכרונות · {1} משתפים",photos.length,new Set(photos.map(p=>p.uploader_id)).size);
  $('regenerate').hidden = user?.id !== currentAlbum.owner_id; $('members-open').hidden=false;
  makeCover(currentAlbum); if(mode==='dates')renderCalendar(); renderGallery();
}
let checkingAlbum=false;
const metadataKey=rows=>JSON.stringify(rows.map(({url,thumbUrl,previewUntil,...p})=>p));
async function checkAlbumChanges(){
 if(checkingAlbum||loading||!user)return;checkingAlbum=true;
 const uid=user.id,aid=currentAlbum?.id;
 try{
 const [ar,pr,fr]=await Promise.all([client.from('albums').select('*').order('created_at',{ascending:false}),aid?client.from('photos').select('*').eq('album_id',aid).order('taken_on',{ascending:false}).order('created_at',{ascending:false}):{data:[]},client.from('photo_favorites').select('photo_id').eq('user_id',uid)]);const nextAlbums=ok(ar),nextPhotos=ok(pr),f=ok(fr);
 if(user?.id!==uid||currentAlbum?.id!==aid||loading||transfer||!$('viewer').hidden)return;
 if(metadataKey(nextAlbums)!==metadataKey(albums)||metadataKey(nextPhotos)!==metadataKey(photos)||f.length!==favorites.size||f.some(x=>!favorites.has(x.photo_id)))await refresh();
 }finally{checkingAlbum=false;}
}
const previewCache=new Map();let previewRun=0;
async function refresh() {
  if (!client || !user || loading) return;
  loading = true;
  try {
    const priorId = currentAlbum?.id;const uid=user.id,run=++previewRun;for(const p of photos)if(p.previewUntil>Date.now())previewCache.set(uid+':'+p.id,p);for(const [k,p] of previewCache)if(!k.startsWith(uid+':')||p.previewUntil<=Date.now())previewCache.delete(k);while(previewCache.size>1500)previewCache.delete(previewCache.keys().next().value);const priorPhotos=new Map(photos.map(p=>[p.id,p]));
    const favFlight=client.from('photo_favorites').select('photo_id').eq('user_id',uid).then(x=>x);const requestedId=priorId||sessionStorage.getItem('mazkeret-open-album');const photoQuery=id=>client.from('photos').select('*').eq('album_id',id).order('taken_on',{ascending:false}).order('created_at',{ascending:false});const photoFlight=requestedId?photoQuery(requestedId).then(x=>x):null;
    albums = ok(await client.from('albums').select('*').order('created_at',{ascending:false}));
    const requested = sessionStorage.getItem('mazkeret-open-album');
    currentAlbum = albums.find(a=>a.id===priorId) || albums.find(a=>a.id===requested) || albums[0] || null;
    if (currentAlbum) sessionStorage.setItem('mazkeret-open-album',currentAlbum.id);
    photos = currentAlbum ? ok(await (currentAlbum.id===requestedId&&photoFlight?photoFlight:photoQuery(currentAlbum.id))) : [];
    for(const p of photos){const old=priorPhotos.get(p.id)||previewCache.get(uid+':'+p.id);if(old&&old.storage_path===p.storage_path&&old.thumbnail_path===p.thumbnail_path){if(old.previewUntil>Date.now()){p.url=old.url;p.thumbUrl=old.thumbUrl;p.previewUntil=old.previewUntil;}}}
    mapCache=null;render();loadAlbumCovers().catch(console.debug);
    const batchPhotos=photos.slice(),aid=currentAlbum?.id;
    const alive=()=>run===previewRun&&user?.id===uid&&currentAlbum?.id===aid;
    const updatePreview=p=>{if(!alive())return;const url=p.thumbUrl||p.url;if(!url)return;previewCache.set(uid+':'+p.id,p);const tile=document.getElementById('gallery-photo-'+p.id);const media=tile?.querySelector('img,video');if(media&&media.getAttribute('src')!==url){media.src=url;tile.classList.remove('photo-pending');}if(p.id===currentAlbum?.cover_photo_id||(!currentAlbum?.cover_photo_id&&!$('album-cover').style.backgroundImage)){makeCover(currentAlbum);const cover=coverUrl(currentAlbum);const card=[...$('album-tiles').children].find(x=>x.dataset.albumId===aid);if(card&&cover)card.querySelector('.tile-pic').style.backgroundImage='url('+JSON.stringify(cover)+')';}};
    const pending=batchPhotos.filter(p=>!(p.previewUntil>Date.now()&&(p.thumbUrl||p.url)));
    const priority=new Set(current().slice(0,24).map(p=>p.id));const coverId=currentAlbum?.cover_photo_id;const rank=p=>p.id===coverId?2:priority.has(p.id)?1:0;pending.sort((a,b)=>rank(b)-rank(a));
    const loadPreviews=async()=>{let cursor=0;const worker=async()=>{while(alive()&&cursor<pending.length){const p=pending[cursor++];try{const thumb=isPhoto(p)&&p.thumbnail_path;let url;if(isR2(p)){if(thumb)url=await r2Url(p,'thumbnail').catch(()=>null);if(url)p.thumbUrl=url;else p.url=await r2Url(p);}else{if(thumb){const res=await client.storage.from(BUCKET).createSignedUrl(p.thumbnail_path,900);url=res.data?.signedUrl;if(url)p.thumbUrl=url;}if(!url)p.url=ok(await client.storage.from(BUCKET).createSignedUrl(p.storage_path,900)).signedUrl;}if(!alive())return;if(p.thumbUrl||p.url){p.previewUntil=Date.now()+600000;updatePreview(p);}}catch(e){console.debug(e);}}};await Promise.all(Array.from({length:Math.min(8,pending.length)},worker));if(alive()){makeCover(currentAlbum);renderTiles();if(mode==='dates')renderCalendar();if(mode==='map')renderMap(current());}};
    loadPreviews().catch(console.debug);
    const fav=await favFlight; if(!fav.error)favorites=new Set(fav.data.map(x=>x.photo_id));if(globalFavorites){favoritePhotos=favoritePhotos.filter(p=>favorites.has(p.id)&&albums.some(a=>a.id===p.album_id));for(const p of favoritePhotos){if(isR2(p)){try{p.url=await r2Url(p);p.thumbUrl=p.thumbnail_path?await r2Url(p,'thumbnail').catch(()=>p.url):p.url;}catch{p.url='';p.thumbUrl='';}}else{const r=await client.storage.from(BUCKET).createSignedUrl(p.storage_path,900);p.url=r.data?.signedUrl||'';}}favoritePhotos=favoritePhotos.filter(p=>p.url);}
    if(globalFavorites)render();else for(const tile of $('gallery').querySelectorAll('[data-photo-id]')){const star=tile.querySelector('.favorite-btn');if(star)star.textContent=favorites.has(tile.dataset.photoId)?'♥':'♡';}
  } finally { loading=false; }
}
async function session(loginLanguage=null) {
  const result = await client.auth.getUser();
  if(result.error && !/session missing/i.test(result.error.message)) throw result.error;
  if(user?.id!==result.data.user?.id)resetNotifications();user = result.data.user;
  $('login-panel').hidden = !!user; $('workspace').hidden=!user;document.body.classList.toggle('signed-in',!!user);const identity=$('identity');if(user)$('profile-settings').append(identity);else document.querySelector('.site-head').append(identity);
  $('logout').hidden=!user; $('user-email').textContent=user?.email||'';
  document.body.classList.remove('auth-checking');
  if(!user) return;
  const u=new URL(location.href);const requestToken=u.searchParams.get('request');if(requestToken){const result=ok(await client.rpc('mazkeret_request_join',{token:requestToken}));u.searchParams.delete('request');history.replaceState(null,'',u.pathname+u.search+u.hash);status(t(result==='pending'?'בקשת הצטרפות נשלחה':'כבר חברים באלבום'));}const token=u.searchParams.get('join') || sessionStorage.getItem('mazkeret-pending-invite');
  if(token){
    const id=ok(await client.rpc('join_album',{token}));
    sessionStorage.setItem('mazkeret-open-album',id);
    sessionStorage.removeItem('mazkeret-pending-invite');
    u.searchParams.delete('join');history.replaceState(null,'',u.pathname+u.search+u.hash);
    status(t("הצטרפת לאלבום המשותף!"));
  }
  const pref=await client.from('mazkeret_preferences').select('*').eq('user_id',user.id).maybeSingle();ok(pref);const firstProfile=!pref.data?.profile_intro_seen;
  avatarData=pref.data?.avatar_data||null;renderAvatar();if(pref.data){defaultMode=pref.data.view_mode||'all';mode=defaultMode; $('view-mode').value=mode; language=loginLanguage|| (locales[pref.data.language]?pref.data.language:language);}
  if(loginLanguage){language=loginLanguage;await savePreference();}try{localStorage.setItem('mazkeret-language',language)}catch{}applyLanguage();
  await refresh();loadNotifications().catch(console.debug);setTimeout(()=>openFriendLink().catch(console.warn),500);if(!localStorage.getItem('mazkeret-push-choice:'+user.id)){openPushSettings(true);}else if(localStorage.getItem('mazkeret-push-choice:'+user.id)==='yes'){restorePush(user.id).catch(console.warn);}if(firstProfile&&user){await loadOwnHandle();$('default-view').value=defaultMode;profileIntroUser=user.id;$('profile-intro').hidden=false;if(!$('profile-dialog').open&&!$('push-settings').open)$('profile-dialog').showModal();}
}
async function addAlbum() {
  const n=prompt(t("איך קוראים לטיול שלכם?"));if(!n?.trim())return;
  const id=ok(await client.rpc('create_album',{n:n.trim()}));
  currentAlbum={id};selectedDay=null;sessionStorage.setItem('mazkeret-open-album',id);
  await refresh();status(t("האלבום נוצר! עכשיו אפשר להזמין חברים."));
}
async function shareAlbum(rotate=false) {
  if (!currentAlbum) return;
  if (!/^https?:$/.test(location.protocol)) throw Error(t("יש לפרסם את האתר בכתובת HTTPS כדי לשתף קישור."));
  let token=currentAlbum.invite_token;
  if(rotate){
    if(!confirm(t("להחליף את קישור ההזמנה? הקישור הישן יפסיק לצרף משתתפים חדשים.")))return;
    token=ok(await client.rpc('rotate_album_invite',{a:currentAlbum.id}));currentAlbum.invite_token=token;
  }
  const u=new URL(new URL('./',location.href).href);u.searchParams.set('join',token);
  if(!rotate && navigator.share){try{await navigator.share({title:currentAlbum.name,url:u.toString()});return}catch(e){if(e.name==='AbortError')return;}}
  if(navigator.clipboard && window.isSecureContext){await navigator.clipboard.writeText(u.toString());status(t("קישור ההזמנה הועתק!"));}
  else prompt(t("העתיקו את הקישור הזה"),u.toString());
}
async function inferredDate(file){
  if(file.type.startsWith('image/')){await loadLibrary('exifr').catch(console.debug);
    try{const md=await window.exifr.parse(file,{pick:['DateTimeOriginal','CreateDate'],tiff:true,exif:true});
      const d=md?.DateTimeOriginal||md?.CreateDate;
      if(d instanceof Date && !Number.isNaN(d.getTime()))return dateKey(d);
    }catch(e){console.debug('EXIF not available',e);}
  }
  return dateKey(new Date(file.lastModified||Date.now()));
}
function mimeFor(file){
  if(file.type)return file.type;
  const ext=file.name.split('.').pop().toLowerCase();
  return ({heic:'image/heic',heif:'image/heif',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',mp4:'video/mp4',mov:'video/quicktime'})[ext]||'';
}
function extension(file,mime){
  const ext=file.name.split('.').pop().toLowerCase();
  if (/^(jpe?g|png|webp|gif|heic|heif|mov|mp4)$/.test(ext))return ext;
  return ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/quicktime':'mov'})[mime]||'bin';
}
async function thumbnail(file){
  if(!mimeFor(file).startsWith('image/'))return null;
  let bitmap;try{bitmap=await createImageBitmap(file);const scale=Math.min(1,320/Math.max(bitmap.width,bitmap.height));const c=document.createElement('canvas');c.width=Math.max(1,Math.round(bitmap.width*scale));c.height=Math.max(1,Math.round(bitmap.height*scale));const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(bitmap,0,0,c.width,c.height);return await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',0.65));}catch{return null;}finally{bitmap?.close();}
}
async function uploadFiles(files,metadata={}){return withTransfer('מעלה זיכרונות',files.length,files.reduce((n,f)=>n+f.size,0),()=>uploadBatch(files,metadata));}
async function uploadBatch(files,metadata={}){
  if(!currentAlbum || !files.length)return;
  const allowed=new Set(['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','image/avif','video/mp4','video/quicktime']);
  let uploaded=0,warning=0,failed=0,duplicates=0;
  const albumId=currentAlbum.id,uid=user.id;
  const candidates=new Set();const signature=(name,size,mime)=>JSON.stringify([name,size,mime]);
  for(let offset=0;;offset+=500){const rows=ok(await client.from('photos').select('file_name,file_size,mime_type').eq('album_id',albumId).order('id').range(offset,offset+499));for(const p of rows)candidates.add(signature(p.file_name,p.file_size,p.mime_type));if(rows.length<500)break;if(transfer?.cancelled||user?.id!==uid)return;}
  const duplicateLabel=(he,en)=>language==='he'?he:en;
  for(const f of files){
    if(transfer?.cancelled)break;
    const mime=mimeFor(f);
    if(!allowed.has(mime)||f.size>50000000||!f.size){status(t("דילגתי על {0}: פורמט לא נתמך או מעל 50MB",f.name));continue;}
    if(user?.id!==uid||currentAlbum?.id!==albumId)break;
    const sig=signature(f.name,f.size,mime);
    if(candidates.has(sig)&&!confirm(duplicateLabel('ייתכן שהקובץ כבר נמצא באלבום: ','This file may already be in the album: ')+f.name+'\n'+duplicateLabel('להעלות בכל זאת?','Upload anyway?'))){duplicates++;if(transfer){transfer.done++;transfer.bytes+=f.size;updateTransfer();}continue;}
    const id=crypto.randomUUID(),path=`${albumId}/${uid}/${id}.r2`;const [taken_on,small]=await Promise.all([metadata.date||selectedDay||inferredDate(f),thumbnail(f)]);if(transfer?.cancelled)break;
    const p={id,album_id:currentAlbum.id,uploader_id:user.id,storage_path:path,file_name:f.name,mime_type:mime,file_size:f.size,taken_on};if(metadata.event)p.event_name=metadata.event;if(metadata.people?.length)p.people=metadata.people;if(metadata.location){p.place=metadata.location.label;p.latitude=metadata.location.lat;p.longitude=metadata.location.lng;}
    status(t("מעלה {0}/{1}: {2}",uploaded+1,files.length,f.name));
    // Metadata must exist before the server can authorize an upload.
    p.thumbnail_path=small?path+'.thumb.jpg':null;
    let result;try{ok(await client.from('photos').insert(p));}catch(e){failed++;console.warn('Photo metadata unavailable',e);break;}
    try{result=await r2('upload',p,'original',new File([f],f.name,{type:mime}));}catch(e){failed++;try{ok(await client.rpc('mazkeret_delete_photo',{p:p.id}));}catch(cleanupError){console.warn('Upload cleanup requires verification',cleanupError);break;}if(transfer?.cancelled||navigator.onLine===false||e.httpStatus===413||e.httpStatus===401||e.httpStatus===403||e.httpStatus===409)break;continue;}
    warning=Math.max(warning,result.warning||0);uploaded++;candidates.add(sig);if(transfer){transfer.done++;transfer.bytes+=f.size;updateTransfer();}
    if(small&&!transfer?.cancelled)try{const thumb=await r2('upload',p,'thumbnail',small);warning=Math.max(warning,thumb.warning||0);}catch(e){console.warn('Thumbnail unavailable');}
  }
  await refresh();status(t("הועלו {0} קבצים בהצלחה.",uploaded)+(duplicates?' · '+duplicateLabel('כפילויות שדולגו: ','Possible duplicates skipped: ')+duplicates:'')+(failed||transfer?.cancelled?' · '+t('הועלו {0} מתוך {1}',uploaded,files.length)+' · '+t(transfer?.cancelled?'הפעולה בוטלה.':'פעולה נכשלה'):'')+(warning?' · '+t('האחסון מתקרב למגבלה: {0}GB',warning):''));
}
async function getBlob(p){let blob;if(!isR2(p)){blob=ok(await client.storage.from(BUCKET).download(p.storage_path));}else{const response=await fetch(await r2Url(p),{signal:transfer?.controller.signal});if(!response.ok)throw Error(t('פעולה נכשלה'));if(response.body&&transfer){const reader=response.body.getReader(),chunks=[];let n=0;while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);n+=value.length;updateTransfer(n);}blob=new Blob(chunks,{type:p.mime_type});}else blob=await response.blob();}if(transfer){transfer.done++;transfer.bytes+=blob.size;updateTransfer();}return blob;}

function saveBlob(blob,name){
  const url=URL.createObjectURL(blob),anchor=node('a');anchor.href=url;anchor.download=name;
  document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
async function downloadOne(p){return withTransfer('מוריד זיכרונות',1,p.file_size,()=>downloadSingle(p));}
async function downloadSingle(p){
  status(t("מכין הורדה..."));const b=await getBlob(p),file=new File([b],p.file_name,{type:p.mime_type});
  if(navigator.canShare?.({files:[file]})){
    try{await navigator.share({files:[file],title:p.file_name});status(t("הקובץ נשלח לתפריט השיתוף."));return;}
    catch(e){if(e.name==='AbortError'){status(t("הפעולה בוטלה."));return;}}
  }
  saveBlob(b,p.file_name);status(t("ההורדה התחילה. באייפון אפשר להשתמש בשיתוף > שמירת תמונה."));
}
async function downloadZip(list){return withTransfer('מוריד זיכרונות',list.length,list.reduce((n,p)=>n+p.file_size,0),()=>downloadBatch(list));}
async function downloadBatch(list){
  if(!list.length){status(t("אין תמונות להורדה."));return;}
  const size=list.reduce((n,p)=>n+p.file_size,0);
  if(size>250*1024*1024){status(t("האלבום גדול מ־250MB. כרגע כדאי להוריד אותו בחלקים לפי ימים."));return;}
  await loadLibrary('JSZip').catch(()=>{throw Error(t("ספריית ההורדה אינה זמינה."));});
  const zip=new JSZip();
  for(let i=0;i<list.length;i++){
    if(transfer?.cancelled)throw Error(t('הפעולה בוטלה.'));const p=list[i];status(t("מכין חבילה: {0}/{1}",i+1,list.length));
    const dir=zip.folder(p.taken_on);dir.file(p.id.slice(0,8)+'-'+p.file_name,await getBlob(p));
  }
  if(transfer?.cancelled)throw Error(t('הפעולה בוטלה.'));$('transfer-detail').textContent=t('מכין חבילה');const archive=await zip.generateAsync({type:'blob',compression:'STORE'},m=>{$('transfer-progress').value=m.percent;});if(transfer?.cancelled)throw Error(t('הפעולה בוטלה.'));saveBlob(archive,`mazkeret-${currentAlbum.name.slice(0,50)}.zip`);
  status(t("קובץ ZIP מוכן להורדה."));
}
let viewerDirection=0,viewerDrag=0;const viewerWarm=new Map();
function warmViewer(p){if(!p||!isPhoto(p)||viewerWarm.has(p.id))return;const url=p.url||p.thumbUrl;if(!url)return;const img=new Image();img.src=url;viewerWarm.set(p.id,img);while(viewerWarm.size>6)viewerWarm.delete(viewerWarm.keys().next().value);}
function openViewer(p){
  viewing=p; zoom=1; $('edit-dialog').hidden=true; $('viewer').scrollTop=0; $('comment-text').value=''; $('viewer-content').replaceChildren(); const sequence=mapSequence(); const idx=sequence.findIndex(x=>x.id===p.id); $('viewer-count').textContent=(idx+1)+' / '+sequence.length; $('viewer-prev').disabled=idx<=0; $('viewer-next').disabled=idx<0||idx>=sequence.length-1;
  const media=node(p.mime_type.startsWith('video/')?'video':'img');
  if(p.url||p.thumbUrl)media.src=p.url||p.thumbUrl;if(isR2(p)&&(!p.url||!(p.previewUntil>Date.now())))r2Url(p).then(url=>{if(viewing?.id===p.id&&media.isConnected&&media.src!==url)media.src=url;}).catch(()=>{});else if(!p.url)client.storage.from(BUCKET).createSignedUrl(p.storage_path,900).then(r=>{if(viewing?.id===p.id&&r.data?.signedUrl)media.src=r.data.signedUrl;}).catch(console.debug);
  if(media.tagName==='VIDEO'){media.controls=true;media.autoplay=false;media.playsInline=true;media.preload='metadata';}
  media.alt=p.file_name; $('viewer-content').append(media);if(viewerDirection&&!matchMedia('(prefers-reduced-motion: reduce)').matches)media.animate([{translate:(viewerDirection*35)+'% 0',opacity:.65},{translate:'0 0',opacity:1}],{duration:240,easing:'cubic-bezier(.2,.75,.25,1)'});viewerDirection=0;viewerDrag=0;warmViewer(sequence[idx-1]);warmViewer(sequence[idx+1]);
  $('viewer-name').textContent=p.file_name;$('viewer').hidden=false; $('photo-info').textContent=[p.taken_on,p.created_at?.slice(0,10),p.place,p.event_name,...(p.people||[])].filter(Boolean).join(' · '); action(loadComments)(p); setupPhoto(p);
}
function closeViewer(){$('edit-dialog').hidden=true;$('viewer').hidden=true;$('viewer-content').replaceChildren();viewing=null;viewerWarm.clear();viewerDirection=0;viewerDrag=0;}

let pendingEmail = '';
function authError(e){
  console.error(e);
  const msg=e?.message||t("שגיאה לא ידועה");
  $('error-message').textContent = (/rate|too many|429/i.test(msg)?t("נשלחו יותר מדי בקשות. המתינו מעט ונסו שוב. "): /expired|invalid.*token|otp/i.test(msg)?t("בדקו שהקוד נכון ובתוקף. "): t("לא ניתן להשלים את הבקשה. נסו שוב. "))+msg;
  $('error-dialog').showModal();
}
$('error-close').onclick=()=>$('error-dialog').close();
const resendDelay=60;
let resendAt=0, resendBusy=false;
function updateResend(){
 const seconds=Math.max(0,Math.ceil((resendAt-Date.now())/1000));
 const b=$('code-resend'); b.disabled=resendBusy||seconds>0||!pendingEmail;
 b.textContent=resendBusy?t('שולח קוד…'):seconds?t('שליחה מחדש בעוד {0} שניות',seconds):t('שליחת קוד מחדש');
}
function backToHome(){if(resendBusy)return; $('code-dialog').close();$('otp').value='';$('email').focus();}
$('code-back').onclick=backToHome;
async function sendCode(email){
 const redirect=new URL('./auth-language/'+language,location.href).href;
 ok(await client.auth.signInWithOtp({email,options:{shouldCreateUser:true,data:{language},emailRedirectTo:redirect}}));
 resendAt=Date.now()+resendDelay*1000;pendingEmail=email;updateResend();
}
$('code-resend').onclick=async()=>{
 if(resendBusy||Date.now()<resendAt||!pendingEmail)return;
 resendBusy=true;updateResend();$('code-back').disabled=true;
 try{await sendCode(pendingEmail);$('otp').value='';$('code-message').textContent=t('קוד חדש נשלח לכתובת {0}',pendingEmail);$('otp').focus();}
 catch(e){if(e.status===429||/rate|seconds/i.test(e.message||''))resendAt=Date.now()+resendDelay*1000;authError(e);}
 finally{resendBusy=false;$('code-back').disabled=false;updateResend();}
};
setInterval(updateResend,250);
function authSubmit(id, busy, fn){
  $(id).addEventListener('submit',async e=>{
    e.preventDefault();const b=e.currentTarget.querySelector('button[type=submit]');
    if(b.disabled)return;const original=b.textContent;b.disabled=true;b.textContent=t(busy);
    try{if(!client)throw Error(t("החיבור לשרת אינו זמין"));await fn();}catch(err){authError(err);}finally{b.disabled=false;b.textContent=t(id==='email-form'?'שליחת קוד כניסה':'כניסה');}
  });
}
authSubmit('email-form',"שולח קוד…",async()=>{
  const email=$('email').value.trim();
  if(email===pendingEmail && Date.now()<resendAt){$('code-dialog').showModal();updateResend();return;}
  await sendCode(email);
  pendingEmail=email;$('otp').value='';$('code-message').textContent=t("קוד כניסה נשלח לכתובת {0}. בדקו גם את תיקיית הספאם.",email);
  $('code-dialog').showModal();$('otp').focus();
});
authSubmit('code-form',"מאמת קוד…",async()=>{
  if(resendBusy)return;
  if(!pendingEmail)throw Error(t("שלחו קוד תחילה"));
  ok(await client.auth.verifyOtp({email:pendingEmail,token:$('otp').value.trim(),type:'email'}));
  $('code-dialog').close();$('otp').value='';pendingEmail='';resendAt=0;updateResend();await session(language);status(t("התחברת בהצלחה!"));
});
$('logout').addEventListener('click',action(async()=>{await disablePush(true);ok(await client.auth.signOut());location.reload();}));
$('new-album').addEventListener('click',action(addAlbum));
$('share').addEventListener('click',action(()=>shareAlbum(false)));
$('regenerate').addEventListener('click',action(()=>shareAlbum(true)));
let pendingUploadFiles=[],pendingUploadUrls=[],uploadLocation=null,uploadSearchRun=0,uploadSearchTimer;function clearUploadDraft(){pendingUploadUrls.forEach(URL.revokeObjectURL);pendingUploadUrls=[];pendingUploadFiles=[];$('upload-preview').replaceChildren();$('upload-submit').disabled=true;}function renderUploadDraft(){pendingUploadUrls.forEach(URL.revokeObjectURL);pendingUploadUrls=[];const grid=$('upload-preview');grid.replaceChildren();pendingUploadFiles.forEach((f,i)=>{const tile=node('div',undefined,'upload-preview-tile');if(f.type.startsWith('image/')){const img=node('img');const url=URL.createObjectURL(f);pendingUploadUrls.push(url);img.src=url;img.alt=f.name;tile.append(img);}else tile.append(node('span',f.name));const b=node('button','×');b.type='button';b.setAttribute('aria-label',t('הסרה'));b.onclick=()=>{pendingUploadFiles.splice(i,1);renderUploadDraft();};tile.append(b);grid.append(tile);});$('upload-submit').disabled=!pendingUploadFiles.length;$('upload-count').textContent=String(pendingUploadFiles.length);} $('upload').addEventListener('click',()=>{if(!currentAlbum)return;clearUploadDraft();uploadLocation=null;uploadSearchRun++;for(const id of ['upload-date','upload-place','upload-event','upload-people'])$(id).value='';$('upload-place-results').replaceChildren();$('upload-album').replaceChildren(...albums.map(a=>new Option(a.name,a.id)));$('upload-album').value=currentAlbum.id;$('upload-count').textContent='0';$('upload-dialog').showModal();});$('upload-pick').onclick=()=>$('file-input').click();$('upload-close').onclick=()=>$('upload-dialog').close();$('upload-dialog').addEventListener('close',clearUploadDraft);$('upload-submit').onclick=action(async()=>{const files=[...pendingUploadFiles],album=albums.find(a=>a.id===$('upload-album').value);if(!files.length||!album||!user)return;if($('upload-place').value.trim()&&!uploadLocation){$('upload-place-results').textContent=t('בחרו מיקום מהרשימה');return;}const metadata={date:$('upload-date').value,event:$('upload-event').value.trim(),people:[...new Set($('upload-people').value.split(',').map(x=>x.trim().replace(/^@/,'')).filter(Boolean))],location:uploadLocation};$('upload-dialog').close();if(currentAlbum?.id!==album.id){currentAlbum=album;selectedDay=null;}await uploadFiles(files,metadata);});
$('file-input').addEventListener('change',action(async(e)=>{const files=[...e.target.files];e.target.value='';if($('upload-dialog').open){pendingUploadFiles.push(...files);renderUploadDraft();}else await uploadFiles(files);}));
$('prev-month').addEventListener('click',()=>{month=new Date(month.getFullYear(),month.getMonth()-1,1);renderCalendar();});
$('next-month').addEventListener('click',()=>{month=new Date(month.getFullYear(),month.getMonth()+1,1);renderCalendar();});
function jumpCalendar(y,m){month=new Date(y,m,1);selectedDay=null;selectedPhotos.clear();selecting=false;renderCalendar();renderGallery();}
$('calendar-today').onclick=()=>{const now=new Date();jumpCalendar(now.getFullYear(),now.getMonth());};
$('month-label').onclick=()=>{const select=$('month-picker-month');select.replaceChildren();for(let m=0;m<12;m++){const opt=node('option',new Intl.DateTimeFormat(locale(),{month:'long'}).format(new Date(2024,m,1)));opt.value=m;select.append(opt);}select.value=month.getMonth();$('month-picker-year').value=month.getFullYear();$('month-picker-dialog').showModal();};
$('month-picker-cancel').onclick=()=> $('month-picker-dialog').close();
$('month-picker-form').onsubmit=e=>{e.preventDefault();const y=Number($('month-picker-year').value),m=Number($('month-picker-month').value);if(!Number.isInteger(y)||y<1900||y>2200||m<0||m>11)return;$('month-picker-dialog').close();jumpCalendar(y,m);};
let calendarSwipe=null,calendarSwipeAt=0;const calendarSurface=$('calendar');calendarSurface.addEventListener('touchstart',e=>{calendarSwipe=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null;},{passive:true});calendarSurface.addEventListener('touchcancel',()=>calendarSwipe=null);calendarSurface.addEventListener('touchend',e=>{const start=calendarSwipe;calendarSwipe=null;if(!start||!e.changedTouches.length)return;const dx=e.changedTouches[0].clientX-start.x,dy=e.changedTouches[0].clientY-start.y;if(Math.abs(dx)<55||Math.abs(dx)<Math.abs(dy)*1.5)return;calendarSwipeAt=Date.now();const delta=(dx>0?1:-1)*(document.documentElement.dir==='rtl'?1:-1);jumpCalendar(month.getFullYear(),month.getMonth()+delta);},{passive:true});calendarSurface.addEventListener('click',e=>{if(Date.now()-calendarSwipeAt<350){e.preventDefault();e.stopImmediatePropagation();}},true);

$('show-all').addEventListener('click',()=>{selectedDay=null;renderCalendar();renderGallery();});
$('download-all').addEventListener('click',action(()=>downloadZip(photos)));
$('download-day').addEventListener('click',action(()=>downloadZip(current())));
$('viewer-close').addEventListener('click',closeViewer);
$('viewer').addEventListener('click',(e)=>{if(e.target===$('viewer'))closeViewer();});
$('viewer-download').addEventListener('click',action(async()=>{if(viewing)await downloadOne(viewing);}));
document.addEventListener('keydown',(e)=>{if(e.key==='Escape')closeViewer();});

async function savePreference(){if(user)ok(await client.from('mazkeret_preferences').upsert({user_id:user.id,language,view_mode:defaultMode}));}
$('view-mode').onchange=()=>{globalFavorites=false;mode=$('view-mode').value;selectedDay=null;selectedPhotos.clear();renderGallery();};
$('select-mode').onclick=()=>{selecting=!selecting;selectedPhotos.clear();renderGallery();};$('selection-cancel').onclick=()=>{selecting=false;selectedPhotos.clear();renderGallery();};$('select-all-photos').onclick=()=>{const items=current(),all=items.every(p=>selectedPhotos.has(p.id));selectedPhotos.clear();if(!all)for(const p of items)selectedPhotos.add(p.id);renderGallery();};
$('download-selected').onclick=()=> $('share-selected').click();
function stepViewer(delta){if(!viewing)return;const list=mapSequence(),i=list.findIndex(p=>p.id===viewing.id);if(i>=0&&list[i+delta]){viewerDirection=delta;openViewer(list[i+delta]);}}
$('viewer-prev').onclick=()=>stepViewer(-1);$('viewer-next').onclick=()=>stepViewer(1);
$('viewer-comment').onclick=()=>{$('comment-text').scrollIntoView({block:'nearest'});$('comment-text').focus();};$('viewer-favorite').onclick=action(async()=>{const p=viewing;if(!p)return;if(favorites.has(p.id)){ok(await client.from('photo_favorites').delete().eq('photo_id',p.id).eq('user_id',user.id));favorites.delete(p.id);}else{ok(await client.from('photo_favorites').insert({user_id:user.id,photo_id:p.id}));favorites.add(p.id);}if(viewing?.id===p.id){$('viewer-favorite').classList.toggle('is-favorite',favorites.has(p.id));$('viewer-favorite').setAttribute('aria-pressed',String(favorites.has(p.id)));}renderGallery();});$('viewer-share').onclick=action(async()=>{if(viewing)await downloadOne(viewing);});for(const [id,target] of [['viewer-place','edit-place'],['viewer-people','edit-people'],['viewer-event','edit-event']])$(id).onclick=()=>{if(!viewing||!canEdit(viewing))return;openInlineEdit(id==='viewer-place'?'place':id==='viewer-people'?'people':'event');if(id!=='viewer-place')$(target).focus();};document.addEventListener('keydown',e=>{if(!viewing||document.querySelector('dialog[open]')||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();stepViewer(e.key==='ArrowLeft'?-1:1);}});

let swipeStart=null;const swipeStage=$('viewer-content');function resetSwipe(){const media=swipeStage.firstElementChild;if(media&&viewerDrag){media.animate([{translate:viewerDrag+'px 0'},{translate:'0 0'}],{duration:180,easing:'ease-out'});media.style.translate='';}viewerDrag=0;swipeStart=null;}
swipeStage.addEventListener('touchstart',e=>{if(e.touches.length!==1||zoom>1||e.target.tagName==='VIDEO'){resetSwipe();return;}swipeStart=[e.touches[0].clientX,e.touches[0].clientY,performance.now()];},{passive:true});
swipeStage.addEventListener('touchmove',e=>{if(!swipeStart||e.touches.length!==1||zoom>1){resetSwipe();return;}const dx=e.touches[0].clientX-swipeStart[0],dy=e.touches[0].clientY-swipeStart[1];if(!viewerDrag&&Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)){resetSwipe();return;}if(Math.abs(dx)<8&&!viewerDrag)return;if(Math.abs(dx)>Math.abs(dy)||viewerDrag){if(e.cancelable)e.preventDefault();const list=mapSequence(),i=list.findIndex(p=>p.id===viewing?.id),edge=dx>0?i<=0:i>=list.length-1;viewerDrag=dx*(edge?.25:1);if(swipeStage.firstElementChild)swipeStage.firstElementChild.style.translate=viewerDrag+'px 0';}},{passive:false});
swipeStage.addEventListener('touchend',e=>{if(!swipeStart||zoom>1){resetSwipe();return;}const dx=e.changedTouches[0].clientX-swipeStart[0],dy=e.changedTouches[0].clientY-swipeStart[1],fast=performance.now()-swipeStart[2]<300,delta=dx<0?1:-1;const list=mapSequence(),i=list.findIndex(p=>p.id===viewing?.id);if(Math.abs(dx)>(fast?45:Math.min(100,swipeStage.clientWidth*.22))&&Math.abs(dx)>Math.abs(dy)*1.2&&list[i+delta]){swipeStart=null;stepViewer(delta);}else resetSwipe();},{passive:true});swipeStage.addEventListener('touchcancel',resetSwipe);
$('photo-search').oninput=()=>{query=$('photo-search').value.trim().toLocaleLowerCase();renderGallery();};
$('download-filter').onclick=action(()=>downloadZip(current()));
$('app-share').onclick=action(async()=>{const url=new URL('./',location.href).href;if(navigator.share){try{await navigator.share({title:'MAZKERET',url});return;}catch(e){if(e.name==='AbortError')return;}}await navigator.clipboard.writeText(url);status(t('קישור ההזמנה הועתק!'));});
async function loadComments(p){const list=$('comments');list.replaceChildren();const [result,members]=await Promise.all([client.from('photo_comments').select('id,user_id,body,created_at').eq('photo_id',p.id).order('created_at'),client.rpc('mazkeret_members',{a:p.album_id})]);const rows=ok(result);if(viewing?.id!==p.id)return;const names=new Map((members.data||[]).map(m=>[m.user_id,m.display_name]));for(const c of rows){const line=node('article',undefined,'comment-row');const who=names.get(c.user_id)||c.user_id.slice(0,8);const icon=node('span',who.slice(0,1).toUpperCase(),'comment-avatar');const body=node('div',undefined,'comment-body');body.append(node('strong',who),node('p',c.body),node('small',new Date(c.created_at).toLocaleString(locale())));line.append(icon,body);if(c.user_id===user.id){const b=node('button','×');b.onclick=action(async()=>{ok(await client.from('photo_comments').delete().eq('id',c.id));await loadComments(p);});line.append(b);}list.append(line);}}
$('comment-form').onsubmit=action(async e=>{e.preventDefault();if(!viewing)return;const body=$('comment-text').value.trim();if(!body)return;ok(await client.from('photo_comments').insert({photo_id:viewing.id,user_id:user.id,body}));$('comment-text').value='';await loadComments(viewing);});


function canEdit(p){return p.uploader_id===user.id||albums.find(a=>a.id===p.album_id)?.owner_id===user.id;}
function setupPhoto(p){$('viewer-title-date').textContent=p.taken_on||'';$('viewer-map-open').hidden=p.latitude==null||p.longitude==null;
 $('viewer-favorite').classList.toggle('is-favorite',favorites.has(p.id));$('viewer-favorite').setAttribute('aria-pressed',String(favorites.has(p.id)));for(const [id,value] of [['viewer-place',p.place],['viewer-people',(p.people||[]).join(', ')],['viewer-event',p.event_name]]){const b=$(id);b.querySelector('.detail-value').textContent=value||'';b.querySelector('.detail-plus').hidden=!canEdit(p);b.disabled=!canEdit(p);}

 $('delete-photo').hidden=!canEdit(p);$('set-cover').hidden=albums.find(a=>a.id===p.album_id)?.owner_id!==user.id;
 $('photo-info').textContent=t('תאריך צילום')+': '+p.taken_on+' · '+t('תאריך העלאה')+': '+p.created_at?.slice(0,10)+' · '+[p.place,p.event_name].filter(Boolean).join(' · ');
 const links=$('person-links');links.replaceChildren();for(const name of p.people||[]){const b=node('button','@'+name);b.onclick=()=>{closeViewer();globalFavorites=false;mode='people';$('view-mode').value=mode;query=name.toLocaleLowerCase();$('photo-search').value=name;selectedDay=null;renderGallery();};links.append(b);}
 action(async()=>{const rows=ok(await client.rpc('mazkeret_members',{a:p.album_id}));if(viewing?.id===p.id)$('photo-info').append(document.createTextNode(' · '+t('הועלה על ידי')+': '+(rows.find(x=>x.user_id===p.uploader_id)?.display_name||(p.uploader_id?.slice(0,8)||t('משתמש שנמחק')))));})();
}
$('profile-open').onclick=()=>{loadOwnHandle().catch(console.debug);$('default-view').value=defaultMode;$('profile-dialog').showModal();};$('profile-close').onclick=()=>$('profile-dialog').close();
$('profile-form').onsubmit=action(async e=>{e.preventDefault();if($('friend-handle').value.trim())await saveOwnHandle();defaultMode=$('default-view').value;ok(await client.from('mazkeret_preferences').upsert({user_id:user.id,avatar_data:avatarData,language,view_mode:defaultMode,profile_intro_seen:true}));profileIntroUser=null;$('profile-intro').hidden=true;$('profile-dialog').close();setTimeout(()=>openFriendLink().catch(console.warn),500);status(t('נשמר'));});
function openInlineEdit(part){if(!viewing||!canEdit(viewing))return;const p=viewing;$('edit-date').value=p.taken_on;$('edit-place').value=p.place||'';$('edit-lat').value=p.latitude??'';$('edit-lng').value=p.longitude??'';$('edit-event').value=p.event_name||'';$('edit-people').value=(p.people||[]).map(n=>'@'+n).join(', ');const panel=$('edit-dialog');panel.hidden=false;for(const el of panel.querySelectorAll('[data-edit-part]'))el.hidden=el.dataset.editPart!==part;const anchor=part==='date'?$('person-links'):$(part==='place'?'viewer-place':part==='people'?'viewer-people':'viewer-event');anchor.after(panel);if(part==='place'){placeSearchVersion++;$('place-results').textContent=t('הקלידו לפחות 2 אותיות');$('edit-place').focus();}tagNames=[];$('tag-suggestions').replaceChildren();client.rpc('mazkeret_members',{a:p.album_id}).then(r=>{tagNames=(r.data||[]).map(m=>m.display_name).filter(Boolean);$('edit-people').oninput();});panel.scrollIntoView({block:'nearest'});}
$('edit-close').onclick=()=>$('edit-dialog').hidden=true;
$('edit-people').oninput=()=>{const input=$('edit-people');const part=input.value.split(',').pop().trim().replace(/^@/,'').toLowerCase();const names=[...new Set([...tagNames,...photos.flatMap(p=>p.people||[])])].filter(n=>n.toLowerCase().includes(part));$('people-list').replaceChildren(...names.map(n=>{const o=node('option');o.value=input.value.split(',').slice(0,-1).map(x=>x.trim()).concat('@'+n).join(', ');return o;}));$('tag-suggestions').replaceChildren(...names.slice(0,8).map(n=>{const b=node('button','@'+n);b.type='button';b.onclick=()=>{input.value=input.value.split(',').slice(0,-1).map(x=>x.trim()).concat('@'+n).join(', ')+', ';input.focus();$('tag-suggestions').replaceChildren();};return b;}));};$('edit-people').setAttribute('list','people-list');
$('edit-form').onsubmit=action(async e=>{e.preventDefault();const p=viewing;if(!p||!canEdit(p))return;const lat=$('edit-lat').value,lng=$('edit-lng').value;if(!$('edit-dialog').querySelector('[data-edit-part="place"]').hidden&&$('edit-place').value.trim()&&(!lat||!lng)){ $('place-results').textContent=t('בחרו מיקום מהרשימה');return;}if((lat==='')!==(lng===''))throw Error(t('יש להזין את שני הקואורדינטות'));ok(await client.rpc('mazkeret_edit_photo_v3',{lat:lat===''?null:Number(lat),lng:lng===''?null:Number(lng),p:p.id,d:$('edit-date').value,loc:$('edit-place').value.trim(),ev:$('edit-event').value.trim(),names:[...new Set($('edit-people').value.split(',').map(x=>x.trim().replace(/^@/,'')).filter(Boolean))]}));const updated={taken_on:$('edit-date').value,place:$('edit-place').value.trim(),event_name:$('edit-event').value.trim(),people:[...new Set($('edit-people').value.split(',').map(x=>x.trim().replace(/^@/,'')).filter(Boolean))],latitude:lat===''?null:Number(lat),longitude:lng===''?null:Number(lng)};for(const item of [...photos,...favoritePhotos])if(item.id===p.id)Object.assign(item,updated);Object.assign(p,updated);if(viewing?.id===p.id){$('edit-dialog').hidden=true;setupPhoto(p);}renderGallery();});
$('set-cover').onclick=action(async()=>{if(!viewing)return;ok(await client.rpc('mazkeret_cover',{a:viewing.album_id,p:viewing.id}));closeViewer();await refresh();});
const trashText=(he,en)=>dictionaries[he]?t(he):language==='he'?he:en;
let trashRun=0;
async function showTrash(){const run=++trashRun,uid=user.id;const list=$('trash-list');list.replaceChildren();const rows=ok(await client.rpc('mazkeret_trash_list'));if(run!==trashRun||user?.id!==uid||!$('trash-dialog').open)return;const selected=new Set();const toolbar=node('div');const all=node('button',trashText('בחירת הכול','Select all'));const bulk=node('button',trashText('שחזור נבחרים','Restore selected'));all.type=bulk.type='button';bulk.disabled=true;const sync=()=>{bulk.disabled=!selected.size;bulk.textContent=trashText('שחזור נבחרים','Restore selected')+' ('+selected.size+')';};all.onclick=()=>{const checks=[...list.querySelectorAll('input[data-trash-id]')];const choose=selected.size!==checks.length;selected.clear();for(const cb of checks){cb.checked=choose;if(choose)selected.add(cb.dataset.trashId);}sync();};bulk.onclick=action(async()=>{all.disabled=bulk.disabled=true;let failed=0;try{for(const id of selected){if(user?.id!==uid)break;const result=await client.rpc('mazkeret_restore_photo',{p:id});if(result.error)failed++;}await refresh();await showTrash();if(failed)status(trashText('חלק מהקבצים לא שוחזרו: ','Some files could not be restored: ')+failed);}finally{all.disabled=false;sync();}});toolbar.append(all,bulk);if(rows.length)list.append(toolbar);if(!rows.length)list.append(node('p',trashText('סל המחזור ריק','Recently deleted is empty')));for(const p of rows){const row=node('div',undefined,'trash-row');const cb=node('input');cb.type='checkbox';cb.dataset.trashId=p.id;cb.setAttribute('aria-label',p.file_name);cb.onchange=()=>{if(cb.checked)selected.add(p.id);else selected.delete(p.id);sync();};row.append(cb);const img=node('img');img.alt='';img.loading='lazy';if(isPhoto(p)){row.append(img);const flight=isR2(p)?r2Url(p,p.thumbnail_path?'thumbnail':'original').catch(()=>r2Url(p)):client.storage.from(BUCKET).createSignedUrl(p.thumbnail_path||p.storage_path,900).then(r=>r.data?.signedUrl);flight.then(url=>{if(url&&img.isConnected)img.src=url;}).catch(console.debug);}const info=node('div');info.append(node('strong',p.file_name),node('p',(albums.find(a=>a.id===p.album_id)?.name||'')+' · '+new Date(p.deleted_at).toLocaleDateString(locale())));const restore=node('button',trashText('שחזור','Restore'));restore.type='button';restore.onclick=action(async()=>{restore.disabled=true;try{ok(await client.rpc('mazkeret_restore_photo',{p:p.id}));await refresh();await showTrash();}finally{restore.disabled=false;}});info.append(restore);row.append(info);list.append(row);}}
$('trash-open').onclick=action(async()=>{$('profile-dialog').close();$('trash-dialog').showModal();await showTrash();});$('trash-close').onclick=()=>$('trash-dialog').close();$('trash-dialog').addEventListener('close',()=>{trashRun++;$('trash-list').replaceChildren();});
$('delete-photo').onclick=action(async()=>{const p=viewing;if(!p||!canEdit(p)||!confirm(trashText('להעביר לסל המחזור?','Move to recently deleted?')))return;ok(await client.rpc('mazkeret_trash_photo',{p:p.id}));favoritePhotos=favoritePhotos.filter(x=>x.id!==p.id);previewCache.delete(user.id+':'+p.id);closeViewer();await refresh();});
$('members-close').onclick=()=>$('members-dialog').close();
$('members-open').onclick=action(async()=>{const a=currentAlbum;const rows=ok(await client.rpc('mazkeret_members',{a:a.id}));const list=$('members-list');list.replaceChildren();for(const m of rows){const line=node('p',m.display_name||m.user_id.slice(0,8));if(a.owner_id===user.id&&m.user_id!==user.id){const b=node('button',t('הסרה'));b.onclick=action(async()=>{if(!confirm(t('למחוק לצמיתות?')))return;ok(await client.rpc('mazkeret_remove_member',{a:a.id,u:m.user_id}));$('members-dialog').close();await refresh();});line.append(b);}list.append(line);}if(a.owner_id===user.id){const requests=ok(await client.from('album_join_requests').select('user_id,display_name').eq('album_id',a.id));if(requests.length)list.append(node('h3',t('בקשות הצטרפות')));for(const r of requests){const line=node('p',r.display_name);for(const approve of [true,false]){const b=node('button',t(approve?'אישור':'דחייה'));b.onclick=action(async()=>{ok(await client.rpc('mazkeret_decide_join',{a:a.id,u:r.user_id,approve}));$('members-dialog').close();await refresh();});line.append(b);}list.append(line);}}const tagArea=$('album-tags');tagArea.replaceChildren();const tagButton=node('button',t('תיוג חברים'));tagButton.onclick=action(()=>showAccountTags(a));tagArea.append(tagButton);if(a.owner_id===user.id)await appendFriendInvitePicker(a,list,rows);$('members-dialog').showModal();});

let map=null,markers=null;
let mapFrame=null,mapGroups=[],mapReady=false,mapAlbum='all',mapItems=[],mapRun=0,mapCache=null;
const mapAllLabel=()=>language==='he'?'כל האלבומים':'All albums';
$('map-album').onchange=()=>{mapAlbum=$('map-album').value;$('map-photos').hidden=true;renderMap(current());};
async function loadMapItems(uid,ids){const rows=[];for(let offset=0;;offset+=500){const batch=ok(await client.from('photos').select('*').in('album_id',ids).not('latitude','is',null).not('longitude','is',null).order('id').range(offset,offset+499));rows.push(...batch.filter(hasTaggedLocation));if(batch.length<500)break;if(user?.id!==uid)return [];}return rows;}
function mapSequence(){return mode==='map'?mapItems:current();}
const mapLanguage=()=>{const v=localStorage.getItem('mazkeret-map-language');return ['he','en'].includes(v)?v:language==='he'?'he':'en';};
$('map-language').addEventListener('change',()=>{localStorage.setItem('mazkeret-map-language',$('map-language').value);sendMapData();});
function albumPinHue(id){let h=2166136261;for(const c of String(id||'')){h=Math.imul(h^c.charCodeAt(0),16777619);}return (h>>>0)%360;}
function renderMapLegend(rows){const legend=$('map-legend');legend.replaceChildren();const counts=new Map();for(const p of rows)counts.set(p.album_id,(counts.get(p.album_id)||0)+1);const add=(id,label,count)=>{const b=node('button',undefined,'map-legend-chip');b.type='button';b.setAttribute('aria-pressed',String(mapAlbum===id));if(id!=='all'){const dot=node('span',undefined,'map-legend-dot');dot.style.backgroundColor='hsl('+albumPinHue(id)+',72%,55%)';dot.setAttribute('aria-hidden','true');b.append(dot);}b.append(node('span',label),node('small',String(count)));b.onclick=()=>{mapAlbum=mapAlbum===id?'all':id;$('map-photos').hidden=true;renderMap(current());};legend.append(b);};add('all',mapAllLabel(),rows.length);for(const a of albums)if(counts.has(a.id))add(a.id,a.name,counts.get(a.id));}
$('map-route').onchange=sendMapData;
function mapRoutes(){if(!$('map-route').checked)return [];const groups=new Map();for(const p of mapItems){if(!p.taken_on)continue;if(!groups.has(p.album_id))groups.set(p.album_id,[]);groups.get(p.album_id).push(p);}const routes=[];for(const [id,rows] of groups){rows.sort((a,b)=>String(a.taken_on).localeCompare(String(b.taken_on))||String(a.created_at||'').localeCompare(String(b.created_at||''))||String(a.id).localeCompare(String(b.id)));let coords=[];for(const p of rows){const c=[Number(p.longitude),Number(p.latitude)],last=coords.at(-1);if(last&&Math.abs(last[0]-c[0])>180){if(coords.length>1)routes.push({hue:albumPinHue(id),coords});coords=[];}if(!last||last[0]!==c[0]||last[1]!==c[1])coords.push(c);}if(coords.length>1)routes.push({hue:albumPinHue(id),coords});}return routes;}
function sendMapData(){if(!mapReady||!mapFrame||mode!=='map')return;mapFrame.contentWindow.postMessage({type:'mazkeret-map-data',language:mapLanguage(),routes:mapRoutes(),points:mapGroups.map((g,i)=>({i,lat:Number(g[0].latitude),lng:Number(g[0].longitude),count:g.length,hue:albumPinHue(g[0].album_id)}))},'*');}
window.addEventListener('message',e=>{
 if(!mapFrame||e.source!==mapFrame.contentWindow||e.origin!=='null')return;
 if(e.data?.type==='mazkeret-map-ready'){mapReady=true;sendMapData();return;}
 if(e.data?.type==='mazkeret-map-error'){$('map-note').textContent=t('המפה לא נטענה');return;}
 if(e.data?.type!=='mazkeret-map-click'||mode!=='map'||!user||!Number.isInteger(e.data.i))return;
 const group=mapGroups[e.data.i];if(!group?.length)return;
 
 const panel=$('map-photos');panel.replaceChildren();const head=node('div',undefined,'map-photos-head');const copy=node('div',undefined,'map-sheet-copy');copy.append(node('strong',group[0].place||''),node('small',t('תמונות עם מיקום: {0}',group.length)));head.append(copy);const close=node('button','×');close.type='button';close.onclick=()=>panel.hidden=true;head.append(close);panel.append(head);const grid=node('div',undefined,'visit-popup-grid');for(const p of group){const b=node('button',undefined,'visit-popup-photo');b.type='button';b.setAttribute('aria-label',p.file_name);if(isPhoto(p)&&(p.thumbUrl||p.url)){const img=node('img');img.src=p.thumbUrl||p.url;img.alt=p.file_name;b.append(img);}else {b.textContent=isPhoto(p)?'▧':'▶';if(isPhoto(p)){const kind=p.thumbnail_path?'thumbnail':'original';const flight=isR2(p)?r2Url(p,kind):client.storage.from(BUCKET).createSignedUrl(p.thumbnail_path||p.storage_path,900).then(r=>r.data?.signedUrl);flight.then(url=>{if(url&&b.isConnected){const img=node('img');img.src=url;img.alt=p.file_name;b.replaceChildren(img);}}).catch(console.debug);}}b.onclick=()=>{panel.hidden=true;openViewer(p);};grid.append(b);}panel.append(grid);panel.hidden=false;
});
async function renderMap(items){
 const run=++mapRun;
 const panel=$('map-panel');panel.hidden=mode!=='map';if(panel.hidden){$('map-photos').hidden=true;if(mapFrame){mapFrame.remove();mapFrame=null;mapReady=false;}mapGroups=[];mapItems=[];return;}
 $('map-language').value=mapLanguage();const picker=$('map-album');if(mapAlbum!=='all'&&!albums.some(a=>a.id===mapAlbum))mapAlbum='all';picker.replaceChildren(new Option(mapAllLabel(),'all'),...albums.map(a=>new Option(a.name,a.id)));picker.value=mapAlbum;const uid=user?.id,ids=albums.map(a=>a.id).sort(),key=uid+':'+ids.join(',');let rows;try{if(!ids.length)rows=[];else{if(!mapCache||mapCache.key!==key||mapCache.until<Date.now())mapCache={key,until:Date.now()+30000,flight:loadMapItems(uid,ids)};rows=await mapCache.flight;}}catch(e){if(mapCache?.key===key)mapCache=null;if(run===mapRun)$('map-note').textContent=e.message;return;}if(run!==mapRun||user?.id!==uid||mode!=='map')return;renderMapLegend(rows);const known=new Map(photos.map(p=>[p.id,p]));const mapQuery=$('map-search').value.trim().toLocaleLowerCase();const located=rows.filter(p=>(mapAlbum==='all'||p.album_id===mapAlbum)&&(!mapQuery||[p.place,p.event_name,albums.find(a=>a.id===p.album_id)?.name].some(v=>String(v||'').toLocaleLowerCase().includes(mapQuery)))).map(p=>known.get(p.id)||p);mapItems=located;$('map-note').textContent=t('תמונות עם מיקום: {0}',located.length);
 const grouped=new Map();for(const p of located){const key=p.album_id+':'+Number(p.latitude).toFixed(5)+','+Number(p.longitude).toFixed(5);if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(p);}mapGroups=[...grouped.values()];
 if(!mapFrame){mapFrame=document.createElement('iframe');mapFrame.title='MAZKERET map';mapFrame.setAttribute('sandbox','allow-scripts');mapFrame.referrerPolicy='no-referrer';mapFrame.src='./map-frame.html?v=7';$('photo-map').append(mapFrame);}
 sendMapData();
}
let installPrompt=null;window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;});
$('install-app').onclick=async()=>{if(installPrompt){await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;}else alert(t('פתחו את תפריט הדפדפן ובחרו הוספה למסך הבית. באייפון: Safari, שיתוף, הוספה למסך הבית.'));};
if(window.matchMedia('(display-mode: standalone)').matches||navigator.standalone)$('install-app').hidden=true;
window.addEventListener('appinstalled',()=>{$('install-app').hidden=true;});
if('serviceWorker' in navigator&&location.protocol==='https:')navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(reg=>reg.update()).catch(console.warn);

let recapRun=0;
const recapText=(he,en)=>dictionaries[he]?t(he):language==='he'?he:en;
async function renderRecap(){const run=++recapRun,uid=user.id,aid=$('recap-album').value,year=$('recap-year').value,out=$('recap-content');out.replaceChildren(node('p',recapText('מכין את הזיכרונות…','Preparing memories…')));const rows=[];try{for(let offset=0;;offset+=500){let q=client.from('photos').select('*').order('id').range(offset,offset+499);if(aid!=='all')q=q.eq('album_id',aid);if(year!=='all')q=q.gte('taken_on',year+'-01-01').lt('taken_on',(Number(year)+1)+'-01-01');const batch=ok(await q);if(run!==recapRun||user?.id!==uid||!$('recap-dialog').open)return;rows.push(...batch);if(batch.length<500)break;}out.replaceChildren();if(!rows.length){out.append(node('p',recapText('אין זיכרונות בתקופה הזו','No memories in this period')));return;}const dates=new Set(rows.map(p=>p.taken_on).filter(Boolean)),places=new Set(rows.map(p=>p.place?.trim()).filter(Boolean)),months=new Map();for(const p of rows){if(p.taken_on){const m=p.taken_on.slice(0,7);months.set(m,(months.get(m)||0)+1);}}const stats=node('div',undefined,'recap-stats');for(const [n,label] of [[rows.filter(isPhoto).length,recapText('תמונות','Photos')],[rows.filter(p=>p.mime_type?.startsWith('video/')).length,recapText('סרטונים','Videos')],[dates.size,recapText('ימי זיכרונות','Memory days')],[places.size,recapText('מקומות מתויגים','Tagged places')]]){const c=node('div');c.append(node('strong',String(n)),node('span',label));stats.append(c);}out.append(stats);if(places.size)out.append(node('p',[...places].slice(0,20).join(' · ')));const chart=node('div',undefined,'recap-months');const max=Math.max(1,...months.values());for(const [m,n] of [...months].sort()){const row=node('div',undefined,'recap-month');const bar=node('span');bar.style.width=(100*n/max)+'%';row.append(node('small',m),bar,node('small',String(n)));chart.append(row);}out.append(chart);const gallery=node('div',undefined,'recap-gallery');out.append(gallery);const sorted=rows.filter(isPhoto).sort((a,b)=>String(a.taken_on).localeCompare(String(b.taken_on))||String(a.id).localeCompare(String(b.id)));const count=Math.min(12,sorted.length);for(let i=0;i<count;i++){const p=sorted[Math.floor(i*sorted.length/count)],img=node('img');img.alt=p.file_name;img.loading='lazy';gallery.append(img);const kind=p.thumbnail_path?'thumbnail':'original';(isR2(p)?r2Url(p,kind):client.storage.from(BUCKET).createSignedUrl(p.thumbnail_path||p.storage_path,900).then(r=>r.data?.signedUrl)).then(url=>{if(url&&img.isConnected&&run===recapRun)img.src=url;}).catch(console.debug);}}catch(e){if(run===recapRun)out.replaceChildren(node('p',e.message));}}
$('recap-open').onclick=action(async()=>{$('profile-dialog').close();$('recap-album').replaceChildren(new Option(recapText('כל האלבומים','All albums'),'all'),...albums.map(a=>new Option(a.name,a.id)));const y=new Date().getFullYear();$('recap-year').replaceChildren(new Option(recapText('כל השנים','All years'),'all'),...Array.from({length:100},(_,i)=>new Option(String(y-i),String(y-i))));$('recap-year').value=String(y);$('recap-dialog').showModal();await renderRecap();});$('recap-close').onclick=()=>$('recap-dialog').close();$('recap-dialog').addEventListener('close',()=>{recapRun++;$('recap-content').replaceChildren();});$('recap-album').onchange=renderRecap;$('recap-year').onchange=renderRecap;
const journalLabel=(he,en)=>dictionaries[he]?t(he):language==='he'?he:en;
let journalEdit=null,journalRows=[],journalRun=0,journalSelected=new Set(),journalPickRun=0,journalMonthCache=null;
function markJournalDay(button,k){button.querySelector('.journal-day-dot')?.remove();if(journalMonthCache?.uid===user?.id&&journalMonthCache?.days.has(k)){const dot=node('span','✎','journal-day-dot');dot.setAttribute('aria-hidden','true');button.append(dot);button.setAttribute('aria-label',labelDay(k)+' · '+journalLabel('יש זיכרון ביומן','Journal entry'));}}
async function loadJournalMonth(){if(!user)return;const uid=user.id,start=dateKey(new Date(month.getFullYear(),month.getMonth(),1)),end=dateKey(new Date(month.getFullYear(),month.getMonth()+1,1)),key=uid+start;if(journalMonthCache?.key===key&&journalMonthCache.until>Date.now())return;const c={key,uid,days:new Set(),until:Date.now()+30000};journalMonthCache=c;try{for(let offset=0;;offset+=500){const rows=ok(await client.from('journal_entries').select('entry_date,id').eq('user_id',uid).gte('entry_date',start).lt('entry_date',end).order('id').range(offset,offset+499));if(journalMonthCache!==c||user?.id!==uid)return;for(const x of rows)c.days.add(x.entry_date);if(rows.length<500)break;}for(const b of $('calendar').querySelectorAll('[data-journal-date]'))markJournalDay(b,b.dataset.journalDate);}catch(e){if(journalMonthCache===c)journalMonthCache=null;throw e;}}
async function journalOpenDay(){if(!selectedDay)return;const day=selectedDay;$('journal-open').click();$('journal-search').value=day;}
async function journalPick(){const run=++journalPickRun,uid=user.id,aid=$('journal-album').value,list=$('journal-picks');list.replaceChildren();if(!aid)return;for(let offset=0;;offset+=100){const rows=ok(await client.from('photos').select('id,file_name,taken_on,mime_type').eq('album_id',aid).order('taken_on',{ascending:false}).order('id').range(offset,offset+99));if(run!==journalPickRun||user?.id!==uid||$('journal-form').hidden)return;for(const p of rows){const label=node('label',undefined,'journal-pick');const cb=node('input');cb.type='checkbox';cb.checked=journalSelected.has(p.id);cb.onchange=()=>{if(cb.checked&&journalSelected.size>=50){cb.checked=false;return;}if(cb.checked)journalSelected.add(p.id);else journalSelected.delete(p.id);$('journal-count').textContent=String(journalSelected.size)+' / 50';};label.append(cb,node('span',p.file_name+' · '+p.taken_on));list.append(label);}if(rows.length<100)break;}}
async function journalAttachments(x,card){const ids=x.photo_ids||[];if(!ids.length)return;const uid=user.id;const rows=ok(await client.from('photos').select('*').in('id',ids));if(user?.id!==uid||!card.isConnected)return;const grid=node('div',undefined,'journal-media');card.append(grid);for(const p of rows){const b=node('button',p.file_name);b.type='button';b.onclick=()=>{$('journal-dialog').close();openViewer(p);};grid.append(b);if(isPhoto(p)){const kind=p.thumbnail_path?'thumbnail':'original';const url=isR2(p)?await r2Url(p,kind).catch(()=>null):await client.storage.from(BUCKET).createSignedUrl(p.thumbnail_path||p.storage_path,900).then(r=>r.data?.signedUrl);if(url&&b.isConnected){const img=node('img');img.src=url;img.alt=p.file_name;img.loading='lazy';b.replaceChildren(img);}}}}

function journalRender(){const list=$('journal-list');list.replaceChildren();const q=$('journal-search').value.trim().toLowerCase();const rows=journalRows.filter(x=>[x.title,x.body,x.place,x.mood,x.entry_date].some(v=>String(v||'').toLowerCase().includes(q)));if(!rows.length)list.append(node('p',journalLabel('אין רשומות להצגה','No entries to show')));for(const x of rows){const card=node('article',undefined,'journal-card');card.append(node('small',[x.entry_date,x.place,x.mood].filter(Boolean).join(' · ')),node('h3',x.title),node('p',x.body));const edit=node('button',journalLabel('עריכה','Edit'));edit.type='button';edit.onclick=()=>journalForm(x);const del=node('button',journalLabel('מחיקה','Delete'));del.type='button';del.onclick=action(async()=>{if(!confirm(journalLabel('למחוק את הרשומה לצמיתות?','Permanently delete this entry?')))return;ok(await client.from('journal_entries').delete().eq('id',x.id).eq('user_id',user.id));journalMonthCache=null;if(mode==='dates')renderCalendar();await journalLoad();});card.append(edit,del);list.append(card);journalAttachments(x,card).catch(console.debug);}}
async function journalLoad(){const run=++journalRun,uid=user.id;const rows=[];for(let offset=0;;offset+=200){const batch=ok(await client.from('journal_entries').select('*').eq('user_id',uid).order('entry_date',{ascending:false}).order('id').range(offset,offset+199));if(run!==journalRun||user?.id!==uid)return;rows.push(...batch);if(batch.length<200)break;}journalRows=rows;journalRender();}
function journalForm(x){journalEdit=x?.id||null;journalSelected=new Set(x?.photo_ids||[]);$('journal-count').textContent=String(journalSelected.size)+' / 50';$('journal-album').replaceChildren(new Option(journalLabel('בחרו אלבום','Choose album'),''),...albums.map(a=>new Option(a.name,a.id)));$('journal-picks').replaceChildren();journalPickRun++;const d=new Date();const today=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');for(const [id,value] of Object.entries({date:x?.entry_date||today,title:x?.title||'',body:x?.body||'',place:x?.place||'',mood:x?.mood||''}))$('journal-'+id).value=value;$('journal-form').hidden=false;$('journal-title').focus();}
$('calendar-journal-open').onclick=()=> $('journal-open').click();
$('journal-open').onclick=action(async()=>{if($('profile-dialog').open)$('profile-dialog').close();journalRows=[];$('journal-list').replaceChildren();$('journal-search').value='';$('journal-form').hidden=true;$('journal-dialog').showModal();await journalLoad();});
$('journal-dialog').addEventListener('close',()=>{journalRun++;journalRows=[];journalEdit=null;$('journal-list').replaceChildren();$('journal-form').reset();$('journal-form').hidden=true;});
$('journal-close').onclick=()=>$('journal-dialog').close();$('journal-new').onclick=()=>journalForm();$('journal-cancel').onclick=()=>{$('journal-form').hidden=true;journalEdit=null;};$('journal-search').oninput=journalRender;
$('journal-album').onchange=action(journalPick);$('journal-day-open').onclick=action(journalOpenDay);$('journal-form').onsubmit=action(async e=>{e.preventDefault();const title=$('journal-title').value.trim();if(!title)return;const data={photo_ids:[...journalSelected],entry_date:$('journal-date').value,title,body:$('journal-body').value,place:$('journal-place').value.trim(),mood:$('journal-mood').value.trim()};const btn=$('journal-save');btn.disabled=true;try{if(journalEdit)ok(await client.from('journal_entries').update(data).eq('id',journalEdit).eq('user_id',user.id));else ok(await client.from('journal_entries').insert({...data,user_id:user.id}));$('journal-form').hidden=true;journalEdit=null;journalMonthCache=null;if(mode==='dates')renderCalendar();await journalLoad();}finally{btn.disabled=false;}});
applyLanguage();
$('language').addEventListener('change',()=>{language=$('language').value;try{localStorage.setItem('mazkeret-language',language)}catch{};applyLanguage();status('');if(pendingEmail)$('code-message').textContent=t('קוד כניסה נשלח לכתובת {0}. בדקו גם את תיקיית הספאם.',pendingEmail);if(user){render();action(savePreference)();}});
if(!config.url?.startsWith('https://') || !config.key || config.key.startsWith('YOUR_')){
  document.body.classList.remove('auth-checking');$('login-panel').hidden=false;
  status(t("האפליקציה מוכנה לחיבור Supabase. יש להגדיר Project URL ו־Publishable Key בקובץ config.js."));
} else if(typeof supabase==='undefined'){
  document.body.classList.remove('auth-checking');$('login-panel').hidden=false;
  status(t("ספריית Supabase לא נטענה. יש לבדוק את חיבור האינטרנט."));
} else {
  client = supabase.createClient(config.url,config.key,{auth:{storageKey:'mazkeret-app-auth-v1'}});

  session().catch(e=>{console.error(e);document.body.classList.remove('auth-checking');$('login-panel').hidden=!!user;status(t('שגיאה: ')+(e?.message||t('פעולה נכשלה')));});
  setInterval(()=>{if(user && !transfer && !loading && document.visibilityState==='visible' && $('viewer').hidden)checkAlbumChanges().catch(console.debug);},60000);
}

let transfer=null;
async function withTransfer(title,count,total,fn){if(transfer)throw Error(t('פעולה מתבצעת'));if(!count)return fn();transfer={count,total,done:0,bytes:0,cancelled:false,controller:new AbortController()};$('transfer-title').textContent=t(title);$('transfer-detail').textContent='';$('transfer-cancel').disabled=false;updateTransfer();$('transfer-dialog').showModal();try{return await fn();}finally{$('transfer-dialog').close();transfer=null;}}
function updateTransfer(part=0){if(!transfer)return;const n=transfer.bytes+part;$('transfer-progress').value=transfer.total?Math.min(100,n/transfer.total*100):0;$('transfer-count').textContent=transfer.done+' / '+transfer.count+' · '+(n/1e6).toFixed(2)+' / '+(transfer.total/1e6).toFixed(2)+' MB';}
$('transfer-cancel').onclick=()=>{if(transfer){transfer.cancelled=true;transfer.controller.abort();$('transfer-cancel').disabled=true;$('transfer-detail').textContent=t('הפעולה בוטלה.');}};
$('transfer-dialog').addEventListener('cancel',e=>e.preventDefault());
function uploadRequest(url,headers,body,size,kind){return new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open('POST',url);x.timeout=300000;for(const [k,v] of Object.entries(headers))x.setRequestHeader(k,v);x.upload.onprogress=e=>{if(kind==='original'&&e.lengthComputable)updateTransfer(size*e.loaded/e.total);};x.onload=()=>resolve({ok:x.status>=200&&x.status<300,status:x.status,json:async()=>{try{return JSON.parse(x.responseText);}catch{return {error:'invalid response'};}}});x.onerror=x.ontimeout=x.onabort=()=>reject(Error(t('פעולה נכשלה')));x.send(body);});}
let picker=null,pickerMarker=null;
let placeSearchVersion=0,placeTimer,placeAbort;
const placeCache=new Map();
const quickPlaces=[["בנגקוק","Bangkok",13.7563,100.5018],["פטאיה","Pattaya",12.9236,100.8825],["ראיונג","Rayong",12.6814,101.2816],["פוקט","Phuket",7.8804,98.3923],["קוסמוי","Ko Samui",9.512,100.0136],["צ׳יאנג מאי","Chiang Mai",18.7883,98.9853],["קראבי","Krabi",8.0863,98.9063],["תל אביב","Tel Aviv",32.0853,34.7818],["ירושלים","Jerusalem",31.7683,35.2137],["חיפה","Haifa",32.794,34.9896],["אילת","Eilat",29.5577,34.9519],["פריז","Paris",48.8566,2.3522],["לונדון","London",51.5074,-0.1278],["רומא","Rome",41.9028,12.4964],["ברצלונה","Barcelona",41.3874,2.1686],["ניו יורק","New York",40.7128,-74.006],["טוקיו","Tokyo",35.6762,139.6503],["סינגפור","Singapore",1.3521,103.8198],["דובאי","Dubai",25.2048,55.2708],["אתונה","Athens",37.9838,23.7275],["אמסטרדם","Amsterdam",52.3676,4.9041],["ברלין","Berlin",52.52,13.405],["מדריד","Madrid",40.4168,-3.7038],["פראג","Prague",50.0755,14.4378],["וינה","Vienna",48.2082,16.3738],["בודפשט","Budapest",47.4979,19.0402],["הונג קונג","Hong Kong",22.3193,114.1694],["האנוי","Hanoi",21.0278,105.8342],["סיאול","Seoul",37.5665,126.978],["איסטנבול","Istanbul",41.0082,28.9784]];
const normalizePlace=s=>s.toLowerCase().replace(/[\s׳'’״"-]/g,'');
function placeOptions(items,version){if(version!==placeSearchVersion||$('edit-dialog').hidden)return;const list=$('place-results');list.replaceChildren();for(const item of items){const b=node('button',item.label);b.type='button';b.onclick=()=>{placeSearchVersion++;clearTimeout(placeTimer);placeAbort?.abort();$('edit-place').value=item.label;$('edit-lat').value=item.lat;$('edit-lng').value=item.lng;list.replaceChildren();};list.append(b);}}

$('edit-place').oninput=()=>{
 const q=$('edit-place').value.trim(),key=q.toLocaleLowerCase(),version=++placeSearchVersion;
 clearTimeout(placeTimer);placeAbort?.abort();$('edit-lat').value='';$('edit-lng').value='';
 const local=photos.filter(p=>p.place&&p.latitude!=null&&p.longitude!=null&&p.place.toLowerCase().includes(key)).map(p=>({label:p.place,lat:p.latitude,lng:p.longitude}));
 const merge=items=>[...new Map(items.map(x=>[x.label,x])).values()].slice(0,12);
 const quick=key.length>=2?quickPlaces.filter(x=>x.slice(0,2).some(n=>normalizePlace(n).includes(normalizePlace(key)))).map(x=>({label:/[\u0590-\u05ff]/.test(q)?x[0]+' · '+x[1]:x[1]+' · '+x[0],lat:x[2],lng:x[3]})):[];
 let results=merge([...local,...(placeCache.get(key)||[]),...quick,...[...placeCache.values()].flat().filter(x=>x.label.toLowerCase().includes(key))]);
 placeOptions(results,version);
 if(q.length<2){if(!results.length)$('place-results').textContent=t('הקלידו לפחות 2 אותיות');return;}
 if(placeCache.has(key))return;
 if(!results.length)$('place-results').textContent=t('מחפש מיקום…');
 placeTimer=setTimeout(async()=>{
 const controller=new AbortController();placeAbort=controller;const timeout=setTimeout(()=>controller.abort(),7000);
 const fetchJson=async url=>{const res=await fetch(url,{signal:controller.signal,referrerPolicy:'no-referrer',credentials:'omit'});if(!res.ok)throw Error('search');return res.json();};
 const photon=new URL('https://photon.komoot.io/api/');photon.searchParams.set('q',q);photon.searchParams.set('limit','12');if(!/[\u0590-\u05ff]/.test(q))photon.searchParams.set('lang','en');
 const meteo=new URL('https://geocoding-api.open-meteo.com/v1/search');meteo.searchParams.set('name',q);meteo.searchParams.set('count','6');meteo.searchParams.set('language',/[\u0590-\u05ff]/.test(q)?'he':'en');
 let poi=[],cities=[],remote=[],success=false;
 const accept=(items,primary)=>{success=true;const valid=items.filter(x=>x.label&&Number.isFinite(x.lat)&&Number.isFinite(x.lng)&&Math.abs(x.lat)<=90&&Math.abs(x.lng)<=180);if(primary)poi=valid;else cities=valid;remote=merge([...poi,...cities]);results=merge([...local,...poi,...quick,...cities]);if(results.length)placeOptions(results,version);};
 await Promise.allSettled([
 fetchJson(photon).then(d=>accept((d.features||[]).map(f=>({label:[...new Set([f.properties.name,[f.properties.street,f.properties.housenumber].filter(Boolean).join(' '),f.properties.city||f.properties.locality||f.properties.district,f.properties.state,f.properties.country].filter(Boolean))].join(', '),lat:f.geometry.coordinates[1],lng:f.geometry.coordinates[0]})),true)),
 fetchJson(meteo).then(d=>accept((d.results||[]).map(x=>({label:[x.name,x.admin1,x.country].filter(Boolean).join(', '),lat:x.latitude,lng:x.longitude})),false))
 ]);
 clearTimeout(timeout);if(version!==placeSearchVersion)return;
 if(remote.length){placeCache.set(key,remote);if(placeCache.size>100)placeCache.delete(placeCache.keys().next().value);}
 if(!results.length)$('place-results').textContent=t(success?'לא נמצאו תוצאות':'חיפוש המיקום אינו זמין כרגע');
 },450);
};



let notificationItems=[],notificationBusy=false,notificationOwner=null,remoteSeen=new Set(),notificationFlight=null;
function resetNotifications(){notificationItems=[];notificationOwner=null;remoteSeen=new Set();$('notification-count').hidden=true;$('app-notifications').classList.remove('has-unread');$('notifications-list').replaceChildren();if($('notifications-dialog').open)$('notifications-dialog').close();}
async function markNotifications(ids,uid){if(user?.id!==uid)return;for(const id of ids){const result=await client.from('mazkeret_notification_reads').insert({notification_id:id});if(result.error&&result.error.code!=='23505')throw result.error;if(user?.id!==uid)return;remoteSeen.add(id);}updateNotificationBadge();}
function updateNotificationBadge(){const seen=notificationSeen(),count=notificationItems.filter(x=>!seen.has(x.id)).length;$('notification-count').hidden=!count;$('app-notifications').classList.toggle('has-unread',count>0);$('notification-count').textContent=count>99?'99+':String(count);}
function loadNotifications(){if(!user)return Promise.resolve();if(notificationFlight)return notificationFlight;notificationFlight=fetchNotifications().finally(()=>{notificationFlight=null;});return notificationFlight;}
const notificationKey=()=> 'mazkeret-notifications-read:'+user.id;
async function migrateNotificationReads(uid){const key='mazkeret-notifications-read:'+uid;let raw;try{raw=localStorage.getItem(key);}catch{return;}if(!raw)return;let ids;try{ids=JSON.parse(raw);}catch{return;}if(!Array.isArray(ids))return;ids=[...new Set(ids.filter(x=>typeof x==='string'&&x.length>0&&x.length<=250))];for(const id of ids){if(user?.id!==uid)return;const result=await client.from('mazkeret_notification_reads').insert({notification_id:id});if(result.error&&result.error.code!=='23505')throw result.error;}if(user?.id===uid){try{if(localStorage.getItem(key)===raw)localStorage.removeItem(key);}catch{}}}

function notificationSeen(){return notificationOwner===user?.id?new Set(remoteSeen):new Set();}
async function fetchNotifications(){
 if(!user||notificationBusy)return;notificationBusy=true;const uid=user.id;
 try{
 try{await migrateNotificationReads(uid);}catch(e){console.warn('Read migration',e);}if(user?.id!==uid)return;
 const owned=albums.filter(x=>x.owner_id===uid).map(x=>x.id),ids=albums.map(x=>x.id),names=new Map(albums.map(x=>[x.id,x.name]));
 const since=new Date(Date.now()-30*86400000).toISOString();
 const [requests,newPhotos,myPhotos,memberships]=await Promise.all([
 owned.length?client.from('album_join_requests').select('album_id,user_id,display_name,created_at').in('album_id',owned).limit(100):{data:[]},
 ids.length?client.from('photos').select('id,album_id,file_name,created_at').in('album_id',ids).neq('uploader_id',uid).gte('created_at',since).order('created_at',{ascending:false}).limit(100):{data:[]},
 ids.length?client.from('photos').select('id,album_id,file_name').in('album_id',ids).eq('uploader_id',uid).limit(500):{data:[]},
 client.from('album_members').select('album_id,joined_at').eq('user_id',uid).gte('joined_at',since).limit(100)]);
 const mine=new Map(ok(myPhotos).map(p=>[p.id,p]));const comments=mine.size?ok(await client.from('photo_comments').select('id,photo_id,created_at').in('photo_id',[...mine.keys()]).neq('user_id',uid).gte('created_at',since).order('created_at',{ascending:false}).limit(100)):[];
 if(user?.id!==uid)return;
 let items=[...ok(requests).map(x=>({id:'r:'+x.album_id+':'+x.user_id+':'+x.created_at,album:x.album_id,date:x.created_at,label:t('בקשות הצטרפות')+' · '+x.display_name,request:true})),...ok(newPhotos).map(x=>({id:'p:'+x.id,album:x.album_id,photo:x.id,date:x.created_at,label:t('תמונה חדשה')+' · '+x.file_name})),...comments.map(x=>({id:'c:'+x.id,album:mine.get(x.photo_id).album_id,photo:x.photo_id,date:x.created_at,label:t('תגובה חדשה')+' · '+mine.get(x.photo_id).file_name})),...(memberships.data||[]).filter(x=>names.has(x.album_id)&&!owned.includes(x.album_id)).map(x=>({id:'m:'+x.album_id+':'+x.joined_at,album:x.album_id,date:x.joined_at,label:t('הצטרפת לאלבום המשותף!')}))].sort((x,y)=>String(y.date).localeCompare(String(x.date)));
 const social=await Promise.all([client.from('mazkeret_friendships').select('id,created_at').eq('recipient',uid).eq('accepted',false),client.from('mazkeret_album_invites').select('id,created_at').eq('recipient',uid)]);if(user?.id!==uid)return;items.push(...ok(social[0]).map(x=>({id:'friend:'+x.id,date:x.created_at,label:t('בקשת חברות'),social:true})),...ok(social[1]).map(x=>({id:'invite:'+x.id,date:x.created_at,label:t('הזמנה לאלבום'),social:true})));const transfers=ok(await client.from('album_ownership_requests').select('album_id,created_at').eq('recipient',uid));if(user?.id!==uid)return;items.push(...transfers.map(x=>({id:'ownership:'+x.album_id+':'+x.created_at,date:x.created_at,album:x.album_id,label:t('בקשה לקבלת בעלות')+' · '+(names.get(x.album_id)||t('אלבום')),social:true})));const tagged=ok(await client.from('mazkeret_tags').select('id,album_id,photo_id,created_at').eq('tagged_user',uid));if(user?.id!==uid)return;items.push(...tagged.map(x=>({id:'tag:'+x.id,album:x.album_id,photo:x.photo_id,date:x.created_at,label:t('תויגת באלבום או בתמונה')})));const approvals=ok(await client.from('mazkeret_approval_events').select('id,kind,album_id,created_at').order('created_at',{ascending:false}).limit(200));if(user?.id!==uid)return;const approvalLabels={"friend_accepted":"בקשת החברות שלך אושרה","invite_accepted":"ההזמנה שלך לאלבום התקבלה","join_accepted":"בקשת ההצטרפות שלך לאלבום אושרה"};items.push(...approvals.map(x=>({id:'approval:'+x.id,kind:x.kind,date:x.created_at,album:x.album_id,label:t(approvalLabels[x.kind]),social:x.kind==='friend_accepted'})));items=items.filter(x=>!x.id.startsWith('m:')||!approvals.some(y=>y.kind==='join_accepted'&&y.album_id===x.album&&Math.abs(Date.parse(y.created_at)-Date.parse(x.date))<1000));items.sort((x,y)=>String(y.date).localeCompare(String(x.date)));const reads=[];for(let j=0;j<items.length;j+=100){reads.push(...ok(await client.from('mazkeret_notification_reads').select('notification_id').in('notification_id',items.slice(j,j+100).map(x=>x.id))));}if(user?.id!==uid)return;notificationOwner=uid;remoteSeen=new Set([...remoteSeen,...reads.map(x=>x.notification_id)]);notificationItems=items;updateNotificationBadge();
 }finally{notificationBusy=false;}
}
const notificationIcons={"friend":"<circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M2 21v-2a7 7 0 0 1 14 0v2M19 8v8m-4-4h8\"/>","friend_accepted":"<circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M2 21v-2a7 7 0 0 1 14 0v2m1-10 2 2 4-5\"/>","invite":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"m3 6 9 7 9-7\"/>","invite_accepted":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><circle cx=\"8\" cy=\"9\" r=\"2\"/><path d=\"m4 17 5-5 4 4 3-3 5 5\"/>","join_accepted":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m8 12 3 3 5-6\"/>","tag":"<path d=\"M3 3h9l9 9-9 9-9-9z\"/><circle cx=\"8\" cy=\"8\" r=\"1.5\"/>","comment":"<path d=\"M21 11a9 9 0 0 1-9 9H3l2-5a9 9 0 1 1 16-4Z\"/><path d=\"M8 10h8m-8 4h5\"/>","photo":"<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><circle cx=\"8\" cy=\"9\" r=\"2\"/><path d=\"m3 17 5-5 4 4 4-5 5 6\"/>","join":"<circle cx=\"9\" cy=\"7\" r=\"4\"/><path d=\"M2 21v-2a7 7 0 0 1 14 0v2m1-9h6m-3-3v6\"/>","update":"<path d=\"M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4\"/>"};
function notificationKind(x){return x.kind||({friend:'friend',invite:'invite',tag:'tag',c:'comment',p:'photo',r:'join',m:'join_accepted'}[x.id.split(':')[0]])||'update';}
function notificationTime(date){const d=new Date(date),seconds=(d-Date.now())/1000;if(!Number.isFinite(seconds))return '';const r=new Intl.RelativeTimeFormat(locale(),{numeric:'auto'});if(Math.abs(seconds)<60)return r.format(0,'second');if(Math.abs(seconds)<3600)return r.format(Math.round(seconds/60),'minute');if(Math.abs(seconds)<86400)return r.format(Math.round(seconds/3600),'hour');if(Math.abs(seconds)<604800)return r.format(Math.round(seconds/86400),'day');return d.toLocaleDateString(locale());}
function notificationCard(b,x){const icon=node('span',undefined,'notification-icon');icon.setAttribute('aria-hidden','true');icon.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(notificationIcons[notificationKind(x)]||notificationIcons.update)+'</svg>';const body=node('span',undefined,'notification-copy');body.append(node('strong','מזכרת | MAZKERET'),node('span',x.label,'notification-message'));const time=node('time',notificationTime(x.date),'notification-time');time.dateTime=x.date;time.title=new Date(x.date).toLocaleString(locale());b.append(icon,body,time);}
$('app-notifications').onclick=action(async()=>{const list=$('notifications-list');list.textContent=t('טוען…');$('notifications-dialog').showModal();const uid=user.id;await loadNotifications();if(user?.id!==uid||notificationOwner!==uid)return;list.replaceChildren();const seen=notificationSeen();const all=node('button',t('סימון הכל כנקרא'));all.type='button';all.className='notification-mark-all';all.onclick=action(async()=>{await markNotifications(notificationItems.filter(x=>!notificationSeen().has(x.id)).map(x=>x.id),uid);if(user?.id===uid){list.querySelectorAll('.unread').forEach(b=>b.classList.remove('unread'));all.disabled=true;}});if(notificationItems.length)list.append(all);let notificationGroup='';for(const x of notificationItems){const group=new Date(x.date).toDateString()===new Date().toDateString()?'today':'earlier';if(group!==notificationGroup){list.append(node('h3',t(group==='today'?'היום':'קודם לכן'),'notification-section'));notificationGroup=group;}const b=node('button',undefined,'notification-item');b.type='button';notificationCard(b,x);if(!seen.has(x.id))b.classList.add('unread');b.onclick=action(async()=>{await markNotifications([x.id],uid);if(user?.id!==uid)return;$('notifications-dialog').close();if(x.social){await openFriends();return;}const album=albums.find(a=>a.id===x.album);if(!album)return;currentAlbum=album;globalFavorites=false;mode='all';$('view-mode').value=mode;selectedDay=null;query='';$('photo-search').value='';await refresh();if(x.request)$('members-open').click();else if(x.photo){const p=photos.find(p=>p.id===x.photo);if(p)openViewer(p);}await loadNotifications();});list.append(b);}if(!notificationItems.length)list.textContent=t('אין התראות');});
$('notifications-close').onclick=()=>$('notifications-dialog').close();
setInterval(()=>{if(user&&document.visibilityState==='visible')loadNotifications().catch(console.debug);},15000);
document.addEventListener('visibilitychange',()=>{if(user&&document.visibilityState==='visible')loadNotifications().catch(console.warn);});

let planEditing=null,planLoadVersion=0,planCover=null,planCoverVersion=0;
function renderPlanCover(){const img=$('plan-cover-preview');img.hidden=!planCover;if(planCover)img.src=planCover;else img.removeAttribute('src');$('plan-cover-remove').hidden=!planCover;}
$('plan-cover-file').onchange=action(async()=>{const f=$('plan-cover-file').files[0];if(!f)return;const v=++planCoverVersion;if(f.size>20000000)throw Error(t('פעולה נכשלה'));const submit=$('plan-form').querySelector('[type=submit]');submit.disabled=true;try{const bitmap=await createImageBitmap(f).catch(()=>new Promise((resolve,reject)=>{const img=new Image(),url=URL.createObjectURL(f);img.onload=()=>{URL.revokeObjectURL(url);resolve(img);};img.onerror=()=>{URL.revokeObjectURL(url);reject(Error(t('פעולה נכשלה')));};img.src=url;}));try{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=360;const scale=Math.max(640/bitmap.width,360/bitmap.height);canvas.getContext('2d').drawImage(bitmap,(640-bitmap.width*scale)/2,(360-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale);let data=canvas.toDataURL('image/jpeg',.75);for(let q=.65;data.length>100000&&q>=.15;q-=.1)data=canvas.toDataURL('image/jpeg',q);if(data.length>100000)throw Error(t('פעולה נכשלה'));if(v===planCoverVersion){planCover=data;renderPlanCover();}}finally{bitmap.close?.();}}finally{if(v===planCoverVersion)submit.disabled=false;}});
$('plan-cover-remove').onclick=()=>{planCoverVersion++;planCover=null;$('plan-cover-file').value='';$('plan-form').querySelector('[type=submit]').disabled=false;renderPlanCover();};
const planDays=(date,today)=>Math.round((Date.parse(date)-Date.parse(today))/86400000);
const planAlbumCoverCache=new Map();
async function fillPlanAlbumCover(album,placeholder,version){const uid=user?.id;try{const key=uid+':'+album.id+':'+(album.cover_photo_id||'auto');let cached=planAlbumCoverCache.get(key);if(!cached||cached.until<Date.now()||!album.cover_photo_id){let p=album.cover_photo_id?ok(await client.from('photos').select('*').eq('album_id',album.id).eq('id',album.cover_photo_id).maybeSingle()):null;if(!p||!isPhoto(p))p=ok(await client.from('photos').select('*').eq('album_id',album.id).like('mime_type','image/%').order('created_at',{ascending:true}).limit(1).maybeSingle());if(!p)return;let url;if(isR2(p)){url=p.thumbnail_path?await r2Url(p,'thumbnail').catch(()=>r2Url(p)):await r2Url(p);}else{url=ok(await client.storage.from(BUCKET).createSignedUrl(p.thumbnail_path||p.storage_path,900)).signedUrl;}cached={url,until:Date.now()+240000};if(planAlbumCoverCache.size>100)planAlbumCoverCache.clear();planAlbumCoverCache.set(key,cached);}if(user?.id!==uid||version!==planLoadVersion||!placeholder.isConnected)return;const img=node('img',undefined,'plan-cover');img.alt=album.name;img.loading='eager';img.onerror=()=>{if(img.isConnected)img.replaceWith(placeholder);planAlbumCoverCache.delete(key);};placeholder.replaceWith(img);img.src=cached.url;}catch(e){console.debug('Event album cover unavailable',e);}}
async function loadPlans(){const version=++planLoadVersion;if(!user||mode!=='plans')return;const list=$('plans-list');const ids=albums.map(x=>x.id);const rows=ids.length?ok(await client.from('album_events').select('*').in('album_id',ids).order('event_date')):[];if(version!==planLoadVersion||mode!=='plans')return;list.replaceChildren();if(!rows.length)list.append(node('p',t('אין אירועים')));const now=new Date(),today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');let lastEventGroup='';for(const e of [...rows.filter(x=>x.event_date>=today),...rows.filter(x=>x.event_date<today).reverse()]){const group=e.event_date>=today?'upcoming':'past';if(group!==lastEventGroup){list.append(node('h3',t(group==='upcoming'?'אירועים קרובים':'אירועים קודמים'),'event-section-title'));lastEventGroup=group;}const album=albums.find(x=>x.id===e.album_id);if(!album)continue;const card=node('article',undefined,'plan-card');if(e.cover_data){const img=node('img',undefined,'plan-cover');img.src=e.cover_data;img.alt=e.title;img.loading='lazy';card.append(img);}else{const placeholder=node('div','✦','plan-cover-placeholder');card.append(placeholder);queueMicrotask(()=>fillPlanAlbumCover(album,placeholder,version));}const copy=node('div',undefined,'plan-copy');copy.append(node('h3',e.title),node('p',new Date(e.event_date+'T12:00:00').toLocaleDateString(locale())),node('small',album.name));card.append(copy);const days=planDays(e.event_date,today);if(e.countdown){const counter=node('div',undefined,'plan-counter');if(days>0)counter.append(node('strong',String(days)),node('span',t('ימים עד האירוע')));else counter.append(node('span',t(days===0?'היום הגדול הגיע!':'האירוע כבר התקיים')));card.append(counter);}const open=node('button',t('פתיחת האלבום'));open.onclick=action(async()=>{currentAlbum=album;mode='all';$('view-mode').value=mode;selectedDay=null;globalFavorites=false;await refresh();});const controls=node('div',undefined,'plan-controls');controls.append(open);card.append(controls);if(e.creator_id===user.id||album.owner_id===user.id){const edit=node('button',t('עריכת פרטים'));edit.onclick=()=>openPlan(e);const del=node('button',t('מחיקה'));del.onclick=action(async()=>{if(!confirm(t('למחוק לצמיתות?')))return;ok(await client.from('album_events').delete().eq('id',e.id).select('id').single());await loadPlans();});controls.append(edit,del);}list.append(card);}}
function openPlan(e=null){planEditing=e;planCoverVersion++;planCover=e?.cover_data||null;$('plan-cover-file').value='';$('plan-form').querySelector('[type=submit]').disabled=false;renderPlanCover();$('plan-title').value=e?.title||'';$('plan-date').value=e?.event_date||'';$('plan-countdown').value=e?(e.countdown?'yes':'no'):'';const select=$('plan-album');select.replaceChildren();for(const album of albums){const opt=node('option',album.name);opt.value=album.id;select.append(opt);}const fresh=node('option',t('אלבום חדש'));fresh.value='new';select.append(fresh);select.value=e?.album_id||currentAlbum?.id||'new';select.disabled=!!e;$('plan-dialog').showModal();}
$('plan-add').onclick=()=>openPlan();$('plan-cancel').onclick=()=>$('plan-dialog').close();
$('plan-form').onsubmit=action(async ev=>{ev.preventDefault();const title=$('plan-title').value.trim(),event_date=$('plan-date').value,choice=$('plan-countdown').value;if(!title||!event_date||!['yes','no'].includes(choice))return;const payload={title,event_date,countdown:choice==='yes',cover_data:planCover};const submit=$('plan-form').querySelector('[type=submit]');submit.disabled=true;try{if(planEditing){ok(await client.from('album_events').update(payload).eq('id',planEditing.id).select('id').single());}else{let album_id=$('plan-album').value;if(album_id==='new'){album_id=ok(await client.rpc('create_album',{n:title}));albums=ok(await client.from('albums').select('*').order('created_at',{ascending:false}));$('plan-album').append(Object.assign(node('option',title),{value:album_id}));$('plan-album').value=album_id;}ok(await client.from('album_events').insert({...payload,album_id}).select('id').single());}$('plan-dialog').close();await loadPlans();}finally{submit.disabled=false;}});
setInterval(()=>{if(user&&mode==='plans'&&document.visibilityState==='visible'&&!$('plan-dialog').open)loadPlans().catch(console.debug);},60000);


const normalizeHandle=s=>s.trim().replace(/^@/,'').toLowerCase();
async function loadOwnHandle(){const uid=user?.id;if(!uid)return;$('friend-handle').value='';const row=ok(await client.from('mazkeret_handles').select('username').eq('user_id',uid).maybeSingle());if(user?.id===uid){$('friend-handle').value=row?.username||'';$('friend-handle').dispatchEvent(new Event('input'));}}
async function saveOwnHandle(){const username=normalizeHandle($('friend-handle').value);if(!/^[a-z0-9_]{3,24}$/.test(username))throw Error(t('שם משתמש: 3–24 אותיות באנגלית, ספרות או קו תחתון'));const existing=ok(await client.from('mazkeret_handles').select('user_id').eq('user_id',user.id).maybeSingle());const result=existing?await client.from('mazkeret_handles').update({username}).eq('user_id',user.id).select('username').single():await client.from('mazkeret_handles').insert({username}).select('username').single();if(result.error?.code==='23505')throw Error(t('שם המשתמש תפוס'));ok(result);ok(await client.from('mazkeret_preferences').upsert({user_id:user.id,display_name:username}));$('friend-handle').value=username;}

async function loadFriends(){const uid=user.id;const rows=ok(await client.from('mazkeret_friendships').select('*').order('created_at',{ascending:false}));const ids=rows.map(x=>x.sender===uid?x.recipient:x.sender);const [handleResult,avatarResult]=await Promise.all(ids.length?[client.from('mazkeret_handles').select('user_id,username').in('user_id',ids),client.rpc('mazkeret_friend_avatars')]:[{data:[]},{data:[]}]);const handles=ok(handleResult);const avatars=avatarResult.data||[];if(user?.id!==uid)return;const list=$('friend-list');list.replaceChildren();for(const x of [...rows].sort((a,b)=>Number(b.accepted)-Number(a.accepted))){const id=x.sender===uid?x.recipient:x.sender;const username=handles.find(h=>h.user_id===id)?.username||'';const line=node('div',undefined,'friend-card');line.dataset.friendState=x.accepted?'friends':'requests';const avatar=node('span',username.slice(0,1).toUpperCase()||'?', 'friend-avatar');const src=avatars.find(v=>v.user_id===id)?.avatar_data;if(typeof src==='string'&&src.startsWith('data:image/jpeg;base64,')){const img=document.createElement('img');img.src=src;img.alt='';img.loading='lazy';avatar.replaceChildren(img);}const info=node('div',undefined,'friend-info');const name=node('strong',username);name.dir='ltr';info.append(name,node('small',t(x.accepted?'חברים':x.sender===uid?'בקשה נשלחה':'בקשת חברות')));const buttons=node('div',undefined,'friend-actions');if(!x.accepted&&x.recipient===uid){const b=node('button',t('אישור'),'friend-approve');b.type='button';b.onclick=action(async()=>{ok(await client.from('mazkeret_friendships').update({accepted:true}).eq('id',x.id).select('id').single());await loadFriends();await loadNotifications();});buttons.append(b);}const del=node('button',t(x.accepted?'הסרה':'ביטול'),'friend-remove');del.type='button';del.onclick=action(async()=>{ok(await client.from('mazkeret_friendships').delete().eq('id',x.id));await loadFriends();await loadNotifications();});buttons.append(del);line.append(avatar,info,buttons);list.append(line);}}
async function openFriends(){$('friends-dialog').append($('blocked-list'));if($('profile-dialog').open)$('profile-dialog').close();$('friend-result').replaceChildren();$('friend-list').replaceChildren();$('friend-qr-panel').hidden=true;$('friend-qr-image').replaceChildren();$('friend-link').value='';$('friend-search').value='';$('friends-dialog').showModal();await Promise.all([loadFriends(),loadAlbumInvites(),loadBlocks(),loadOwnershipTransfers()]);}$('friends-open').onclick=action(openFriends);
$('friends-close').onclick=()=>$('friends-dialog').close();
async function ownFriendLink(){const uid=user.id;const row=ok(await client.from('mazkeret_handles').select('username').eq('user_id',uid).maybeSingle());if(user?.id!==uid||!row)throw Error(t('יש לבחור שם משתמש תחילה'));const url=new URL('https://sivanelb1.github.io/mazkeret-app/');url.searchParams.set('friend',row.username);return url.href;}
$('friend-qr').onclick=action(async()=>{const url=await ownFriendLink();$('friend-link').value=url;await loadLibrary('qrcode');const qr=window.qrcode(0,'M');qr.addData(url);qr.make();$('friend-qr-image').innerHTML=qr.createSvgTag(5,20);$('friend-qr-panel').hidden=false;});
$('friend-whatsapp').onclick=action(async()=>{const url=await ownFriendLink();location.href='https://wa.me/?text='+encodeURIComponent(t('הוסיפו אותי במזכרת')+' '+url);});
async function openFriendLink(){const url=new URL(location.href);const name=url.searchParams.get('friend');if(!name||!/^[a-z0-9_]{3,24}$/.test(name)||!user)return;if($('push-settings').open||$('profile-dialog').open)return;url.searchParams.delete('friend');history.replaceState(null,'',url.href);await openFriends();$('friend-search').value=name;$('friend-find').click();}
$('friend-find').onclick=action(async()=>{const raw=$('friend-search').value.trim();const username=normalizeHandle(raw);let target;if(raw.includes('@')&&!raw.startsWith('@')){target=ok(await client.rpc('mazkeret_find_email',{address:raw}))[0];}else{if(!/^[a-z0-9_]{3,24}$/.test(username))return;target=ok(await client.from('mazkeret_handles').select('user_id,username').eq('username',username).maybeSingle());}const list=$('friend-result');list.replaceChildren();if(!target||target.user_id===user.id){list.textContent=t('לא נמצא חבר');return;}list.append(node('p',target.username));const b=node('button',t('שליחת בקשת חברות'));b.onclick=action(async()=>{const own=ok(await client.from('mazkeret_handles').select('user_id').eq('user_id',user.id).maybeSingle());if(!own)throw Error(t('יש לבחור שם משתמש תחילה'));const result=await client.from('mazkeret_friendships').insert({recipient:target.user_id});if(result.error?.code==='23505')throw Error(t('כבר קיימת בקשת חברות'));ok(result);list.replaceChildren();await loadFriends();});list.append(b);const block=node('button',t('חסימה'));block.onclick=action(async()=>{if(!confirm(t('לחסום משתמש זה?')))return;ok(await client.from('mazkeret_blocks').insert({blocked:target.user_id}));list.replaceChildren();await loadFriends();await loadAlbumInvites();await loadBlocks();});list.append(block);});


async function appendFriendInvitePicker(album,list,members){const uid=user.id;const rows=ok(await client.from('mazkeret_friendships').select('*').eq('accepted',true));const ids=rows.map(x=>x.sender===uid?x.recipient:x.sender).filter(id=>!members.some(m=>m.user_id===id));if(!ids.length)return;const handles=ok(await client.from('mazkeret_handles').select('user_id,username').in('user_id',ids));const pending=ok(await client.from('mazkeret_album_invites').select('recipient').eq('album_id',album.id));list.append(node('h3',t('הזמנת חברים לאלבום')));for(const h of handles){const line=node('p','@'+h.username);const b=node('button',t(pending.some(x=>x.recipient===h.user_id)?'בקשה נשלחה':'הזמנה לאלבום'));b.disabled=pending.some(x=>x.recipient===h.user_id);b.onclick=action(async()=>{ok(await client.from('mazkeret_album_invites').insert({album_id:album.id,recipient:h.user_id}));b.disabled=true;b.textContent=t('בקשה נשלחה');});line.append(b);list.append(line);}}
async function loadAlbumInvites(){const uid=user.id;const rows=ok(await client.from('mazkeret_album_invites').select('*').eq('recipient',uid));const ids=[...new Set(rows.map(x=>x.sender))];const handles=ids.length?ok(await client.from('mazkeret_handles').select('user_id,username').in('user_id',ids)):[];if(user?.id!==uid)return;const list=$('album-invite-list');list.replaceChildren();if(rows.length)list.append(node('h3',t('הזמנות לאלבומים')));for(const x of rows){const line=node('p',t('הזמנה לאלבום')+' · '+(handles.find(h=>h.user_id===x.sender)?.username||''));for(const accept of [true,false]){const b=node('button',t(accept?'אישור':'דחייה'));b.onclick=action(async()=>{if(accept){const id=ok(await client.rpc('mazkeret_accept_invite',{i:x.id}));await refresh();const album=albums.find(a=>a.id===id);if(album){currentAlbum=album;mode='all';globalFavorites=false;selectedDay=null;$('view-mode').value=mode;$('friends-dialog').close();await refresh();}}else ok(await client.from('mazkeret_album_invites').delete().eq('id',x.id));await loadAlbumInvites();await loadNotifications();});line.append(b);}list.append(line);}}


async function showAccountTags(album,photo=null){const uid=user.id;const list=$('tag-friends-list');list.replaceChildren();if(!$('tag-friends-dialog').open)$('tag-friends-dialog').showModal();let q=client.from('mazkeret_tags').select('*').eq('album_id',album.id);q=photo?q.eq('photo_id',photo.id):q.is('photo_id',null);const tags=ok(await q);const friends=ok(await client.from('mazkeret_friendships').select('*').eq('accepted',true));const members=ok(await client.rpc('mazkeret_members',{a:album.id}));const ids=friends.map(f=>f.sender===uid?f.recipient:f.sender).filter(id=>members.some(m=>m.user_id===id));const all=[...new Set([...ids,...tags.map(x=>x.tagged_user)])];const handles=all.length?ok(await client.from('mazkeret_handles').select('user_id,username').in('user_id',all)):[];if(user?.id!==uid)return;const canAdd=photo?canEdit(photo):album.owner_id===uid;for(const tag of tags){const line=node('p','@'+(handles.find(h=>h.user_id===tag.tagged_user)?.username||''));if(tag.tagger===uid||tag.tagged_user===uid||album.owner_id===uid){const b=node('button',t('הסרה'));b.onclick=action(async()=>{ok(await client.from('mazkeret_tags').delete().eq('id',tag.id));await showAccountTags(album,photo);});line.append(b);}list.append(line);}if(canAdd)for(const id of ids.filter(id=>!tags.some(x=>x.tagged_user===id))){const line=node('p','@'+(handles.find(h=>h.user_id===id)?.username||''));const b=node('button',t('תיוג חברים'));b.onclick=action(async()=>{ok(await client.from('mazkeret_tags').insert({album_id:album.id,photo_id:photo?.id||null,tagged_user:id}));await showAccountTags(album,photo);});line.append(b);list.append(line);}if(!list.children.length)list.textContent=t('אין חברים זמינים לתיוג');}
$('tag-friends-close').onclick=()=>$('tag-friends-dialog').close();

$('account-email-edit').onclick=()=>{$('account-email-fields').hidden=false;$('account-new-email').value='';$('account-email-status').textContent='';$('account-new-email').focus();};
$('account-email-cancel').onclick=()=>{$('account-email-fields').hidden=true;$('account-new-email').value='';};
$('account-email-send').onclick=async()=>{const input=$('account-new-email'),out=$('account-email-status'),button=$('account-email-send'),email=input.value.trim();if(!email||!input.checkValidity()||email.toLowerCase()===user?.email?.toLowerCase()){out.textContent=t('הזינו כתובת מייל חדשה ותקינה');return;}button.disabled=true;try{ok(await client.auth.updateUser({email},{emailRedirectTo:location.origin+location.pathname}));out.textContent=t('נשלחה בקשת אישור. בדקו את המייל הנוכחי והחדש. הכתובת תשתנה לאחר האימות.');$('account-email-fields').hidden=true;}catch(e){out.textContent=t('שגיאה: ')+(e?.message||'');}finally{button.disabled=false;}};
async function loadOwnershipTransfers(){const uid=user.id;const rows=ok(await client.from('album_ownership_requests').select('*'));if(user?.id!==uid)return;for(const id of ['account-transfers','friend-transfers']){const box=$(id);box.replaceChildren();for(const x of rows){const album=albums.find(a=>a.id===x.album_id);const line=node('p',(album?.name||t('אלבום'))+' · '+t(x.recipient===uid?'בקשה לקבלת בעלות':'ממתין לאישור העברת בעלות'));if(x.recipient===uid){const b=node('button',t('אישור'));b.type='button';b.onclick=action(async()=>{if(!confirm(t('לקבל בעלות על האלבום?')))return;ok(await client.rpc('accept_album_ownership',{a:x.album_id}));await refresh();await loadOwnershipTransfers();});line.append(b);}const c=node('button',t(x.recipient===uid?'דחייה':'ביטול'));c.type='button';c.onclick=action(async()=>{ok(await client.from('album_ownership_requests').delete().eq('album_id',x.album_id));await loadOwnershipTransfers();});line.append(c);box.append(line);}}
const box=$('account-transfer-options');box.replaceChildren();for(const a of albums.filter(a=>a.owner_id===uid&&!rows.some(x=>x.album_id===a.id))){const members=ok(await client.rpc('mazkeret_members',{a:a.id}));if(user?.id!==uid)return;const others=members.filter(m=>m.user_id!==uid);if(!others.length)continue;const line=node('div');line.append(node('strong',a.name));const select=node('select');for(const m of others){const o=node('option',m.display_name||m.user_id.slice(0,8));o.value=m.user_id;select.append(o);}const b=node('button',t('בקשת העברת בעלות'));b.type='button';b.onclick=action(async()=>{if(!confirm(t('לשלוח בקשת העברת בעלות?')))return;ok(await client.from('album_ownership_requests').insert({album_id:a.id,sender:uid,recipient:select.value}));await loadOwnershipTransfers();});line.append(select,b);box.append(line);}}
$('profile-account-pane').addEventListener('accountopen',action(loadOwnershipTransfers));
async function loadDeletionRequest(){const uid=user.id;const row=ok(await client.from('account_deletion_requests').select('requested_at').eq('user_id',uid).maybeSingle());if(user?.id!==uid)return;$('account-delete-request').hidden=!!row;$('account-delete-cancel').hidden=!row;$('account-delete-status').textContent=row?t('בקשת המחיקה ממתינה לטיפול. החשבון והזיכרונות עדיין קיימים.'):'';}
$('account-delete-request').onclick=action(async()=>{if(!confirm(t('לשלוח בקשה למחיקת החשבון? החשבון לא יימחק עד לבדיקת האלבומים המשותפים.')))return;ok(await client.from('account_deletion_requests').insert({user_id:user.id}));await loadDeletionRequest();});
$('account-delete-cancel').onclick=action(async()=>{ok(await client.from('account_deletion_requests').delete().eq('user_id',user.id));await loadDeletionRequest();});
$('profile-account-pane').addEventListener('accountopen',action(loadDeletionRequest));
async function accountPhotos(){const uid=user.id,rows=[];for(let offset=0;;offset+=500){const batch=ok(await client.from('photos').select('*').eq('uploader_id',uid).order('id').range(offset,offset+499));if(user?.id!==uid)throw Error('Session changed');rows.push(...batch);if(batch.length<500)return rows;}}
$('profile-account-pane').addEventListener('accountopen',action(async()=>{const uid=user.id;$('account-storage').textContent='…';$('account-blocks').append($('blocked-list'));await loadBlocks();if(user?.id!==uid)return;const rows=await accountPhotos();if(user?.id!==uid)return;const bytes=rows.reduce((n,p)=>n+(Number(p.file_size)||0),0);$('account-storage').textContent=rows.length+' '+t('תמונות וסרטונים')+' · '+(bytes/1048576).toFixed(1)+' MB';}));
$('account-backup').onclick=action(async()=>{const rows=await accountPhotos();if(!rows.length)return;if(!confirm(t('הורדת התמונות שלי')+' ('+rows.length+')?'))return;$('profile-dialog').close();await downloadZip(rows);});
async function loadBlocks(){const uid=user.id;const rows=ok(await client.from('mazkeret_blocks').select('blocked').eq('blocker',uid));const ids=rows.map(x=>x.blocked);const handles=ids.length?ok(await client.from('mazkeret_handles').select('user_id,username').in('user_id',ids)):[];if(user?.id!==uid)return;const list=$('blocked-list');list.replaceChildren();if(rows.length&&!$('account-blocks').contains(list))list.append(node('h3',t('משתמשים חסומים')));if(!rows.length&&$('account-blocks').contains(list))list.append(node('p',t('אין משתמשים חסומים')));for(const x of rows){const line=node('p',handles.find(h=>h.user_id===x.blocked)?.username||'');const b=node('button',t('ביטול חסימה'));b.onclick=action(async()=>{ok(await client.from('mazkeret_blocks').delete().eq('blocker',uid).eq('blocked',x.blocked));await loadBlocks();});line.append(b);list.append(line);}}
let profileIntroUser=null;
$('profile-dialog').addEventListener('close',()=>{const uid=profileIntroUser;profileIntroUser=null;$('profile-intro').hidden=true;if(uid&&user?.id===uid)client.from('mazkeret_preferences').upsert({user_id:uid,profile_intro_seen:true}).then(r=>{if(r.error)console.debug(r.error);});});
let avatarData=null;
function renderAvatar(){const head=$('nav-profile');head.style.backgroundImage=avatarData?`url(${JSON.stringify(avatarData)})`:'';head.classList.toggle('has-avatar',!!avatarData);const img=$('avatar-preview');img.hidden=!avatarData;if(avatarData)img.src=avatarData;else img.removeAttribute('src');}
$('avatar-file').onchange=action(async()=>{const f=$('avatar-file').files[0];if(!f)return;if(f.size>20000000)throw Error(t('פעולה נכשלה'));const bitmap=await createImageBitmap(f);try{const canvas=document.createElement('canvas');canvas.width=canvas.height=160;const side=Math.min(bitmap.width,bitmap.height);canvas.getContext('2d').drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,160,160);avatarData=canvas.toDataURL('image/jpeg',0.7);renderAvatar();}finally{bitmap.close();}});
$('avatar-remove').onclick=()=>{avatarData=null;$('avatar-file').value='';renderAvatar();};
$('request-share').onclick=action(async()=>{if(!currentAlbum?.request_token)return;const url=new URL('./',location.href);url.searchParams.set('request',currentAlbum.request_token);if(navigator.share){try{await navigator.share({title:currentAlbum.name,url:url.toString()});return;}catch(e){if(e.name==='AbortError')return;}}await navigator.clipboard.writeText(url.toString());status(t('קישור ההזמנה הועתק!'));});


let tagNames=[];


let globalFavorites=false,favoritePhotos=[],zoom=1,pinch=null;
$('global-favorites').onclick=action(async()=>{if(!user||!currentAlbum)return;$('workspace').classList.remove('albums-page');const ids=ok(await client.from('photo_favorites').select('photo_id').eq('user_id',user.id)).map(x=>x.photo_id);favorites=new Set(ids);favoritePhotos=[];for(let j=0;j<ids.length;j+=100){const rows=ok(await client.from('photos').select('*').in('id',ids.slice(j,j+100)));for(const p of rows){try{if(isR2(p)){p.url=await r2Url(p);p.thumbUrl=p.thumbnail_path?await r2Url(p,'thumbnail').catch(()=>p.url):p.url;}else p.url=ok(await client.storage.from(BUCKET).createSignedUrl(p.storage_path,900)).signedUrl;favoritePhotos.push(p);}catch{}}}globalFavorites=true;mode='favorites';$('view-mode').value=mode;selectedDay=null;query='';$('photo-search').value='';selectedPhotos.clear();renderGallery();$('gallery-label').textContent=t('כל המועדפים');$('gallery').scrollIntoView({block:'start'});});
$('share-selected').onclick=action(async()=>{const list=current().filter(p=>selectedPhotos.has(p.id));if(!list.length)return;const total=list.reduce((n,p)=>n+p.file_size,0);if(total>250*1024*1024)throw Error(t('האלבום גדול מ־250MB. כרגע כדאי להוריד אותו בחלקים לפי ימים.'));const files=await withTransfer('מוריד זיכרונות',list.length,total,async()=>{const result=[];for(const p of list){if(transfer.cancelled)throw Error(t('הפעולה בוטלה.'));result.push(new File([await getBlob(p)],p.file_name,{type:p.mime_type}));}return result;});if(navigator.canShare?.({files})){try{await navigator.share({files});return;}catch(e){if(e.name==='AbortError')return;}}await downloadZip(list);});
const distance=e=>Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY);
$('viewer-content').addEventListener('touchstart',e=>{if(e.touches.length===2&&$('viewer-content').querySelector('img'))pinch={distance:distance(e),zoom};},{passive:true});
$('viewer-content').addEventListener('touchmove',e=>{if(!pinch||e.touches.length!==2)return;e.preventDefault();zoom=Math.max(1,Math.min(4,pinch.zoom*distance(e)/Math.max(1,pinch.distance)));const img=$('viewer-content').querySelector('img');if(img)img.style.transform='scale('+zoom+')';},{passive:false});
$('viewer-content').addEventListener('touchend',()=>{pinch=null;},{passive:true});


function switchAppView(m){$('workspace').classList.remove('albums-page');globalFavorites=false;mode=m;$('view-mode').value=m==='plans'?'events':m;selectedDay=null;selectedPhotos.clear();selecting=false;if(m==='dates')renderCalendar();renderGallery();document.querySelector('.app-scroll').scrollTop=0;}
for(const [id,m] of [['tab-feed','all'],['tab-map','map'],['tab-calendar','dates'],['tab-plans','plans'],['nav-home','all']])$(id).onclick=()=>switchAppView(m);
$('nav-add').onclick=()=>currentAlbum?$('upload').click():$('new-album').click();$('app-new').onclick=()=>$('new-album').click();$('nav-profile').onclick=()=> $('profile-open').click();$('nav-favorites').onclick=()=>$('global-favorites').click();$('nav-albums').onclick=()=>{switchAppView('all');$('workspace').classList.add('albums-page');$('nav-home').classList.remove('active');$('nav-albums').classList.add('active');document.querySelector('.app-scroll').scrollTop=0;};
async function pushCall(body){return ok(await client.functions.invoke('mazkeret-push',{body}));}
async function restorePush(uid){if(!('serviceWorker' in navigator)||!('Notification' in window)||!('PushManager' in window))return;if(Notification.permission!=='granted')throw Error('permission');const reg=await navigator.serviceWorker.getRegistration();const sub=await reg?.pushManager?.getSubscription();if(user?.id!==uid)return;let active=sub;if(!active){const ready=await navigator.serviceWorker.ready;const config=await pushCall({action:'config'});if(user?.id!==uid||!config.ready)return;const key=Uint8Array.from(atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-config.publicKey.length%4)%4)),c=>c.charCodeAt(0));active=await ready.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});}if(user?.id!==uid)return;await pushCall({action:'subscribe',subscription:active.toJSON()});}
async function disablePush(keepSubscription=false){if(!('serviceWorker' in navigator))return;const reg=await navigator.serviceWorker.getRegistration();const sub=await reg?.pushManager?.getSubscription();if(sub){await pushCall({action:'remove',endpoint:sub.endpoint});if(!keepSubscription)await sub.unsubscribe();}}
$('push-enable').onclick=action(async()=>{if(!user||!('Notification' in window)||!('PushManager' in window)){$('push-message').textContent=t('יש לפתוח את האפליקציה ממסך הבית במכשיר תומך');return;}const uid=user.id;const permission=await Notification.requestPermission();if(permission!=='granted'||user?.id!==uid){$('push-message').textContent=t('יש לאפשר התראות בהגדרות המכשיר');return;}const reg=await navigator.serviceWorker.ready;const config=await pushCall({action:'config'});if(user?.id!==uid||!config.ready)return;const key=Uint8Array.from(atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-config.publicKey.length%4)%4)),c=>c.charCodeAt(0));let sub=await reg.pushManager.getSubscription();if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});if(user?.id!==uid){await sub.unsubscribe();return;}await pushCall({action:'subscribe',subscription:sub.toJSON()});localStorage.setItem('mazkeret-push-choice:'+uid,'yes');$('push-later').click();});
$('push-disable').onclick=action(async()=>{await disablePush();if(user)localStorage.setItem('mazkeret-push-choice:'+user.id,'no');$('push-later').click();});

function openPushSettings(first=false){$('push-message').textContent='';$('push-settings').showModal();}
$('push-settings-link').onclick=()=>{$('notifications-dialog').close();openPushSettings();};
$('profile-push').onclick=()=>{$('profile-dialog').close();openPushSettings();};
$('push-later').onclick=()=>{if(user&&!localStorage.getItem('mazkeret-push-choice:'+user.id))localStorage.setItem('mazkeret-push-choice:'+user.id,'later');$('push-settings').close();setTimeout(()=>openFriendLink().catch(console.warn),500);if(profileIntroUser===user?.id&&!$('profile-dialog').open)$('profile-dialog').showModal();};

let scanStream=null,scanRun=0,scanTimer=null;
function stopFriendScan(){scanRun++;clearTimeout(scanTimer);scanStream?.getTracks().forEach(t=>t.stop());scanStream=null;$('scan-video').srcObject=null;}
$('friend-scan').onclick=()=>{stopFriendScan();$('scan-consent').hidden=false;$('scan-preview').hidden=true;$('scan-status').textContent='';$('friend-scan-dialog').showModal();};
$('friend-scan-close').onclick=()=>$('friend-scan-dialog').close();
$('friend-scan-dialog').addEventListener('close',stopFriendScan);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&$('friend-scan-dialog').open)$('friend-scan-dialog').close();});
$('scan-allow').onclick=async()=>{const run=++scanRun,uid=user?.id;$('scan-allow').disabled=true;try{await loadLibrary('jsQR');if(run!==scanRun||!$('friend-scan-dialog').open)return;if(!navigator.mediaDevices?.getUserMedia||!window.jsQR)throw Error('unsupported');const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});if(run!==scanRun||!$('friend-scan-dialog').open||user?.id!==uid){stream.getTracks().forEach(t=>t.stop());return;}scanStream=stream;const video=$('scan-video');video.srcObject=stream;await video.play();if(run!==scanRun)return;$('scan-consent').hidden=true;$('scan-preview').hidden=false;$('scan-status').textContent=t('מקמו את קוד ה-QR בתוך המסגרת');const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});const tick=()=>{if(run!==scanRun||user?.id!==uid){stopFriendScan();return;}if(video.readyState>=2&&video.videoWidth){const scale=Math.min(1,640/video.videoWidth);canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);ctx.drawImage(video,0,0,canvas.width,canvas.height);const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);const code=window.jsQR(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'});if(code){try{const url=new URL(code.data),name=url.searchParams.get('friend');if(url.origin==='https://sivanelb1.github.io'&&url.pathname==='/mazkeret-app/'&&/^[a-z0-9_]{3,24}$/.test(name||'')){stopFriendScan();$('friend-scan-dialog').close();$('friend-search').value=name;$('friend-find').click();return;}}catch{}$('scan-status').textContent=t('זה אינו קוד חבר של מזכרת');}}scanTimer=setTimeout(tick,180);};tick();}catch(e){if(run===scanRun){stopFriendScan();$('scan-status').textContent=t('לא ניתן לפתוח מצלמה. בדקו את הרשאות המכשיר');}}finally{$('scan-allow').disabled=false;}};
})();

$('upload-place').oninput=()=>{uploadLocation=null;const q=$('upload-place').value.trim(),run=++uploadSearchRun,list=$('upload-place-results');clearTimeout(uploadSearchTimer);list.replaceChildren();if(q.length<2)return;function draw(items){if(run!==uploadSearchRun||!$('upload-dialog').open)return;list.replaceChildren();for(const item of items.slice(0,12)){const b=node('button',item.label);b.type='button';b.onclick=()=>{uploadSearchRun++;uploadLocation=item;$('upload-place').value=item.label;list.replaceChildren();};list.append(b);}}const local=quickPlaces.filter(x=>x.slice(0,2).some(n=>normalizePlace(n).includes(normalizePlace(q)))).map(x=>({label:x[0]+' · '+x[1],lat:x[2],lng:x[3]}));draw(local);uploadSearchTimer=setTimeout(async()=>{try{const url=new URL('https://photon.komoot.io/api/');url.searchParams.set('q',q);url.searchParams.set('limit','10');const res=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer'});if(!res.ok)throw Error('search');const data=await res.json();draw([...local,...(data.features||[]).map(f=>({label:[f.properties.name,f.properties.city,f.properties.country].filter(Boolean).join(', '),lat:f.geometry.coordinates[1],lng:f.geometry.coordinates[0]})).filter(x=>x.label&&Number.isFinite(x.lat)&&Number.isFinite(x.lng))]);}catch(e){if(run===uploadSearchRun&&!local.length)list.textContent=t('חיפוש המיקום אינו זמין כרגע');}},450);};

$('map-search').oninput=()=>{$('map-photos').hidden=true;renderMap(current());};$('viewer-map-open').onclick=()=>{if(!viewing)return;const p=viewing;closeViewer();mapAlbum=p.album_id;$('map-search').value=p.place||'';switchAppView('map');};
