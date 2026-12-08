const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('whatsapp-profile-service/server.js','utf8');
const functions=['pruneMemoryCaches','cachePhotoInMemory','releaseIdleApiPage','getInternalApiPage','closeInternalApiPage'];
// Extract the real top-level declarations; no HTTP server, WhatsApp or disk writes.
const ts=require('typescript'),ast=ts.createSourceFile('server.js',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
const declarations=ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&functions.includes(n.name?.text)).map(n=>n.getText(ast)).join('\n');assert.equal(ast.statements.filter(n=>ts.isFunctionDeclaration(n)&&functions.includes(n.name?.text)).length,functions.length);
const rt={cache:new Map(),missCache:new Map(),apiPage:null,apiLastUsedAt:0,activePhotoLookups:0,starting:false,recovering:false,page:{main:true}};
const ctx={rt,Date,console,PHOTO_MEMORY_MAX_BYTES:16*1024*1024,PHOTO_MEMORY_MAX_ENTRIES:256,PHOTO_MISS_MAX_ENTRIES:1024,CACHE_MS:6*3600000,MISS_CACHE_MS:30*60000,API_PAGE_IDLE_MS:2*60000};vm.createContext(ctx);vm.runInContext(declarations,ctx);
(async()=>{
 const now=Date.now();for(let i=0;i<300;i++)ctx.cachePhotoInMemory('p'+i,{body:Buffer.alloc(100000),at:now});let p=ctx.pruneMemoryCaches();assert.ok(p.entries<=256&&p.bytes<=16*1024*1024);
 rt.cache.set('old',{body:Buffer.from('old'),at:now-7*3600000});rt.missCache.set('old',now-31*60000);for(let i=0;i<1100;i++)rt.missCache.set('m'+i,now);ctx.pruneMemoryCaches(now);assert.equal(rt.cache.has('old'),false);assert.equal(rt.missCache.has('old'),false);assert.equal(rt.missCache.size,1024);
 let closed=0;const main=rt.page;rt.apiPage={isClosed:()=>false,close:async()=>{closed++}};rt.apiLastUsedAt=now;assert.equal(await ctx.releaseIdleApiPage(now+60000),false);rt.activePhotoLookups=1;assert.equal(await ctx.releaseIdleApiPage(now+180000),false);rt.activePhotoLookups=0;assert.equal(await ctx.releaseIdleApiPage(now+180000),true);assert.equal(closed,1);assert.equal(rt.apiPage,null);assert.equal(rt.page,main);
 rt.apiPage={isClosed:()=>false,close:async()=>{throw Error('busy')}};assert.equal(await ctx.releaseIdleApiPage(now+180000),false);assert.ok(rt.apiPage,'failed close retains handle for retry');
 // Consultas simultâneas reutilizam a caixa principal, sem abrir outra aba,
 // navegar ou alterar a sessão. O teste usa as funções reais em um navegador falso.
 let opened=0,navigated=0,mainClosed=0;
 rt.browser={newPage:async()=>{opened++;throw Error('second WhatsApp tab forbidden')}};
 rt.page={isClosed:()=>false,waitForFunction:async()=>{},goto:async()=>{navigated++},close:async()=>{mainClosed++}};
 ctx.ensureBrowser=async()=>{};rt.apiPage=null;
 const pages=await Promise.all([ctx.getInternalApiPage(),ctx.getInternalApiPage()]);
 assert.ok(pages.every(page=>page===rt.page));assert.equal(opened,0);assert.equal(navigated,0);
 rt.apiPage=rt.page;
 assert.equal(await ctx.releaseIdleApiPage(now+180000),false);await ctx.closeInternalApiPage();assert.equal(mainClosed,0);
 // Ausência/fechamento e API ainda indisponível não criam uma aba alternativa.
 rt.page.waitForFunction=async()=>{throw Error('not ready')};assert.equal(await ctx.getInternalApiPage(),rt.page);
 rt.page.isClosed=()=>true;assert.equal(await ctx.getInternalApiPage(),null);
 rt.page=null;assert.equal(await ctx.getInternalApiPage(),null);assert.equal(opened,0);
 let legacyClosed=0;rt.apiPage={isClosed:()=>false,close:async()=>{legacyClosed++}};
 await ctx.closeInternalApiPage();assert.equal(legacyClosed,1);assert.equal(rt.apiPage,null);
 console.log('PASS: bounded RAM caches; single WhatsApp tab reused; concurrent calls open no tabs; cleanup preserves main session; legacy tab cleanup works. No network or persistent writes.');
})().catch(e=>{console.error(e);process.exitCode=1});
