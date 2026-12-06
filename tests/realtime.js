// Plays one full real-time run with the bot and reports how long it survived and the score.
const { chromium } = require('playwright'); const http=require('http'),fs=require('fs'),path=require('path');
const root=path.resolve(__dirname,'..');
const srv=http.createServer((q,r)=>{const f=path.join(root,q.url.split('?')[0]==='/'?'index.html':q.url.split('?')[0]);fs.readFile(f,(e,d)=>{if(e){r.writeHead(404);r.end();}else{r.writeHead(200,{'content-type':f.endsWith('.html')?'text/html':'text/javascript'});r.end(d);}});});
const src=fs.readFileSync(path.join(__dirname,'bot-test.js'),'utf8'); const BOT=eval('('+src.match(/const BOT = (\(\) => \{[\s\S]*?\n\});/)[1]+')');
(async()=>{await new Promise(r=>srv.listen(0,r));const b=await chromium.launch();const p=await (await b.newContext({viewport:{width:393,height:852}})).newPage();
await p.goto('http://127.0.0.1:'+srv.address().port+'/');await p.waitForTimeout(500);await p.click('#c');await p.evaluate(`(${BOT})()`);
const t0=Date.now();let log=[];while(Date.now()-t0<260000){await p.waitForTimeout(5000);const s=await p.evaluate(()=>({st:window.__pd.state,sc:window.__pd.G.score,t:Math.round(window.__pd.G.t),l:window.__pd.G.lives}));log.push(s);if(s.st==='over')break;}
console.log(JSON.stringify(log.slice(-4)));await b.close();srv.close();})();
