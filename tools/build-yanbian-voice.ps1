#requires -Version 7.2
<#
The scripts below run from the project root. Use 64-bit PowerShell 7 on Windows.
Node.js and Python 3.12 are needed. CheckOnly works offline. A rebuild sends only the public spoken script to the online speech service for Xiaoxiao.
One-time dependency setup (only for the machine building the voice package):
  python -m pip install --only-binary=:all: --target local/voice-build/encoder lameenc==1.8.1 miniaudio==1.61 cffi==1.17.1 pycparser==2.22 edge-tts==7.4.2
Build again after changing a narration. Only changed texts are synthesized unless ForceSpeech is set.
  pwsh -File tools/build-yanbian-voice.ps1
  pwsh -File tools/build-yanbian-voice.ps1 -CheckOnly
#>
[CmdletBinding()]
param(
    [string]$PythonExe = '',
    [ValidateRange(1,1800)][int]$MaxKiB = 1800,
    [switch]$CheckOnly,
    [switch]$ForceSpeech
)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$build = Join-Path $root 'local/voice-build'
$encoder = Join-Path $PSScriptRoot 'encode-yanbian-voice.py'
if (-not $PythonExe) {
    $PythonExe = 'python'
}
[IO.Directory]::CreateDirectory($build) | Out-Null
Push-Location -LiteralPath $root
try {
    # Read the exact captions shown by the app. No titles or explanations are appended.
    $nodeScript = @'
const fs = require('node:fs')
const extended = require('./miniprogram/travel/data/extra')
const rows = ['yanji','east','west','south'].flatMap(k => require('./miniprogram/travel/data/' + k))
const ids = new Set()
const scripts = rows.map(({ id, name, talk }) => {
  if (!/^[a-z][a-zA-Z0-9_-]{0,47}$/.test(id) || !name || !talk?.trim() || ids.has(id.toLowerCase()))
    throw Error('Invalid or duplicate narration id: ' + id)
  ids.add(id.toLowerCase())
  // Voice-only homophone for 参花街 (Shenhua Street). Keep the
  // caption, street name, place lookup and text checksum unchanged.
  const cleaned = talk.trim().replace(/[\r\n]+/g,'。').replace(/参花街/g,'申花街').replace(/吴大澂/g,'吴大成').replace(/参鸡汤/g,'申鸡汤')
  const spoken = /[。！？!?…]$/.test(cleaned) ? cleaned : cleaned + '。'
  return { id, name, talk, spoken, extended:extended.includes(id) }
})
if (!scripts.length) throw Error('No travel narrations found')
fs.writeFileSync('local/voice-build/scripts.json',JSON.stringify(scripts,null,2))
'@
    & node -e $nodeScript
    if ($LASTEXITCODE) { throw 'Could not read the travel dataset' }
    if (-not $CheckOnly) {
        $builder = Join-Path $PSScriptRoot 'synthesize-yanbian.py'
        $argsSpeech = @()
        if ($ForceSpeech) { $argsSpeech += '--force' }
        & $PythonExe $builder @argsSpeech
        if ($LASTEXITCODE) { throw 'Xiaoxiao synthesis failed' }
    }
    $options = @('--max-kib', $MaxKiB)
    if ($CheckOnly) { $options += '--check' }
    & $PythonExe $encoder @options
    if ($LASTEXITCODE) { throw 'Narration encoding or verification failed' }
} finally {
    Pop-Location
}
