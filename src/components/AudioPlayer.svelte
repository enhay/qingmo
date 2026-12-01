<script>
    import Button from './Button.svelte';
    import Icon from './Icon.svelte';
    import { playbackMeter, spectrum } from '../spectrum.js';
    import { safeURL } from '../views/context.js';
    let {
        path,
        audioService,
        t,
        pending = false,
        transcript = '',
        transcriptionConfigured = true,
        onretry,
        onsettings,
        transcriptionError = ''
    } = $props();
    let hinted = $state(false),
        hint = $state('');
    let surface = $state();
    $effect(() => {
        const node = surface,
            media = audio;
        if (!node || !media) return;
        const meter = playbackMeter(media, () => view.wake());
        const view = spectrum(node, meter.read);
        media.addEventListener('playing', view.wake);
        return () => {
            media.removeEventListener('playing', view.wake);
            view.dispose();
            meter.dispose();
        };
    });
    let copyTimer;
    let player,
        visible = $state(false);
    $effect(() => {
        const url = safeURL(path, true);
        const node = player;
        if (!node || !audio || !audioService) return;
        let active = true,
            requested = false;
        visible = false;
        decodedDuration = null;
        nativeDuration = null;
        elapsed = 0;
        hinted = false;
        hint = '';
        expanded = false;
        copied = false;
        error = '';
        async function loadWaveform() {
            if (requested || !url) return;
            requested = true;
            try {
                const result = await audioService.waveform(url);
                if (active) {
                    decodedDuration = result.duration;
                }
            } catch {
                /* Native playback remains available when Web Audio cannot decode the recording. */
            }
        }
        const media = audio;
        function metadata() {
            if (Number.isFinite(media.duration) && media.duration > 0) nativeDuration = media.duration;
            else loadWaveform();
        }
        media.addEventListener('loadedmetadata', metadata);
        const observer = new node.ownerDocument.defaultView.IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                visible = true;
                observer.disconnect();
                metadata();
            }
        });
        observer.observe(node);
        return () => {
            active = false;
            clearTimeout(copyTimer);
            media.removeEventListener('loadedmetadata', metadata);
            observer?.disconnect();
            audioService.release(audio);
        };
    });
    function resetPlayback() {
        if (!audio) return;
        audio.pause();
        audio.currentTime = 0;
        elapsed = 0;
        playing = false;
    }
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
        } catch (e) {
            error = e.uiMessage || t('transcriptRetryFailed');
        } finally {
            retrying = false;
        }
    }
    async function copy() {
        try {
            await audio.ownerDocument.defaultView.navigator.clipboard.writeText(transcript);
            copied = true;
            clearTimeout(copyTimer);
            copyTimer = setTimeout(() => (copied = false), 2400);
            error = '';
        } catch {
            error = t('copyFailed');
        }
    }
    let audio = $state(),
        playing = $state(false),
        nativeDuration = $state(null),
        decodedDuration = $state(null),
        elapsed = $state(0),
        failed = $state(false);
    const duration = $derived(nativeDuration ?? decodedDuration);
    const progress = $derived(duration ? Math.max(0, Math.min(1, elapsed / duration)) : 0);
    const clock = seconds => t('audioSeconds', { seconds });
    const totalLabel = $derived(duration === null ? '—' : clock(Math.ceil(duration)));
    const positionLabel = $derived(progress === 1 ? totalLabel : clock(Math.floor(elapsed)));
    const timeLabel = $derived(
        playing && duration !== null ? clock(Math.max(0, Math.ceil(duration - elapsed))) : totalLabel
    );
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
                audioService.activate(audio, resetPlayback);
                await audio.play();
            } catch {
                if (audioService.isActive(audio)) failed = true;
            }
    }
</script>

