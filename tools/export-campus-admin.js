'use strict'
// Export only the Node.js direct server and public web assets. Neither CLI nor secrets are copied.
const fs=require('node:fs')
const path=require('node:path')
const root=path.resolve(__dirname,'..')
const list=['campus-server/cloud.js','campus-server/cloud-proxy.js','miniprogram/core/campus-config.js',
  ...['app.js','app.css','index.html','mark.svg'].map(x=>'campus-server/public/'+x)]
function exportAdmin(dest){
  if(!dest)throw Error('请指定新的空目录')
  const out=path.resolve(dest)
  fs.mkdirSync(out,{recursive:false})
  for(const rel of list){
    const file=path.join(out,rel)
    fs.mkdirSync(path.dirname(file),{recursive:true})
    fs.copyFileSync(path.join(root,rel),file,fs.constants.COPYFILE_EXCL)
  }
  fs.mkdirSync(path.join(out,'local'))
  fs.writeFileSync(path.join(out,'local','放置客户端Key.txt'),[
    '将当前环境的 Publishable Key 作为一行纯文本存到同目录 cloud-public.key。',
    '也可用环境变量 QICHANG_PUBLISHABLE_KEY。请勿填写服务端密钥。',
    '启动需要 Node.js 22.13 或更新版本。无需安装腾讯云 CLI、微信开发者工具或 npm 依赖。',
    'Windows 双击上级目录的 start.cmd，按提示在浏览器打开 http://127.0.0.1:8791/ 。',
    '在齐场小程序进入校园生活，生成一次性配对码。如服务已启动，直接打开上述地址。',
    '该后台仅用于本机管理，保持窗口开启，结束时先退出网页账号，再关闭窗口。'
  ].join('\r\n'),'utf8')
  fs.writeFileSync(path.join(out,'.gitignore'),'local/*.key\n')
  fs.writeFileSync(path.join(out,'start.cmd'),[
    '@echo off','setlocal','cd /d "%~dp0"','where node.exe >nul 2>&1',
    'if errorlevel 1 (echo Install Node.js 22.13 or later first. & pause & exit /b 1)',
    'node campus-server/cloud.js --check','if errorlevel 1 (pause & exit /b 1)',
    'node campus-server/cloud.js','if errorlevel 1 (pause & exit /b 1)','endlocal',''
  ].join('\r\n'),'ascii')
  fs.writeFileSync(path.join(out,'package.json'),JSON.stringify({
    name:'qichang-campus-admin',version:require('../package.json').version,private:true,
    engines:{node:'>=22.13.0'},scripts:{start:'node campus-server/cloud.js',check:'node campus-server/cloud.js --check'}
  },null,2)+'\n')
  return out
}
if(require.main===module)console.log(exportAdmin(process.argv[2]))
module.exports={exportAdmin}
