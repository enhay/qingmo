import test from 'node:test';
import assert from 'node:assert/strict';
import { createAudioService } from '../src/core/audio.js';

test('切换播放组件会停止旧录音并归零，暂停后继续同一录音不归零', () => {
    const audio = createAudioService({});
    const first = { time: 12, playing: true },
        second = { time: 4, playing: true };
    audio.activate(first, () => {
        first.time = 0;
        first.playing = false;
    });
    audio.activate(first, () => {
        first.time = 0;
        first.playing = false;
    });
    assert.equal(first.time, 12);
    audio.activate(second, () => {
        second.time = 0;
        second.playing = false;
    });
    assert.deepEqual(first, { time: 0, playing: false });
    assert.equal(audio.isActive(second), true);
    audio.dispose();
    assert.deepEqual(second, { time: 0, playing: false });
});

test('列表和编辑器读取同一音频复用波形，不同音频按顺序解码', async () => {
    const fetched = [];
    let active = 0,
        maximum = 0;
    const service = createAudioService({
        fetch: async path => {
            fetched.push(path);
            return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) };
        },
        OfflineAudioContext: class {
            async decodeAudioData() {
                active++;
                maximum = Math.max(maximum, active);
                await Promise.resolve();
                active--;
                return {
                    duration: 2,
                    length: 96,
                    numberOfChannels: 1,
                    getChannelData: () => Float32Array.from({ length: 96 }, (_, i) => (i % 2 ? 0.5 : 0))
                };
            }
        }
    });
    const [first, same] = await Promise.all([
        service.waveform('/assets/one.wav'),
        service.waveform('/assets/one.wav'),
        service.waveform('/assets/two.wav')
    ]);
    assert.deepEqual(fetched, ['/assets/one.wav', '/assets/two.wav']);
    assert.equal(first, same);
    assert.equal(first.duration, 2);
    assert.equal(maximum, 1);
    service.dispose();
});
