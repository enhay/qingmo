<script>
    import Button from './Button.svelte';
    import { safeURL } from '../views/context.js';
    let { path, t, pending = false } = $props();
    let audio,
        playing = $state(false),
        duration = $state(null),
        elapsed = $state(0),
        failed = $state(false);
    const clock = value => `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
    function seek(event) {
        if (!audio || !duration) return;
        audio.currentTime = Math.max(0, Math.min(duration, Number(event.currentTarget.value)));
        elapsed = audio.currentTime;
    }
    async function toggle() {
        if (!audio) return;
        if (playing) audio.pause();
        else
            try {
                failed = false;
                await audio.play();
            } catch {
                failed = true;
            }
    }
</script>

<div class="qm-audio-player" data-state={failed ? 'error' : playing ? 'playing' : 'paused'}>
    <audio
        bind:this={audio}
        src={safeURL(path, true)}
        preload="metadata"
        ondurationchange={() =>
            (duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null)}
        ontimeupdate={() => (elapsed = audio.currentTime)}
        onplay={() => (playing = true)}
        onpause={() => (playing = false)}
        onended={() => (playing = false)}
        onerror={() => (failed = true)}
    ></audio>
    <Button label={t(playing ? 'pauseAudio' : 'playAudio')} icon={playing ? 'pause' : 'play'} onclick={toggle} />
    <input
        class="qm-audio-progress"
        type="range"
        min="0"
        max={duration || 1}
        step="0.1"
        value={elapsed}
        disabled={!duration || failed}
        aria-label={t('audioProgress')}
        aria-valuetext={`${clock(elapsed)} / ${duration === null ? '—:—' : clock(duration)}`}
        oninput={seek}
    />
    <span class="qm-audio-time">{duration === null ? '—:—' : clock(playing || elapsed > 0 ? elapsed : duration)}</span>
    {#if failed}<span class="qm-audio-status" role="status">{t('audioPlaybackFailed')}</span>
    {:else if pending}<span class="qm-audio-status">{t('pendingTranscription')}</span>{/if}
</div>

<style>
    .qm-audio-player {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
        min-height: 40px;
        border-radius: 8px;
        padding: 0 8px;
        background: var(--qm-audio-bg);
        color: var(--qm-text-secondary);
        margin: 6px 0;
        font-size: 12px;
        font-variant-numeric: tabular-nums;
    }
    .qm-audio-player audio {
        display: none;
    }
    .qm-audio-player :global(button) {
        flex-shrink: 0;
    }
    .qm-audio-progress {
        flex: 1;
        width: 0;
        min-width: 24px;
        height: 44px;
        margin: 0;
        padding: 0;
        appearance: none;
        -webkit-appearance: none;
        background: transparent;
        cursor: pointer;
    }
    .qm-audio-progress::-webkit-slider-runnable-track {
        height: 2px;
        border-radius: 1px;
        background: var(--qm-border-strong);
    }
    .qm-audio-progress::-webkit-slider-thumb {
        -webkit-appearance: none;
        width: 10px;
        height: 10px;
        margin-top: -4px;
        border-radius: 50%;
        background: var(--qm-brand-bright);
    }
    .qm-audio-progress::-moz-range-track {
        height: 2px;
        background: var(--qm-border-strong);
    }
    .qm-audio-progress::-moz-range-thumb {
        width: 10px;
        height: 10px;
        border: 0;
        border-radius: 50%;
        background: var(--qm-brand-bright);
    }
    .qm-audio-progress:disabled {
        cursor: default;
    }
    .qm-audio-progress:focus-visible {
        outline: 2px solid var(--qm-brand-bright);
        outline-offset: 2px;
    }
    .qm-audio-time {
        flex: 0 0 auto;
        min-width: 4ch;
        text-align: right;
    }
    .qm-audio-status {
        flex-basis: 100%;
        padding: 0 4px 8px;
        overflow-wrap: anywhere;
    }
    :global(.qm-root[data-layout='desktop']) .qm-audio-player {
        position: relative;
        isolation: isolate;
        background: transparent;
        gap: 6px;
        padding: 0 4px;
        margin: 4px 0;
    }
    :global(.qm-root[data-layout='desktop']) .qm-audio-player::before {
        content: '';
        position: absolute;
        inset: 6px 0;
        z-index: -1;
        border-radius: 6px;
        background: var(--qm-audio-bg);
        pointer-events: none;
    }
    :global(.qm-root[data-layout='desktop']) .qm-audio-player :global(button svg) {
        width: 16px;
        height: 16px;
    }
</style>
