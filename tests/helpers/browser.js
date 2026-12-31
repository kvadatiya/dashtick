// Shared browser-test helpers. No recorded audio is shipped with the repository.
const fs = require('fs');
const os = require('os');
const path = require('path');

fs.mkdirSync(path.join(__dirname, '..', 'redesign'), { recursive: true });

let audio;
function testAudio() {
  if (process.env.TEST_AUDIO) return path.resolve(process.env.TEST_AUDIO);
  if (audio) return audio;
  // Two seconds of a quiet 440 Hz tone: enough for mocked microphone tests.
  const rate = 16000, count = rate * 2;
  const b = Buffer.alloc(44 + count * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + count * 2, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i++) b.writeInt16LE(Math.round(2000 * Math.sin(2 * Math.PI * 440 * i / rate)), 44 + i * 2);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dashtick-audio-'));
  audio = path.join(dir, 'tone.wav');
  fs.writeFileSync(audio, b);
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  return audio;
}

module.exports = { testAudio };
