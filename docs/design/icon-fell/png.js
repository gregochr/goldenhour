const {chromium}=require('playwright');const fs=require('fs');
const J=[['svg/favicon.svg','files/favicon.png',48],['svg/icon-square.svg','files/apple-touch-icon.png',180],['svg/icon-square.svg','files/pwa-192x192.png',192],['svg/icon-square.svg','files/pwa-512x512.png',512],['svg/icon-maskable.svg','files/pwa-maskable-512x512.png',512],
 ['svg/favicon-16.svg','files/extra-favicon-16.png',16],['svg/favicon.svg','files/extra-favicon-32.png',32]];
(async()=>{const b=await chromium.launch();const p=await b.newPage({deviceScaleFactor:1});
for(const [src,dst,n] of J){const s=fs.readFileSync(src,'utf8');await p.setViewportSize({width:n,height:n});
 await p.setContent(`<html><body style="margin:0;background:transparent">${s.replace('<svg ',`<svg width="${n}" height="${n}" `)}</body></html>`);
 await p.screenshot({path:dst,omitBackground:true,clip:{x:0,y:0,width:n,height:n}})}
await b.close()})();
