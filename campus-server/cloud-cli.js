'use strict'
// Optional development tool. Never selected by the direct server.
const fs=require('node:fs')
const {cliTransport,bin}=require('./cli-transport')
const config=require('../miniprogram/core/campus-config')
if(!fs.existsSync(bin))throw Error('缺少开发用 CLI，日常启动请用 npm run campus')
require('./cloud').start({invoke:cliTransport({config}),cli:true})
