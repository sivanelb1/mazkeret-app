// Network only: never cache private photos, tokens or account responses.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',()=>{});

// Generic notification only; never trust a payload URL or expose album data.
self.addEventListener('push',e=>{e.waitUntil(self.registration.showNotification('מזכרת | MAZKERET',{body:'יש לך עדכון חדש · You have a new update',tag:'mazkeret-update',icon:new URL('icon-192.png',self.registration.scope).href}));});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil((async()=>{const url=self.registration.scope;const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const existing=windows.find(w=>w.url.startsWith(url));if(existing)return existing.focus();return self.clients.openWindow(url);})());});
