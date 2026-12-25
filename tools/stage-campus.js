'use strict'
// Never put deployment.json or the one-time proof in the application, repo or shipping ZIP.
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto')
const root=path.resolve(__dirname,'..')
const config=require('../miniprogram/core/campus-config')
const appid=require('../project.config.json').appid
if(!config.cloudEnv||config.functionName!=='qichangCampus')throw Error('请先绑定校园云环境')
const dest=path.join(root,'local','deploy','qichangCampus')
const pathConfig=path.join(dest,'deployment.json')
const pathProof=path.join(root,'local','claim-args.json')
fs.mkdirSync(dest,{recursive:true})
function write(p,data){fs.writeFileSync(p,JSON.stringify(data),{mode:0o600,flag:'wx'})}
if(!fs.existsSync(pathConfig)){
 if(!process.argv.includes('--first'))throw Error('缺少原始部署密钥，请恢复已备份的 local/deploy/qichangCampus/deployment.json。首次部署使用 --first')
 const proof=crypto.randomBytes(32).toString('hex')
 write(pathProof,[proof])
 write(pathConfig,{secret:crypto.randomBytes(32).toString('hex'),ownerDigest:crypto.createHash('sha256').update(proof).digest('hex'),claimBefore:Date.now()+3600000,appid,env:config.cloudEnv})
}
const secret=JSON.parse(fs.readFileSync(pathConfig,'utf8'))
if(secret.appid!==appid||secret.env!==config.cloudEnv)throw Error('环境不匹配')
if(!appid||!secret.env||!Number.isSafeInteger(secret.claimBefore)||secret.claimBefore<=0||
   ![secret.secret,secret.ownerDigest].every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)))throw Error('部署配置缺失或损坏，已停止')
for(const name of ['index.js','service.js','package.json','package-lock.json'])fs.copyFileSync(path.join(root,'cloudfunctions/qichangCampus',name),path.join(dest,name))
for (const name of ['campus-engine','campus-teams','campus-ops','campus-trips','campus-growth','yanbian-lite']) {
  fs.copyFileSync(path.join(root,'miniprogram/core',name+'.js'),path.join(dest,name+'.js'))
}
console.log('Staged qichangCampus in local/deploy, private configuration excluded from distribution')
