import { spawnSync } from 'node:child_process';
export function speakToWave(text: string, dest: string, name?: string, locale?: string) {
  if (process.platform === 'darwin') {
    const voices:Record<string,string> = {en:'Samantha','zh-CN':'Tingting',ja:'Kyoko',de:'Anna'};
    const voice = name || voices[locale || ''] || (/[\u3400-\u9fff]/.test(text) ? 'Tingting' : 'Samantha');
    return spawnSync(
      '/usr/bin/say',
      ['-v', voice, '-r', '225', '--file-format=WAVE', '--data-format=LEI16@48000', '-o', dest, '-f', '-'],
      { input: text, timeout: 25000 },
    );
  }
  if (process.platform !== 'win32')
    throw Error('Local speech is unavailable. Omit --voice or use a local --audio-file.');
  // All user data travels on stdin, never in executable code or command arguments.
  const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Speech',
    '$item = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())) | ConvertFrom-Json',
    '$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    'try { if ($item.name) { $voice.SelectVoice($item.name) }',
    'elseif ($item.locale) { $v = $voice.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like $item.locale } | Select-Object -First 1; if (!$v) {throw "Missing voice for requested language"}; $voice.SelectVoice($v.VoiceInfo.Name) }',
    '$fmt = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)',
    '$voice.SetOutputToWaveFile($item.dest,$fmt)',
    '$voice.Speak([string]$item.text) } finally { $voice.Dispose() }',
  ].join('\n');
  return spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    {
      input: Buffer.from(JSON.stringify({ text, dest, name, locale:locale==='zh-CN'?locale:locale && locale+'-*' })).toString('base64'),
      windowsHide: true,
      timeout: 25000,
    },
  );
}
export function pcmData(bytes: Buffer) {
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE')
    throw Error('Expected WAV input');
  let fmt = false;
  for (let i = 12; i + 8 <= bytes.length;) {
    const tag = bytes.toString('ascii', i, i + 4),
      size = bytes.readUInt32LE(i + 4),
      offset = i + 8;
    if (offset + size > bytes.length) break;
    if (tag === 'fmt ' && size >= 16)
      fmt =
        bytes.readUInt16LE(offset) === 1 &&
        bytes.readUInt16LE(offset + 2) === 1 &&
        bytes.readUInt32LE(offset + 4) === 48000 &&
        bytes.readUInt16LE(offset + 14) === 16;
    if (tag === 'data' && fmt && size > 0 && size % 2 === 0) return bytes.subarray(offset, offset + size);
    i = offset + size + (size % 2);
  }
  throw Error('Expected 48 kHz, mono, 16-bit PCM WAV');
}
