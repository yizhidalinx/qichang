'use strict'

// The mini program keeps its MP3 recorder and local playback. Transcode the
// confirmed clip only, in memory, without creating a Cloud Storage object.
function wav(pcm, rate) {
  if (![8000,16000,22050,24000,32000,44100,48000].includes(rate) ||
      !(pcm instanceof Float32Array) || pcm.length < rate * .35 || pcm.length > rate * 31) throw Error('audio')
  const bytes = pcm.length * 2
  const data = Buffer.alloc(44 + bytes)
  data.write('RIFF')
  data.writeUInt32LE(36 + bytes, 4)
  data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20)
  data.writeUInt16LE(1, 22)
  data.writeUInt32LE(rate, 24)
  data.writeUInt32LE(rate * 2, 28)
  data.writeUInt16LE(2, 32)
  data.writeUInt16LE(16, 34)
  data.write('data', 36)
  data.writeUInt32LE(bytes, 40)
  for (let i=0; i<pcm.length; i++) {
    if (!Number.isFinite(pcm[i])) throw Error('samples')
    data.writeInt16LE(Math.min(32767, Math.max(-32768, Math.round(32768 * pcm[i]))), 44 + i*2)
  }
  return data
}
async function decode(input) {
  if (!Buffer.isBuffer(input) || input.length > 300*1024 || input.length < 16 ||
    !(input.toString('hex',0,3)==='494433' || (input[0]===255 && (input[1]&0xe6)===0xe2))) throw Error('mp3')
  const {MPEGDecoder} = await import('mpg123-decoder')
  const decoder = new MPEGDecoder()
  await decoder.ready
  try {
    const {channelData,sampleRate,samplesDecoded,errors} = decoder.decode(input)
    if (errors.length || !samplesDecoded || channelData[0].length !== samplesDecoded) throw Error('decode')
    return wav(channelData[0],sampleRate)
  } finally { decoder.free() }
}
module.exports = {decode,wav}
