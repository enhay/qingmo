<script>
    import Button from './Button.svelte';
    import Icon from './Icon.svelte';
    import { safeURL } from '../views/context.js';
    let {
        path,
        t,
        pending = false,
        transcript = '',
        transcriptionConfigured = true,
        onretry,
        onsettings,
        transcriptionError = ''
    } = $props();
    let peaks = $state([]),
        hinted = $state(false),
        hint = $state('');
    $effect(() => {
        const url = safeURL(path, true);
        const controller = new AbortController();
        let active = true;
        peaks = [];
        decodedDuration = null;
        nativeDuration = null;
        elapsed = 0;
        hinted = false;
        hint = '';
        expanded = false;
        copied = false;
        error = '';
        const Context = window.OfflineAudioContext;
        if (url && Context)
            (async () => {
                try {
                    const response = await fetch(url, { signal: controller.signal });
                    if (!response.ok) return;
                    const buffer = await new Context(1, 1, 44100).decodeAudioData(await response.arrayBuffer());
                    const values = Array.from({ length: 48 }, (_, i) => {
                        let peak = 0;
                        const start = Math.floor((i * buffer.length) / 48),
                            end = Math.floor(((i + 1) * buffer.length) / 48);
                        for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
                            const samples = buffer.getChannelData(channel);
                            for (let j = start; j < end; j++) peak = Math.max(peak, Math.abs(samples[j]));
                        }
                        return peak;
                    });
                    const maximum = Math.max(...values);
                    if (active) {
                        peaks = values.map(value => (maximum ? value / maximum : 0));
                        decodedDuration =
                            Number.isFinite(buffer.duration) && buffer.duration > 0 ? buffer.duration : null;
                    }
                } catch {
                    // Some playable recording formats cannot be decoded by Web Audio.
                    // Playback remains available through the native audio element.
                }
            })();
        return () => {
            active = false;
            controller.abort();
        };
    });
    function expand() {
        expanded = !expanded;
        hint = '';
        if (expanded && pending && !hinted) {
            hinted = true;
            hint = t(transcriptionConfigured ? 'transcriptPendingHint' : 'transcriptSettingsHint');
        }
    }
    let expanded = $state(false),
        retrying = $state(false),
        copied = $state(false),
        error = $state('');
    async function retry() {
        if (retrying) return;
        error = '';
        hint = '';
        copied = false;
        retrying = true;
        try {
            await onretry(() => (hint = t('retryTranscriptionCost')));
        } catch {
            error = t('transcriptRetryFailed');
        } finally {
            retrying = false;
        }
    }
    async function copy() {
        try {
            await audio.ownerDocument.defaultView.navigator.clipboard.writeText(transcript);
            copied = true;
            error = '';
        } catch {
            error = t('copyFailed');
        }
    }
    let audio,
        playing = $state(false),
        nativeDuration = $state(null),
        decodedDuration = $state(null),
        elapsed = $state(0),
        failed = $state(false);
    const duration = $derived(nativeDuration ?? decodedDuration);
    const progress = $derived(duration ? Math.max(0, Math.min(1, elapsed / duration)) : 0);
    const clock = value => t('audioSeconds', { seconds: Math.ceil(value) });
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
            (nativeDuration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null)}
        ontimeupdate={() => (elapsed = audio.currentTime)}
        onplay={() => (playing = true)}
        onpause={() => (playing = false)}
        onended={() => (playing = false)}
        onerror={() => (failed = true)}
    ></audio>
    <Button label={t(playing ? 'pauseAudio' : 'playAudio')} icon={playing ? 'pause' : 'play'} onclick={toggle} />
    <div class="qm-audio-waveform" data-progress={progress}>
        <svg viewBox="0 0 192 28" preserveAspectRatio="none" aria-hidden="true">
            {#if peaks.length}{#each peaks as peak, index}<rect
                        x={index * 4}
                        y={14 - Math.max(2, peak * 24) / 2}
                        width="2"
                        height={Math.max(2, peak * 24)}
                        rx="1"
                        fill={duration && (index + 0.5) / peaks.length <= progress
                            ? 'var(--qm-brand-bright)'
                            : 'var(--qm-border-strong)'}
                    />{/each}
            {:else}<path d="M0 14H192" stroke="var(--qm-border-strong)" stroke-width="2" />{/if}
        </svg>
        <span class="qm-audio-cursor" style:left={`${progress * 100}%`} aria-hidden="true"></span>
        <input
            class="qm-audio-progress"
            type="range"
            min="0"
            max={duration || 1}
            step="0.1"
            value={elapsed}
            disabled={!duration || failed}
            aria-label={t('audioProgress')}
            aria-valuetext={`${clock(elapsed)} / ${duration === null ? '—' : clock(duration)}`}
            oninput={seek}
        />
    </div>
    <span class="qm-audio-time">{duration === null ? '—' : clock(playing || elapsed > 0 ? elapsed : duration)}</span>
    {#if transcript || pending}<Button
            class="qm-audio-expand"
            label={t(expanded ? 'collapseTranscript' : 'expandTranscript')}
            aria-expanded={expanded}
            onclick={expand}
            ><span>{t('audioMore')}</span><span class="qm-audio-chevron"><Icon name="chevron" /></span></Button
        >{/if}
    {#if failed}<span class="qm-audio-status" role="status">{t('audioPlaybackFailed')}</span>
    {/if}
</div>
{#if expanded && (transcript || pending)}<section
        class="qm-audio-transcript"
        data-phase={hint ? 'notice' : transcript ? 'ready' : 'empty'}
        aria-label={t('transcript')}
    >
        {#if transcriptionError}<p class="qm-audio-hint" role="status">{transcriptionError}</p>{/if}
        {#if hint}<p class="qm-audio-hint" role="status">{hint}</p>{/if}
        {#if transcript}<p>{transcript}</p>{/if}
        <div class="qm-transcript-actions">
            {#if onretry && transcriptionConfigured}<Button
                    class="qm-transcript-action"
                    label={t(retrying ? 'transcribing' : 'transcriptRetry')}
                    icon="refresh"
                    disabled={retrying}
                    onclick={retry}><span>{t(retrying ? 'transcribing' : 'transcriptRetry')}</span></Button
                >
            {:else if !transcriptionConfigured && onsettings}<Button
                    class="qm-transcript-action"
                    label={t('transcriptRetry')}
                    icon="refresh"
                    onclick={() => onsettings()}><span>{t('transcriptRetry')}</span></Button
                >{/if}
            {#if transcript}<Button
                    class="qm-transcript-action"
                    label={t(copied ? 'transcriptCopied' : 'transcriptCopy')}
                    icon={copied ? 'check' : 'copy'}
                    onclick={copy}><span>{t(copied ? 'transcriptCopied' : 'transcriptCopy')}</span></Button
                >{/if}
        </div>
        {#if error}<p role="alert">{error}</p>{/if}
    </section>{/if}

<style>
    .qm-audio-player :global(.qm-audio-expand) {
        display: flex;
        align-items: center;
        gap: 4px;
        width: 56px;
        min-width: 56px;
        box-sizing: border-box;
        padding: 0 6px;
        white-space: nowrap;
        color: var(--qm-text-secondary);
        font-size: 12px;
        line-height: 16px;
    }
    .qm-audio-chevron {
        display: flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 16px;
        width: 16px;
        height: 16px;
        transform: rotate(90deg);
    }
    .qm-audio-chevron :global(svg) {
        width: 16px;
        height: 16px;
    }
    :global(.qm-audio-expand[aria-expanded='true']) .qm-audio-chevron {
        transform: rotate(-90deg);
    }
    .qm-audio-time + :global(.qm-audio-expand) {
        margin-inline-start: 10px;
    }
    .qm-audio-transcript {
        padding: 8px 0;
        font-size: 14px;
        line-height: 24px;
    }
    .qm-audio-transcript p {
        margin: 0;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
    .qm-transcript-actions {
        display: flex;
        align-items: center;
        gap: 12px;
        margin-top: 4px;
    }
    .qm-transcript-actions :global(.qm-transcript-action) {
        display: inline-flex;
        gap: 4px;
        min-height: 44px;
        padding: 0;
        font-size: 12px;
        line-height: 16px;
        color: var(--qm-link);
    }
    .qm-transcript-actions :global(.qm-transcript-action svg) {
        width: 14px;
        height: 14px;
    }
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
    .qm-audio-hint {
        color: var(--qm-text-secondary);
        font-size: 12px;
    }
    .qm-audio-waveform {
        position: relative;
        flex: 1;
        min-width: 24px;
        height: 44px;
    }
    .qm-audio-waveform svg {
        position: absolute;
        inset: 8px 0;
        width: 100%;
        height: 28px;
        pointer-events: none;
    }
    .qm-audio-cursor {
        position: absolute;
        top: 6px;
        bottom: 6px;
        width: 2px;
        border-radius: 1px;
        background: var(--qm-text);
        transform: translateX(-50%);
        pointer-events: none;
    }
    .qm-audio-waveform:focus-within {
        outline: 2px solid var(--qm-brand-bright);
        outline-offset: 2px;
        border-radius: 4px;
    }
    .qm-audio-progress {
        position: absolute;
        inset: 0;
        opacity: 0;
        width: 100%;
        height: 44px;
        margin: 0;
        padding: 0;
        appearance: none;
        -webkit-appearance: none;
        background: transparent;
        cursor: pointer;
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
        width: 320px;
        max-width: 100%;
        flex: 0 1 320px;
        box-sizing: border-box;
        gap: 6px;
        padding: 2px 8px;
        margin: 6px 0;
        border: 1px solid var(--qm-border);
        border-radius: 16px;
    }
    :global(.qm-root[data-layout='desktop']) .qm-audio-player :global(button svg) {
        width: 16px;
        height: 16px;
    }
</style>
