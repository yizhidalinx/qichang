'use strict'
// Source distribution omits all live credentials. Share only the existing
// campus decryption key, not the one-time owner proof or desktop access key.
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const root = path.resolve(__dirname, '..')
const src = path.join(root, 'cloudfunctions/qichangReminder')
const dest = path.join(root,'local/deploy/qichangReminder')
const {appid,env,secret} = require('../local/deploy/qichangCampus/deployment.json')
if (appid !== require('../project.config.json').appid || env !== require('../miniprogram/core/campus-config').cloudEnv ||
    !/^[0-9a-f]{64}$/.test(secret)) throw Error('请核对原校园云部署配置')
fs.mkdirSync(dest,{recursive:true})
const file = path.join(dest,'deployment.json')
if (!fs.existsSync(file)) {
  fs.writeFileSync(file,JSON.stringify({appid,env,secret,trigger:'qcr'+crypto.randomBytes(16).toString('hex')}),{flag:'wx',mode:0o600})
}
const cfg=JSON.parse(fs.readFileSync(file,'utf8'))
if(cfg.appid!==appid || cfg.env!==env || cfg.secret!==secret || !/^qcr[a-f0-9]{32}$/.test(cfg.trigger))throw Error('旧版提醒配置不匹配')
for (const f of ['index.js','adapter.js','queue.js','templates.js','config.json']) fs.copyFileSync(path.join(src,f),path.join(dest,f))
for (const f of ['service.js','package.json','package-lock.json']) fs.copyFileSync(path.join(root,'cloudfunctions/qichangCampus',f),path.join(dest,f))
fs.copyFileSync(path.join(root,'miniprogram/core/campus-calendar.js'),path.join(dest,'campus-calendar.js'))
const config=JSON.parse(fs.readFileSync(path.join(src,'config.json'),'utf8'))
config.triggers=[{name:cfg.trigger,type:'timer',config:'0 * * * * * *'}]
fs.writeFileSync(path.join(dest,'config.json'), JSON.stringify(config,null,2))
console.log('Staged qichangReminder. Existing campus credentials retained and excluded from export.')
