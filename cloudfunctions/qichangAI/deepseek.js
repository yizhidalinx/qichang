'use strict'
const crypto = require('crypto')
const {decode} = require('./speech')

function settings(env, task) {
  const key = env.DEEPSEEK_API_KEY && env.DEEPSEEK_API_KEY.trim()
  if (!key || !/^[\x21-\x7e]{16,256}$/.test(key)) throw Error('config')
  return {
    deepseek:true, hostname:'api.deepseek.com', port:443, key,
    path:task==='voice'?'/v1/tools/asr':'/chat/completions',
    model:'deepseek-flash', json:true, tokenField:'max_tokens'
  }
}
function body(config, task, request) {
  const json = task !== 'image'
  const data = {
    model:config.model, stream:false, thinking:{type:'disabled'},
    max_tokens:({ask:1250,draft:1550,image:1150,plan:1200,inspect:3200})[task],
    messages:request.messages
  }
  if (json) data.response_format={type:'json_object'}
  return Buffer.from(JSON.stringify(data))
}
async function transcription(bytes) {
  const wav = await decode(bytes)
  const boundary = 'qichang-' + crypto.randomBytes(18).toString('hex')
  const preamble = '--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="voice.wav"\r\n'+
    'Content-Type: audio/wav\r\n\r\n'
  return {
    type:'multipart/form-data; boundary='+boundary,
    body:Buffer.concat([Buffer.from(preamble),wav,Buffer.from('\r\n--'+boundary+'--\r\n')])
  }
}
function problem(status) {
  const publicCode = ({401:'PROVIDER_AUTH',403:'PROVIDER_AUTH',402:'BALANCE',408:'TIMEOUT',429:'BUSY',504:'TIMEOUT'})[status] || 'UPSTREAM'
  return Object.assign(new Error('provider'), {publicCode})
}
module.exports = {settings, body, transcription, problem}
