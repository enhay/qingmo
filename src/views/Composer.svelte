<script>
    import { getContext, onMount, tick } from 'svelte';
    import { CONTEXT, safeURL } from './context.js';
    import { parseMemoMarkdown, DraftStore, COLLECT_TAG } from '../core/data.js';
    import { historyPlainText } from '../core/history.js';
    import { startRecording, transcribeAudio, audioErrorCode } from '../core/transcription.js';
    import RichEditor from '../editor/RichEditor.svelte';
    import { spectrum } from '../spectrum.js';
    import Button from '../components/Button.svelte';
    import AudioPlayer from '../components/AudioPlayer.svelte';
    const { options, shared } = getContext(CONTEXT),
        { repository, t, renderMarkdown, renderBlockDOM, openBlock, beforeCompose } = options;
    let { layout, stats, initialMemo = null, onclose, onopen, onnotify, onsaved, onsettings } = $props();
    let sheet,
        file,
        editor,
        element,
        candidates,
        images = $state([]),
        busy = $state(false),
        uploading = $state(false),
        draftId = $state('new'),
        editingMemo = null,
        stale = true,
        opened = false,
        dead = false;
    let hasContent = $state(false),
        active = $state({}),
        tagOptions = $state([]),
        candidate = $state(-1),
        candidateLeft = $state(8),
        candidateTop = $state(8),
        candidateHeight = $state(0),
        candidateAbove = $state(false),
        tagName = '',
        dismissedTag = null,
        timer;
    let references = $state([]),
        referenceIndex = $state(-1),
        referenceTimer,
        referenceRequest = 0,
        dismissedReference = null;
    let storage;
    try {
        storage = options.container.ownerDocument.defaultView.localStorage;
    } catch {
        storage = null;
    }
    const drafts = new DraftStore(storage),
        doc = options.container.ownerDocument,
        win = doc.defaultView;
    let micMeter = $state.raw(null),
        recordCanvas = $state(),
        recordCaret;
    $effect(() => {
        const node = recordCanvas,
            meter = micMeter;
        if (node && meter) return spectrum(node, () => meter, 20).dispose;
    });
    const formatId = $props.id();
    let formatOpen = $state(false),
        formatControl = $state(),
        formatPanel = $state(),
        formatCaret;
    async function toggleFormat(event) {
        formatOpen = !formatOpen;
        if (!formatOpen) {
            editor.restoreCaret(formatCaret);
            return;
        }
        formatCaret = editor.captureCaret();
        await tick();
        if (event.detail === 0) formatPanel.querySelector('button')?.focus();
    }
    function applyFormat(key) {
        editor.restoreCaret(formatCaret);
        editor.command(key);
        formatCaret = editor.captureCaret();
    }
    function formatKeys(event) {
        if (!formatOpen || !sheet?.contains(event.target)) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            formatOpen = false;
            editor.restoreCaret(formatCaret);
            return;
        }
        if (
            formatPanel?.contains(event.target) &&
            ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)
        ) {
            event.preventDefault();
            const buttons = [...formatPanel.querySelectorAll('button')],
                index = buttons.indexOf(doc.activeElement),
                step = ['ArrowUp', 'ArrowDown'].includes(event.key) && !inline ? 3 : 1;
            buttons[
                event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? buttons.length - 1
                      : (index + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? -step : step) + buttons.length) %
                        buttons.length
            ]?.focus();
        }
    }
    function dismissFormat(event) {
        if (formatOpen && !formatControl?.contains(event.target)) formatOpen = false;
    }
    let pendingUpload = $state(null),
        recordStarting = $state(false);
    let recording = $state(false),
        seconds = $state(0),
        audioRows = $state([]),
        transcribing = $state({}),
        audioErrors = $state({}),
        recorder,
        recordSerial = 0;
    const requests = new Map();
    let inline = $derived(layout === 'desktop');
    export function flushDraft() {
        clearTimeout(timer);
        if (editor && (inline ? !stale : opened) && !busy) {
            try {
                if (!drafts.save(draftId, { text: editor.value(), images: images.slice() }))
                    onnotify('draftUnavailable');
                else shared.setDraft(draftId, Boolean(editor.value().trim() || images.length));
            } catch {
                onnotify('draftUnavailable');
            }
        }
    }
    function syncContent() {
        hasContent = !editor.isEmpty();
    }
    function syncAudio() {
        audioRows = editor?.audioSegments() || [];
    }
    function stopRequests() {
        cancelRecording();
        for (const [key, controller] of requests) {
            controller.abort();
            shared.setTranscription?.(draftId + ':' + key, null);
        }
        requests.clear();
        transcribing = {};
    }
    function queueDraft() {
        syncAudio();
        clearTimeout(timer);
        timer = setTimeout(flushDraft, 300);
    }
    export function place(target) {
        if (!sheet || !target) return;
        const focused = sheet.contains(doc.activeElement);
        flushDraft();
        target.append(sheet);
        if (inline && !busy && !uploading) loadDraft(editingMemo);
        else stale = true;
        if (focused) {
            if (inline) element.focus();
            else compose(editingMemo);
        }
        resizeInput();
    }
    export function resizeInput() {
        if (!element) return;
        const min = inline ? 48 : 116,
            max = inline ? 360 : Math.max(116, (win.visualViewport?.height || win.innerHeight) - 200);
        element.style.height = 'auto';
        element.style.height = Math.max(min, Math.min(element.scrollHeight, max)) + 'px';
    }
    function editorHTML(memo, attachments) {
        const template = doc.createElement('template');
        template.innerHTML = renderBlockDOM(memo.dom);
        for (const path of attachments.slice().reverse()) {
            const imgs = [...template.content.querySelectorAll('img')].filter(
                img => (img.getAttribute('src') || '').replace(/^\//, '') === path
            );
            const img = imgs.pop();
            if (img) {
                const parent = img.parentElement;
                img.remove();
                if (parent && !parent.textContent.trim() && !parent.querySelector('img')) parent.remove();
            }
        }
        return template.innerHTML;
    }
    export function loadDraft(memo) {
        if (!editor) return;
        formatOpen = false;
        stopRequests();
        editingMemo = memo || null;
        draftId = memo?.id || 'new';
        let saved;
        try {
            saved = drafts.load(draftId);
        } catch {
            onnotify('draftUnavailable');
        }
        shared.setDraft(draftId, Boolean(saved && (saved.text.trim() || saved.images.length)));
        const original = memo ? parseMemoMarkdown(memo.markdown) : { text: '', images: [] };
        editor.load(
            saved?.text ?? original.text,
            saved ? undefined : memo && renderBlockDOM ? editorHTML(memo, original.images) : undefined,
            { copyToBody: !(saved?.images || original.images || []).length }
        );
        syncContent();
        images = (saved?.images || original.images || []).filter(p => safeURL(p, true));
        stale = false;
        tagOptions = [];
        syncAudio();
        tick().then(resizeInput);
    }
    export async function compose(memo, { focus = true } = {}) {
        if (!editor) {
            await tick();
            if (!editor) return;
        }
        if (pendingUpload) {
            onnotify('audioUploadFailed');
            return;
        }
        if (busy || uploading || (beforeCompose && !beforeCompose())) return;
        if (memo && shared.transcription?.[memo.id]) {
            onnotify('transcribing');
            return;
        }
        if (memo && !editor.canEdit(parseMemoMarkdown(memo.markdown).text, memo.dom)) {
            onnotify('nativeEditRequired');
            openBlock(memo.id);
            return;
        }
        flushDraft();
        loadDraft(memo);
        opened = true;
        onopen();
        await tick();
        resizeInput();
        if (focus) element.focus({ preventScroll: true });
        if (!memo && !shared.settings.notebook) {
            closeCompose();
            onsettings(true);
        }
    }
    export function closeCompose() {
        formatOpen = false;
        if (pendingUpload) {
            onnotify('audioUploadFailed');
            return;
        }
        if (busy || uploading) return;
        stopRequests();
        if (initialMemo) {
            flushDraft();
            onclose();
            return;
        }
        if (inline) {
            if (draftId !== 'new') compose();
            else element?.blur();
            return;
        }
        flushDraft();
        opened = false;
        onclose();
    }
    export function releaseComposer() {
        if (busy || uploading || recording || pendingUpload) return false;
        stopRequests();
        if (inline) {
            flushDraft();
            stale = true;
        } else if (opened) closeCompose();
        return true;
    }
    export function isEditing() {
        return draftId !== 'new';
    }
    export async function reference(memo) {
        flushDraft();
        const saved = drafts.load('new');
        if (
            saved &&
            (saved.text?.trim() || saved.images?.length) &&
            (!(await options.confirmAction('replaceDraftReference', 'continueReference')) || dead)
        )
            return;
        await compose();
        if (draftId !== 'new' || (!inline && !opened)) return;
        editor.load('');
        images = [];
        editor.insertReference(memo.id, parseMemoMarkdown(memo.markdown).text.slice(0, 60));
        syncContent();
        syncAudio();
        flushDraft();
    }
    export async function beginRecording() {
        if (recording || recordStarting || busy || uploading || pendingUpload) return;
        if (inline) {
            if (beforeCompose && !beforeCompose()) return;
            if (stale) loadDraft(editingMemo);
        }
        if (!inline && !opened) await compose(undefined, { focus: false });
        if (!inline && !opened) return;
        if (editor.audioSegments().length) return;
        const token = ++recordSerial;
        recordStarting = true;
        seconds = 0;
        micMeter = null;
        formatOpen = false;
        if (!inline) element?.blur();
        try {
            const next = await startRecording({
                onMeter: meter => {
                    if (token === recordSerial) micMeter = meter;
                },
                onTick: elapsed => {
                    if (token === recordSerial) seconds = Math.floor(elapsed);
                },
                onLimit: () => {
                    if (token === recordSerial) {
                        onnotify('recordingLimit');
                        finishRecording();
                    }
                }
            });
            if (dead || token !== recordSerial) {
                next.cancel();
                return;
            }
            recorder = next;
            seconds = 0;
            recording = true;
        } catch (e) {
            if (token === recordSerial) onnotify('audioError_' + audioErrorCode(e));
        } finally {
            if (token === recordSerial) {
                recordStarting = false;
            }
        }
    }
    function cancelRecording() {
        recordSerial++;
        recorder?.cancel();
        recorder = null;
        recording = false;
        recordStarting = false;
    }
    async function uploadRecording(blob) {
        const token = recordSerial;
        uploading = true;
        try {
            const extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
            const paths = await repository.upload([
                new File([blob], 'qingmo-' + Date.now() + '.' + extension, { type: blob.type })
            ]);
            if (dead || token !== recordSerial) return;
            pendingUpload = null;
            const currentCaret = editor.captureCaret();
            editor.restoreCaret(recordCaret);
            const segment = editor.insertAudio(paths[0], { pending: true });
            if (currentCaret) editor.restoreCaret(currentCaret);
            syncAudio();
            syncContent();
            flushDraft();
            if (segment && shared.settings.tencentSecretId && shared.settings.tencentSecretKey)
                transcribe(segment, blob);
        } catch {
            if (!dead && token === recordSerial) {
                pendingUpload = blob;
                onnotify('audioUploadFailed');
            }
        } finally {
            if (!dead) uploading = false;
        }
    }
    async function finishRecording() {
        const current = recorder,
            token = recordSerial;
        if (!current) return;
        recorder = null;
        uploading = true;
        recording = false;
        recordCaret = editor.captureCaret();
        try {
            const blob = await current.stop();
            if (blob && !dead && token === recordSerial) await uploadRecording(blob);
        } catch (e) {
            if (!dead && token === recordSerial) onnotify('audioError_' + audioErrorCode(e));
        } finally {
            if (!dead && token === recordSerial) uploading = false;
        }
    }
    async function transcribe(segment, blob) {
        if (requests.has(segment.key)) return;
        const controller = new AbortController(),
            id = draftId;
        requests.set(segment.key, controller);
        shared.setTranscription?.(draftId + ':' + segment.key, { draftId, path: segment.path, phase: 'transcribing' });
        transcribing = { ...transcribing, [segment.key]: true };
        audioErrors = { ...audioErrors, [segment.key]: '' };
        try {
            if (!blob) {
                const response = await win.fetch(safeURL(segment.path, true), { signal: controller.signal });
                if (!response.ok) throw new Error('audio fetch');
                blob = await response.blob();
            }
            const text = await transcribeAudio(blob, {
                secretId: shared.settings.tencentSecretId,
                secretKey: shared.settings.tencentSecretKey,
                request: options.request,
                signal: controller.signal
            });
            if (!dead && !controller.signal.aborted && id === draftId) {
                editor.applyTranscription(segment.key, text, { copyToBody: !images.length });
                syncContent();
                syncAudio();
                flushDraft();
            }
        } catch (e) {
            if (!dead && !controller.signal.aborted)
                audioErrors = { ...audioErrors, [segment.key]: 'audioError_' + audioErrorCode(e) };
        } finally {
            if (requests.get(segment.key) === controller) {
                requests.delete(segment.key);
                shared.setTranscription?.(id + ':' + segment.key, null);
                transcribing = { ...transcribing, [segment.key]: false };
            }
        }
    }
    export function canEdit(markdown, dom) {
        return editor?.canEdit(markdown, dom) || false;
    }
    export function hasDraft(id) {
        flushDraft();
        const saved = drafts.load(id);
        return saved && (saved.text?.trim() || saved.images?.length) ? saved : null;
    }
    export function removeDraft(id) {
        drafts.remove(id);
        shared.setDraft(id, false);
    }
    export async function reloadMemo(id) {
        if (draftId === id) loadDraft(await repository.get(id));
    }
    export function draftHasNativeTag(text, type = 's') {
        return repository.hasCollectionTag(text, type);
    }
    async function submit() {
        if (busy || uploading || recording || pendingUpload || (!hasContent && !images.length)) return;
        if (draftId === 'new' && !shared.settings.notebook) {
            onsettings(true);
            return;
        }
        if (
            editingMemo &&
            editingMemo.tags.includes(COLLECT_TAG) &&
            !draftHasNativeTag(editor.value(), editingMemo.type) &&
            (!(await options.confirmAction('editRemovesTagConfirm', 'saveEdit')) || dead)
        )
            return;
        const created = draftId === 'new';
        const hasPending = audioRows.some(x => x.pending);
        flushDraft();
        stopRequests();
        formatOpen = false;
        busy = true;
        let savedId;
        try {
            savedId = await repository.save(
                { id: draftId === 'new' ? undefined : draftId, text: editor.value(), images: images.slice() },
                shared.settings
            );
        } catch (error) {
            if (dead) return;
            busy = false;
            onnotify(
                error.code === 'HISTORY_SNAPSHOT_FAILED'
                    ? 'historySnapshotFailed'
                    : error.code === 'MEMO_STRUCTURED_EDIT'
                      ? 'structuredEditFailed'
                      : 'saveFailed'
            );
            element.focus();
            return;
        }
        if (dead) return;
        try {
            drafts.remove(draftId);
            shared.setDraft(draftId, false);
        } catch {
            onnotify('draftUnavailable');
        }
        if (initialMemo) {
            stale = true;
            await onsaved(savedId, hasPending, created);
            return;
        }
        busy = false;
        editor.load('');
        hasContent = false;
        images = [];
        draftId = 'new';
        editingMemo = null;
        tagOptions = [];
        if (!inline) {
            opened = false;
            onclose();
        }
        syncAudio();
        resizeInput();
        if (inline) element.focus();
        await onsaved(savedId, hasPending, created);
    }
    async function upload(e) {
        const files = [...e.currentTarget.files];
        e.currentTarget.value = '';
        await uploadFiles(files);
    }
    async function uploadFiles(input) {
        if (busy || uploading) return;
        const files = input.filter(file => file.type.startsWith('image/'));
        if (files.length !== input.length) onnotify('imagesOnly');
        if (!files.length) return;
        uploading = true;
        onnotify('uploading');
        try {
            const paths = await repository.upload(files);
            if (!dead) {
                images.push(...paths);
                onnotify('uploaded');
            }
        } catch (error) {
            if (!dead) {
                images.push(...(error.paths || []));
                onnotify('uploadFailed');
            }
        } finally {
            if (!dead) {
                uploading = false;
                images = images.filter(p => safeURL(p, true));
                flushDraft();
            }
        }
    }
    async function tagCandidates() {
        clearTimeout(referenceTimer);
        const request = ++referenceRequest;
        const ref = editor.token('@');
        if (ref && !editor.composing) {
            tagOptions = [];
            if (dismissedReference === ref.name) return;
            dismissedReference = null;
            references = [];
            referenceIndex = -1;
            referenceTimer = setTimeout(async () => {
                try {
                    const items = await repository.referenceCandidates(ref.name, draftId === 'new' ? '' : draftId);
                    if (dead || request !== referenceRequest || editor.token('@')?.name !== ref.name) return;
                    references = items;
                    await positionCandidates(ref);
                } catch {
                    if (!dead && request === referenceRequest) onnotify('referenceSearchFailed');
                }
            }, 180);
            return;
        }
        references = [];
        dismissedReference = null;
        editor.highlightToken();
        const token = editor.token();
        if (!token) {
            tagOptions = [];
            tagName = '';
            candidate = -1;
            dismissedTag = null;
            return;
        }
        if (token.name !== tagName) {
            candidate = -1;
            dismissedTag = null;
        }
        tagName = token.name;
        if (dismissedTag === tagName) return;
        tagOptions = (stats.tags || [])
            .filter(x => x.name.toLocaleLowerCase().includes(token.name.toLocaleLowerCase()))
            .sort((a, b) => String(b.lastUsed).localeCompare(String(a.lastUsed)))
            .slice(0, 6);
        if (token.name && !(stats.tags || []).some(x => x.name.toLocaleLowerCase() === token.name.toLocaleLowerCase()))
            tagOptions.push({ name: token.name, create: true });
        await positionCandidates(token);
    }
    async function positionCandidates(token) {
        await tick();
        if (!candidates || (!tagOptions.length && !references.length)) return;
        const caret = token.range.getBoundingClientRect(),
            box = sheet.getBoundingClientRect();
        candidateLeft = Math.max(8, Math.min(caret.left - box.left, box.width - candidates.offsetWidth - 8));
        const bounds = inline
            ? (sheet.closest('.qm-stream, .qm-review, .qm-main') || sheet).getBoundingClientRect()
            : box;
        const below = Math.max(0, bounds.bottom - caret.bottom - 8),
            above = Math.max(0, caret.top - bounds.top - 8);
        candidateAbove = below < candidates.scrollHeight && above > below;
        candidateHeight = candidateAbove ? above : below;
        candidateTop = (candidateAbove ? caret.top - 4 : caret.bottom + 4) - box.top + sheet.scrollTop;
    }
    $effect(() => {
        const index = references.length ? referenceIndex : candidate;
        if (index >= 0 && (references.length || tagOptions.length)) {
            tick().then(() => {
                const option = candidates?.children[index];
                if (!option) return;
                const top = option.offsetTop,
                    bottom = top + option.offsetHeight;
                if (top < candidates.scrollTop) candidates.scrollTop = top;
                else if (bottom > candidates.scrollTop + candidates.clientHeight)
                    candidates.scrollTop = bottom - candidates.clientHeight;
            });
        }
    });
    function complete(name) {
        editor.completeTag(name);
        candidate = -1;
        dismissedTag = null;
        tagOptions = [];
    }
    function keydown(e) {
        if (e.isComposing || editor.composing || e.keyCode === 229) return;
        const format =
            (e.ctrlKey || e.metaKey) &&
            !e.altKey &&
            { b: !e.shiftKey && 'bold', u: !e.shiftKey && 'underline', h: e.shiftKey && 'highlight' }[
                e.key.toLowerCase()
            ];
        if (format) {
            e.preventDefault();
            e.stopPropagation();
            editor.command(format);
            return;
        }
        if (editor.token('@')) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                dismissedReference = editor.token('@').name;
                references = [];
                ++referenceRequest;
                return;
            }
            if (references.length && ['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) {
                e.preventDefault();
                e.stopPropagation();
                if (e.key === 'Enter') completeReference(references[Math.max(0, referenceIndex)]);
                else
                    referenceIndex =
                        (referenceIndex + (e.key === 'ArrowDown' ? 1 : -1) + references.length) % references.length;
                return;
            }
        }
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            submit();
            return;
        }
        const token = editor.token();
        if (!token) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            dismissedTag = token.name;
            tagOptions = [];
            return;
        }
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && tagOptions.length) {
            e.preventDefault();
            candidate =
                candidate < 0
                    ? e.key === 'ArrowDown'
                        ? 0
                        : tagOptions.length - 1
                    : (candidate + (e.key === 'ArrowDown' ? 1 : -1) + tagOptions.length) % tagOptions.length;
            return;
        }
        if (e.key === 'Enter' && token.name) {
            e.preventDefault();
            e.stopPropagation();
            complete(
                candidate >= 0
                    ? tagOptions[candidate].name
                    : (stats.tags || []).find(x => x.name.toLocaleLowerCase() === token.name.toLocaleLowerCase())
                          ?.name || token.name
            );
        }
    }
    function completeReference(item) {
        editor.completeReference(item.id, item.label);
        references = [];
        ++referenceRequest;
    }
    function ready(api, node) {
        editor = api;
        element = node;
        if (inline) loadDraft(initialMemo);
        if (initialMemo) tick().then(() => element.focus({ preventScroll: true }));
    }
    export function focus() {
        element?.focus({ preventScroll: true });
    }
    function selection(api) {
        if (formatOpen) formatCaret = api.captureCaret();
        active = Object.fromEntries(
            ['bold', 'underline', 'highlight', 'unordered', 'ordered', 'quote'].map(key => [key, api.active(key)])
        );
    }
    onMount(() => {
        if (storage)
            for (let i = 0; i < storage.length; i++) {
                const key = storage.key(i);
                if (key?.startsWith('qingmo:draft:')) {
                    const id = key.slice('qingmo:draft:'.length),
                        saved = drafts.load(id);
                    shared.setDraft(id, Boolean(saved && (saved.text.trim() || saved.images.length)));
                }
            }
        doc.addEventListener('pointerdown', dismissFormat, true);
        doc.addEventListener('keydown', formatKeys, true);
        const visibility = () => {
            if (doc.hidden) flushDraft();
        };
        doc.addEventListener('visibilitychange', visibility);
        win.addEventListener('pagehide', flushDraft);
        return () => {
            flushDraft();
            stopRequests();
            dead = true;
            clearTimeout(timer);
            clearTimeout(referenceTimer);
            ++referenceRequest;
            doc.removeEventListener('pointerdown', dismissFormat, true);
            doc.removeEventListener('keydown', formatKeys, true);
            doc.removeEventListener('visibilitychange', visibility);
            win.removeEventListener('pagehide', flushDraft);
        };
    });
