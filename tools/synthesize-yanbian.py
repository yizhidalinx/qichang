"""Build Xiaoxiao WAV masters from public narration only. Called by build-yanbian-voice.ps1."""
from pathlib import Path
from hashlib import sha256
import asyncio
import json
import sys
import wave
import re

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / 'local/voice-build'
sys.path.insert(0, str(WORK / 'encoder'))
import edge_tts
import miniaudio

VOICE = 'zh-CN-XiaoxiaoNeural'
RATE = '-6%'


async def render(worker):
    rows = json.loads((WORK / 'scripts.json').read_text(encoding='utf-8'))
    for item in rows[worker::2]:
        name = item['id']
        if not re.fullmatch('[a-z][a-zA-Z0-9_-]*', name):
            raise ValueError('Invalid narration ID')
        # Only this station's spoken public guide text is sent for synthesis.
        text = item['spoken']
        digest = sha256((VOICE + '|' + RATE + '|' + text).encode('utf-8')).hexdigest()
        marker = WORK / (name + '.speech')
        wav = WORK / (name + '.wav')
        if ('--force' not in sys.argv and wav.is_file() and marker.is_file() and
                marker.read_text(encoding='utf-8') == digest):
            continue
        for attempt in range(3):
            try:
                audio = bytearray()
                async with asyncio.timeout(45):
                    async for chunk in edge_tts.Communicate(text, VOICE, rate=RATE).stream():
                        if chunk['type'] == 'audio':
                            audio.extend(chunk['data'])
                decoded = miniaudio.decode(bytes(audio), nchannels=1, sample_rate=24000)
                duration = len(decoded.samples) / 24000
                if duration < max(5, len(text) / 9) or duration > 65:
                    raise ValueError('Unexpected narration duration')
                break
            except Exception as exc:
                print(name, 'attempt', attempt + 1, type(exc).__name__, flush=True)
                if attempt == 2:
                    raise
                await asyncio.sleep(2 + 2 * attempt)
        temp = wav.with_suffix('.tmp')
        with wave.open(str(temp), 'wb') as out:
            out.setparams((1, 2, 24000, 0, 'NONE', 'not compressed'))
            out.writeframes(decoded.samples.tobytes())
        temp.replace(wav)
        marker.write_text(digest, encoding='utf-8')
        print(name, VOICE, round(duration, 2), 's', flush=True)
        await asyncio.sleep(.5)


async def main():
    await asyncio.gather(render(0), render(1))


if __name__ == '__main__':
    asyncio.run(main())