<div class="qm-audio-block" data-expanded={expanded}>
    <div bind:this={player} class="qm-audio-player" data-state={failed ? 'error' : playing ? 'playing' : 'paused'}>
        <audio
            bind:this={audio}
            src={safeURL(path, true)}
            preload={visible ? 'metadata' : 'none'}
            ondurationchange={() =>
                (nativeDuration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null)}
            ontimeupdate={() => (elapsed = audio.currentTime)}
            onplay={() => {
                if (audio.paused) return;
                audioService.activate(audio, resetPlayback);
                playing = true;
            }}
            onpause={() => (playing = false)}
            onended={() => (playing = false)}
            onerror={() => (failed = true)}
        ></audio>
        <Button label={t(playing ? 'pauseAudio' : 'playAudio')} icon={playing ? 'pause' : 'play'} onclick={toggle} />
        <div class="qm-audio-waveform" data-progress={progress} style:--progress={`${progress * 100}%`}>
            <canvas bind:this={surface} aria-hidden="true"></canvas>
            <input
                class="qm-audio-progress"
                type="range"
                min="0"
                max={duration || 1}
                step="0.1"
                value={elapsed}
                disabled={!duration || failed}
                aria-label={t('audioProgress')}
                aria-valuetext={`${positionLabel} / ${totalLabel}`}
                oninput={seek}
            />
        </div>
        <span class="qm-audio-time">{timeLabel}</span>
        {#if transcript || pending}<Button
                class="qm-audio-expand"
                label={t(expanded ? 'collapseTranscript' : 'expandTranscript')}
                aria-expanded={expanded}
                onclick={expand}
                ><span>{t(transcript ? 'moreActions' : 'audioMore')}</span>{#if transcript}<span
                        class="qm-audio-chevron"
                        aria-hidden="true"><Icon name="chevron" /></span
                    >{/if}</Button
            >{/if}
        {#if failed}<span class="qm-audio-status" role="status">{t('audioPlaybackFailed')}</span>
        {/if}
    </div>
    {#if expanded && (transcript || pending)}<section
            class="qm-audio-transcript"
            data-phase={hint ? 'notice' : transcript ? 'ready' : 'empty'}
            aria-label={t('transcript')}
        >
            {#if transcriptionError}<p role="alert">{transcriptionError}</p>{/if}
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
                        label={t('transcriptOpenSettings')}
                        icon="settings"
                        onclick={() => onsettings()}><span>{t('transcriptOpenSettings')}</span></Button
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
</div>

<style>
    .qm-audio-player :global(.qm-audio-expand) {
        display: flex;
        align-items: center;
        gap: 4px;
        width: auto;
        min-width: 36px;
        box-sizing: border-box;
        padding: 0 6px;
        white-space: nowrap;
        color: var(--qm-text-secondary);
        font-size: 12px;
        line-height: 16px;
    }
    .qm-audio-chevron {
        display: inline-flex;
        transform: rotate(90deg);
    }
    .qm-audio-chevron :global(svg) {
        width: 16px;
        height: 16px;
    }
    :global(.qm-audio-expand[aria-expanded='true']) .qm-audio-chevron {
        transform: rotate(-90deg);
    }
    .qm-audio-transcript {
        padding: 0 12px 8px;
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
        margin-top: 0;
    }
    .qm-transcript-actions :global(.qm-transcript-action) {
        display: inline-flex;
        align-items: center;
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
        flex-shrink: 0;
    }
    .qm-audio-block {
        min-width: 0;
        margin: 6px 0;
        border-radius: 8px;
        background: color-mix(in srgb, var(--qm-surface) 50%, var(--qm-audio-bg));
    }
    .qm-audio-player {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
        min-height: 34px;
        padding: 0 8px;
        color: var(--qm-text-secondary);
        font-size: 12px;
        font-variant-numeric: tabular-nums;
    }
    .qm-audio-player :global(button:not(.qm-audio-expand)) {
        width: 44px;
    }
    .qm-audio-player :global(button) {
        position: relative;
        flex-shrink: 0;
        height: 34px;
        min-height: 34px;
    }
    .qm-audio-player :global(button)::before {
        content: '';
        position: absolute;
        inset: -5px 0;
    }
    .qm-audio-player audio {
        display: none;
    }
    .qm-audio-transcript [role='alert'],
    .qm-audio-status {
        color: var(--qm-danger);
    }
    .qm-audio-hint {
        color: var(--qm-text-secondary);
        font-size: 12px;
    }
    .qm-audio-waveform {
        position: relative;
        flex: 1;
        min-width: 24px;
        height: 28px;
        align-content: center;
    }
    .qm-audio-waveform canvas {
        display: block;
        visibility: hidden;
        width: 100%;
        height: 24px;
        color: var(--qm-brand-ink);
    }
    .qm-audio-waveform::before {
        content: '';
        position: absolute;
        inset-inline: 0;
        top: calc(50% - 1px);
        height: 2px;
        border-radius: 1px;
        background: linear-gradient(
            to right,
            var(--qm-brand-ink) var(--progress),
            var(--qm-border-strong) var(--progress)
        );
        pointer-events: none;
    }
    @media (prefers-reduced-motion: no-preference) {
        .qm-audio-player[data-state='playing'] canvas {
            visibility: visible;
        }
        .qm-audio-player[data-state='playing'] .qm-audio-waveform::before {
            visibility: hidden;
        }
    }
    .qm-audio-waveform:has(.qm-audio-progress:focus-visible) {
        outline: 2px solid var(--qm-link);
        outline-offset: 2px;
        border-radius: 4px;
    }
    .qm-audio-progress {
        position: absolute;
        top: 50%;
        left: 0;
        transform: translateY(-50%);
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
        gap: 6px;
        padding: 0 8px;
    }
    :global(.qm-root[data-layout='desktop']) .qm-audio-player :global(button svg) {
        width: 16px;
        height: 16px;
    }
</style>