</script>

<section
    bind:this={sheet}
    class="qm-sheet"
    class:qm-record-active={recording || recordStarting}
    oncontextmenu={event => {
        if (recording || recordStarting) event.preventDefault();
    }}
    role={inline ? 'region' : 'dialog'}
    aria-modal={inline ? undefined : true}
    aria-label={t(draftId === 'new' ? 'compose' : 'edit')}
>
    <Button label={t('closeInput')} class="qm-handle" onclick={closeCompose}><span></span></Button>
    <RichEditor
        {renderMarkdown}
        label={t(draftId === 'new' ? 'compose' : 'edit')}
        placeholder={t('inputPlaceholder')}
        disabled={busy || recording || recordStarting}
        onready={ready}
        onfiles={uploadFiles}
        onchange={() => {
            syncContent();
            queueDraft();
            resizeInput();
            tagCandidates();
        }}
        onselection={selection}
        onkeydown={keydown}
        onkeyup={e => {
            if (!e.isComposing && !editor.composing && !['Enter', 'Escape', 'ArrowDown', 'ArrowUp'].includes(e.key))
                tagCandidates();
        }}
        onfocus={() => {
            if (inline && stale && !busy && !uploading && (!beforeCompose || beforeCompose())) loadDraft(editingMemo);
        }}
    />
    {#if pendingUpload}<div class="qm-upload-error" role="alert">
            {t('audioUploadFailed')}<Button
                class="qm-secondary"
                label={t('retryUpload')}
                disabled={uploading}
                onclick={() => uploadRecording(pendingUpload)}
            /><Button class="qm-secondary" label={t('discardRecording')} onclick={() => (pendingUpload = null)} />
        </div>{/if}
    <div class="qm-audio-drafts">
        {#each audioRows as segment (segment.key)}<div class="qm-audio-draft">
                <AudioPlayer
                    path={segment.path}
                    audioService={options.audioService}
                    transcript={segment.transcript}
                    {t}
                    pending={segment.pending && !transcribing[segment.key]}
                    transcriptionConfigured={!!(shared.settings.tencentSecretId && shared.settings.tencentSecretKey)}
                    transcriptionError={audioErrors[segment.key] ? t(audioErrors[segment.key]) : ''}
                    onretry={async notifyCost => {
                        if (await shared.acknowledgeTranscriptionRetry()) notifyCost();
                        await transcribe(segment);
                    }}
                    onsettings={() => onsettings()}
                />
                {#if transcribing[segment.key]}<span role="status">{t('transcribing')}</span>{/if}<Button
                    label={t('removeAudio')}
                    icon="close"
                    disabled={busy}
                    onclick={() => {
                        requests.get(segment.key)?.abort();
                        requests.delete(segment.key);
                        shared.setTranscription?.(draftId + ':' + segment.key, null);
                        editor.removeAudio(segment.key);
                        syncContent();
                        syncAudio();
                        queueDraft();
                    }}
                />
            </div>{/each}
    </div>
    <div class="qm-previews">
        {#each images as path, i}<div class="qm-preview">
                <img src={safeURL(path, true)} alt={t('attachedImage')} /><Button
                    label={t('removeImage')}
                    icon="close"
                    disabled={busy || uploading}
                    onclick={() => {
                        images.splice(i, 1);
                        queueDraft();
                    }}
                />
            </div>{/each}
    </div>
    <div
        bind:this={candidates}
        class="qm-candidates"
        hidden={!references.length && !tagOptions.length}
        role="listbox"
        aria-label={t(references.length ? 'referenceCandidates' : 'tags')}
        style:left={candidateLeft + 'px'}
        style:top={candidateTop + 'px'}
        style:--qm-candidate-space={candidateHeight + 'px'}
        style:transform={candidateAbove ? 'translateY(-100%)' : undefined}
    >
        {#each references as item, i}<button
                type="button"
                class="qm-reference-option"
                class:qm-reference-separator={i > 0 && references[i - 1].local && !item.local}
                role="option"
                aria-selected={referenceIndex === i}
                onmousedown={e => e.preventDefault()}
                onclick={() => completeReference(item)}
                >{#if item.local}<small>{item.created?.slice(0, 8)}</small><span
                        >{item.dom ? historyPlainText(item.dom, doc) : item.label}</span
                    >{:else}<span>{item.label}</span><small>{item.path}</small>{/if}</button
            >{/each}
        {#each tagOptions as tag, i}<button
                type="button"
                class="qm-tag-option"
                role="option"
                aria-selected={candidate === i}
                onmousedown={e => e.preventDefault()}
                onclick={() => complete(tag.name)}
                >#{tag.name}{#if tag.create}<small class="qm-tag-create">{t('createTag')}</small>{/if}</button
            >{/each}
    </div>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="qm-tools"
        onmousedown={e => {
            if (e.target.closest('button')) e.preventDefault();
        }}
    >
        {#if recording || recordStarting}<div
                class="qm-recording"
                role="status"
                aria-label={t(recordStarting ? 'startingRecording' : 'recordingTime', { seconds })}
                data-state={recordStarting ? 'starting' : seconds >= 50 ? 'ending' : 'recording'}
            >
                <div class="qm-record-heading">
                    <span>{t(recordStarting ? 'startingRecording' : 'recordingLabel')}</span>
                    <canvas bind:this={recordCanvas} aria-hidden="true"></canvas>
                    <span class="qm-record-time"
                        >{String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(
                            2,
                            '0'
                        )}</span
                    >
                </div>
                <div class="qm-record-footer">
                    <small> / 01:00</small>
                    <div class="qm-record-actions">
                        <Button label={t('cancelRecording')} icon="close" onclick={cancelRecording} />
                        <Button
                            label={t('finishRecording')}
                            icon="stop"
                            class="qm-send"
                            disabled={recordStarting}
                            onclick={finishRecording}
                        />
                    </div>
                </div>
            </div>{:else}
            <Button
                label={t('tag')}
                icon="hash"
                disabled={busy || uploading}
                onclick={() => editor.insert('#')}
            /><Button label={t('addImage')} icon="image" disabled={busy || uploading} onclick={() => file.click()} /><i
                class="qm-divider"
            ></i>
            {#if !inline}{#each [['bold', 'bold'], ['unordered', 'list']] as [key, icon]}<Button
                        class="qm-mobile-quick"
                        label={t(key)}
                        {icon}
                        disabled={busy || uploading}
                        aria-pressed={!!active[key]}
                        onclick={() => editor.command(key)}
                    />{/each}<i class="qm-divider qm-mobile-quick"></i>{/if}
            <div bind:this={formatControl} class="qm-format-control">
                <Button
                    label={t(inline ? 'formatMore' : 'moreActions')}
                    icon={inline ? undefined : 'more'}
                    class="qm-format-toggle"
                    aria-expanded={formatOpen}
                    aria-controls={formatId}
                    disabled={busy || uploading}
                    onclick={toggleFormat}
                    >{#if inline}<span aria-hidden="true">Aa</span>{/if}</Button
                >
                {#if formatOpen}<div
                        bind:this={formatPanel}
                        id={formatId}
                        class="qm-format-popover"
                        role="toolbar"
                        aria-label={t(inline ? 'formatMore' : 'moreActions')}
                    >
                        {#each inline ? ['bold', 'underline', 'highlight'] : ['bold', 'underline', 'highlight', 'unordered', 'ordered', 'quote'] as key}<Button
                                class={!inline && ['bold', 'unordered'].includes(key) ? 'qm-overflow-quick' : ''}
                                label={t(key)}
                                icon={key === 'unordered' ? 'list' : key}
                                aria-pressed={!!active[key]}
                                onclick={() => applyFormat(key)}
                            />{/each}
                    </div>{/if}
            </div>
            {#if inline}{#each [['unordered', 'list'], ['ordered', 'ordered'], ['quote', 'quote']] as [key, icon]}<Button
                        label={t(key)}
                        {icon}
                        disabled={busy || uploading}
                        aria-pressed={!!active[key]}
                        onclick={() => editor.command(key)}
                    />{/each}{/if}
            <Button
                label={t('recordAudio')}
                hidden={audioRows.length > 0 || !!pendingUpload}
                icon="mic"
                class="qm-record-button"
                disabled={busy || uploading || recordStarting}
                onclick={beginRecording}
            /><Button
                label={t('cancel')}
                class="qm-cancel-edit"
                hidden={!(inline && draftId !== 'new')}
                disabled={busy || uploading}
                onclick={closeCompose}
            /><Button
                label={t(draftId === 'new' ? 'send' : 'saveEdit')}
                icon={draftId === 'new' ? 'send' : 'check'}
                class="qm-send"
                aria-busy={busy}
                disabled={busy || uploading || recording || pendingUpload || (!hasContent && !images.length)}
                onclick={submit}
            />{/if}
    </div>
    <input
        bind:this={file}
        type="file"
        accept="image/*"
        multiple
        hidden
        disabled={busy || uploading}
        onchange={upload}
    />
</section>

<style>
    .qm-upload-error {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        color: var(--qm-danger);
    }
    .qm-reference-option {
        display: flex;
        flex-direction: column;
        width: 100%;
        padding: 8px 12px;
        text-align: left;
        border: 0;
        background: var(--qm-surface);
        color: var(--qm-text);
    }
    .qm-reference-separator {
        border-top: 1px solid var(--qm-border);
    }
    .qm-reference-option[aria-selected='true'] {
        background: var(--qm-fill);
    }
    .qm-reference-option span {
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        font-size: 14px;
    }
    .qm-reference-option small {
        color: var(--qm-text-secondary);
        font-size: 12px;
    }

    .qm-format-control {
        position: relative;
        flex-shrink: 0;
    }
    .qm-format-control :global(.qm-format-toggle) {
        font-size: 20px;
        letter-spacing: -1px;
        border-radius: 8px;
    }
    .qm-format-control :global(.qm-format-toggle[aria-expanded='true']) {
        background: var(--qm-fill);
        color: var(--qm-text);
    }
    .qm-format-popover {
        position: absolute;
        bottom: calc(100% + 8px);
        left: 0;
        z-index: 5;
        display: flex;
        padding: 6px;
        gap: 2px;
        border: 1px solid var(--qm-border-strong);
        border-radius: 12px;
        background: var(--qm-surface);
        box-shadow: 0 4px 16px var(--qm-glass-shadow);
    }
    :global(.qm-root[data-layout='mobile']) .qm-format-popover {
        display: grid;
        grid-template-columns: repeat(3, 44px);
        left: auto;
        right: 0;
    }
    .qm-format-popover :global(button) {
        border-radius: 8px;
    }
    .qm-audio-draft {
        display: flex;
        align-items: flex-start;
        flex-wrap: wrap;
        gap: 6px;
        margin: 6px 0;
    }
    .qm-audio-draft :global(.qm-audio-block) {
        flex: 1;
        min-width: 100px;
        margin: 0;
    }
    :global(.qm-root[data-layout='desktop']) .qm-audio-draft :global(.qm-audio-block) {
        max-width: 320px;
    }
    .qm-audio-draft span {
        font-size: 12px;
        color: var(--qm-text-secondary);
    }
    .qm-recording,
    .qm-record-heading,
    .qm-record-footer,
    .qm-record-actions {
        display: flex;
        align-items: center;
        gap: 8px;
    }
    .qm-recording,
    .qm-record-heading {
        flex: 1;
        min-width: 0;
    }
    .qm-record-heading canvas {
        width: 0;
        flex: 1;
        height: 28px;
        color: var(--qm-brand-bright);
    }
    .qm-record-time {
        font-variant-numeric: tabular-nums;
    }
    .qm-recording[data-state='ending'] .qm-record-time {
        color: var(--qm-danger);
    }
    .qm-record-footer small {
        white-space: nowrap;
        color: var(--qm-text-secondary);
    }
    .qm-record-active,
    .qm-record-active :global(*) {
        -webkit-touch-callout: none;
        user-select: none;
    }
    :global(.qm-root[data-layout='mobile']) .qm-record-active > :global(:not(.qm-tools)) {
        display: none;
    }
    :global(.qm-root[data-layout='mobile']) .qm-record-active {
        height: auto;
        min-height: 0;
        padding: 8px 12px;
    }
    :global(.qm-root[data-layout='mobile']) .qm-record-active .qm-tools {
        height: auto;
        margin: 0;
    }
    :global(.qm-root[data-layout='mobile']) .qm-recording {
        display: grid;
        gap: 0;
    }
    :global(.qm-root[data-layout='mobile']) .qm-record-heading {
        min-height: 32px;
    }
    :global(.qm-root[data-layout='mobile']) .qm-record-footer {
        justify-content: space-between;
    }
    :global(.qm-root[data-layout='mobile']) :global(.qm-overflow-quick) {
        display: none;
    }
    @container (max-width:340px) {
        :global(.qm-root[data-layout='mobile']) .qm-format-popover {
            left: 0;
            right: auto;
        }
        :global(.qm-root[data-layout='mobile']) :global(.qm-mobile-quick) {
            display: none;
        }
        :global(.qm-root[data-layout='mobile']) :global(.qm-overflow-quick) {
            display: inline-flex;
        }
    }
</style>
