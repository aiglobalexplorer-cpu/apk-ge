const CACHE="portfolio-v1";
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll([".","index.html","app.js","style.css","manifest.webmanifest","icons/icon.svg","icons/icon.svg"])));self.skipWaiting();});
self.addEventListener("activate",e=>e.waitUntil(clients.claim()));
self.addEventListener("fetch",e=>{
  const url=new URL(e.request.url);
  if(url.pathname.includes("/data/")){ // נתונים: רשת קודם, מטמון כגיבוי
    e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(CACHE).then(x=>x.put(e.request,c));return r;}).catch(()=>caches.match(e.request)));
  }else{
    e.respondWith(caches.match(e.request).then(r=>r||fetch(e.request)));
  }
});
