import assert from 'node:assert/strict';
import test from 'node:test';
import { mixBytes } from '../packages/cli/src/audio.ts';
import { selectDelivery } from '../packages/cli/src/codec-policy.ts';
import type { Plan } from '../packages/cli/src/plan.ts';
import { assertDelivery } from '../packages/cli/src/render.ts';

const caps = { h264: true, hevc: true, av1: true, vp9: true, opus: true, aac: true };
const sound = { audio: true, logo: false };
const plan = { frames: Array(30), fps: 60, sounds: [{ kind: 'click', n: 1 }] } as Plan;
const wav = mixBytes(plan, { sfx: true });

test('validate what the final encoder selected, including software and WebM fallbacks', () => {
  for (const selected of [
    selectDelivery(sound, caps),
    selectDelivery({ ...sound, hardware: 'off' }, { ...caps, aac: false }),
    selectDelivery(sound, { ...caps, h264: false, vp9: false }),
    selectDelivery({ ...sound, codec: 'av1', format: 'mp4' }, caps),
    selectDelivery({ ...sound, codec: 'h265' }, caps),
  ]) {
    const decoded = {
      format: selected.format,
      codec_name: selected.codec,
      audio: { codec: selected.audioCodec!, peak: 0.24 },
    };
    assertDelivery(selected, decoded, wav);
    const other = selected.format === 'webm' ? 'mp4' : 'webm';
    assert.throws(() => assertDelivery(selected, { ...decoded, format: other }, wav), /container/);
    assert.throws(() => assertDelivery(selected, { ...decoded, codec_name: null }, wav), /video codec/);
    const audio = { codec: selected.audioCodec === 'opus' ? 'aac' : 'opus', peak: 0.24 };
    assert.throws(() => assertDelivery(selected, { ...decoded, audio }, wav), /audio/);
    assert.throws(() => assertDelivery(selected, { ...decoded, audio: undefined }, wav), /audio/);
  }
});

test('distinguish no track, intentional mute and a lost non-silent mix', () => {
  const none = selectDelivery({ ...sound, audio: false }, caps);
  const expected = selectDelivery(sound, caps);
  const video = { format: 'mp4', codec_name: 'h264' };
  const silent = { ...video, audio: { codec: 'aac', peak: 0 } };
  assertDelivery(none, video);
  assert.throws(() => assertDelivery(none, silent), /audio/);
  assertDelivery(expected, silent, mixBytes(plan, { sfx: true, 'sfx-gain': 0 }));
  assert.throws(() => assertDelivery(expected, silent, wav), /decoded as silence/);
  for (const peak of [NaN, Infinity, -1])
    assert.throws(() => assertDelivery(expected, { ...video, audio: { codec: 'aac', peak } }, wav), /peak/);
});
