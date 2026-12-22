// 員工頁的小幫手：只讓手機把員工頁當成 App 安裝，不存任何東西、只管 staff.html，不影響官網其他頁
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {}); // 不攔截，照常上網拿最新內容
