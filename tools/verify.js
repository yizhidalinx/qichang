// Run from the project root. The IDE's standalone compilers are optional on other systems.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const root=path.resolve(__dirname,'..','miniprogram')
const manifest=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8'))
const allPages=manifest.pages.concat((manifest.subPackages||[]).flatMap(p=>p.pages.map(f=>p.root+'/'+f)))
const components=new Set(Object.values(manifest.usingComponents).map(v=>v.replace(/^\//,'')))
for(const page of allPages){
 const config=JSON.parse(fs.readFileSync(path.join(root,page+'.json'),'utf8'))
 for(const ref of Object.values(config.usingComponents||{})){
   if(ref.startsWith('/'))components.add(ref.slice(1))
   else if(!ref.includes('://'))components.add(path.posix.join(path.posix.dirname(page),ref))
 }
}
const bases=allPages.concat([...components])
const files=fs.readdirSync(root,{recursive:true}).map(f=>f.replace(/\\/g,'/')).filter(f=>fs.statSync(path.join(root,f)).isFile())
const js=files.filter(p=>p.endsWith('.js'))
for(const f of files.filter(p=>p.endsWith('.json')))JSON.parse(fs.readFileSync(path.join(root,f),'utf8'))
for(const f of js){
 const p=spawnSync(process.execPath,['--check',f],{cwd:root,encoding:'utf8'})
 assert.equal(p.status,0,p.stderr)
}
for(const base of bases){
 for(const suffix of ['.js','.json','.wxml','.wxss'])assert.ok(files.includes(base+suffix),base+suffix)
 const markup=fs.readFileSync(path.join(root,base+'.wxml'),'utf8')
 const logic=fs.readFileSync(path.join(root,base+'.js'),'utf8')
 for(const [,asset] of markup.matchAll(/\/assets\/([a-z0-9/-]+\.(?:png|jpg))/g))assert.ok(files.includes('assets/'+asset),base+' missing '+asset)
 for(const [,action] of markup.matchAll(/(?:bind|catch):?[a-z]+="([a-zA-Z0-9_]+)"/g))assert.ok(logic.includes(action+'('),base+' missing '+action)
}
console.log('OK '+allPages.length+' pages, '+components.size+' components, '+js.length+' JS files, static resources and bindings')
const compiler=process.env.WECHAT_COMPILERS||''
for(const [exe,ext] of [['wcc.exe','.wxml'],['wcsc.exe','.wxss']]){
 const bin=path.join(compiler,exe)
 if(!compiler||!fs.existsSync(bin)){console.log('SKIP '+exe+' (set WECHAT_COMPILERS)');continue}
 const pages=files.filter(p=>p.endsWith(ext)).map(f=>'./'+f)
 const r=spawnSync(bin,pages,{cwd:root,encoding:'utf8',maxBuffer:16000000})
 assert.equal(r.status,0,r.stderr)
 assert.ok(r.stdout.trim().length,'No output: '+exe)
 console.log('OK '+exe+' compiled '+pages.length+' files')
}
