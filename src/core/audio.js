export function createAudioService(win) {
    let current,
        queue = Promise.resolve(),
        disposed = false,
        controller;
    const waveforms = new Map();
    return {
        activate(audio, reset) {
            if (current?.audio !== audio) current?.reset();
            current = { audio, reset };
        },
        isActive: audio => current?.audio === audio,
        release(audio) {
            if (current?.audio === audio) {
                current.reset();
                current = null;
            }
        },
        waveform(path) {
            if (waveforms.has(path)) return waveforms.get(path);
            const result = queue.then(async () => {
                if (disposed || !win.OfflineAudioContext) throw new Error('AUDIO_DECODE_UNAVAILABLE');
                controller = new AbortController();
                const response = await win.fetch(path, { signal: controller.signal });
                if (!response.ok) throw new Error('AUDIO_FETCH_FAILED');
                const buffer = await new win.OfflineAudioContext(1, 1, 44100).decodeAudioData(
                    await response.arrayBuffer()
                );
                const peaks = Array(48).fill(0);
                for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
                    const samples = buffer.getChannelData(channel);
                    for (let i = 0; i < peaks.length; i++)
                        for (
                            let j = Math.floor((i * buffer.length) / peaks.length);
                            j < Math.floor(((i + 1) * buffer.length) / peaks.length);
                            j++
                        )
                            peaks[i] = Math.max(peaks[i], Math.abs(samples[j]));
                }
                const maximum = Math.max(...peaks);
                return { peaks: peaks.map(value => (maximum ? value / maximum : 0)), duration: buffer.duration };
            });
            queue = result.catch(() => {});
            waveforms.set(path, result);
            result.catch(() => waveforms.delete(path));
            return result;
        },
        dispose() {
            disposed = true;
            controller?.abort();
            current?.reset();
            current = null;
            waveforms.clear();
        }
    };
}
