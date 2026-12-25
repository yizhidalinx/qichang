'use strict'
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
const root=path.resolve(__dirname,'..')
const dir=path.join(root,'cloudfunctions','qichangAI')
const target=path.join(root,'local','deploy','qichangAI')
const files=['index.js','service.js','copilot.js','deepseek.js','speech.js','package.json','package-lock.json','binding.json']
const appid=require('../project.config.json').appid
assert.ok(appid && appid===require('../cloudfunctions/qichangAI/binding.json').appid,'请核对 qichangAI 所绑定的小程序')
fs.mkdirSync(target,{recursive:true})
assert.ok(fs.readdirSync(target).every(f=>files.includes(f)), 'AI 暂存目录包含未知文件，已停止')
for(const f of files) {
  const data=fs.readFileSync(path.join(dir,f))
  assert.ok(!/\bsk-[\w-]{16,}/.test(data.toString()),'部署目录不接受明文密钥')
  fs.writeFileSync(path.join(target,f),data)
}
console.log('qichangAI ready: '+files.length+' files. Configure DEEPSEEK_API_KEY in cloud environment variables.')
