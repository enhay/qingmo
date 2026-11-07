<script>
    import { getContext, onMount, onDestroy, untrack } from 'svelte';
    import { CONTEXT } from '../views/context.js';
    import Button from './Button.svelte';
    const { options, shared } = getContext(CONTEXT),
        { repository, t, openBlock } = options;
    let { memoId, onchange = () => options.onNotesChanged?.() } = $props();
    let remarks = $state([]),
        busy = $state(false),
        error = $state(''),
        loaded = $state(false);
    let request = 0,
        draftTimer;
    const draftKey = untrack(() => 'qingmo:remark:' + memoId);
    let text = $derived(shared.getRemarkDraft(memoId) || '');
    let storage;
    onMount(() => {
        try {
            storage = options.container.ownerDocument.defaultView.localStorage;
            if (shared.getRemarkDraft(memoId) === undefined)
                shared.setRemarkDraft(memoId, storage.getItem(draftKey) || '');
        } catch {
            error = t('remarkDraftUnavailable');
        }
    });
    function persistDraft() {
        const value = shared.getRemarkDraft(memoId) || '';
        if (!storage) {
            if (value) error = t('remarkDraftUnavailable');
            return;
        }
        try {
            if (value) storage.setItem(draftKey, value);
            else storage.removeItem(draftKey);
        } catch {
            error = t('remarkDraftUnavailable');
        }
    }
    function draftInput(event) {
        clearTimeout(draftTimer);
        shared.setRemarkDraft(memoId, event.currentTarget.value);
        draftTimer = setTimeout(persistDraft, 300);
    }
    onDestroy(() => {
        clearTimeout(draftTimer);
        persistDraft();
    });
    async function load() {
        const version = ++request;
        try {
            const result = await repository.remarks(memoId);
            if (version === request) {
                remarks = result;
                loaded = true;
                error = '';
            }
        } catch {
            if (version === request) error = t('remarkReadFailed');
        }
    }
    $effect(() => {
        shared.notesRevision;
        memoId;
        load();
    });
    async function add() {
        if (busy || !text.trim()) return;
        const submittedText = text;
        busy = true;
        clearTimeout(draftTimer);
        error = '';
        try {
            await repository.addRemark(memoId, submittedText);
            if (shared.getRemarkDraft(memoId) === submittedText) shared.setRemarkDraft(memoId, '');
            persistDraft();
            await load();
            await onchange();
        } catch {
            persistDraft();
            error = t('remarkSaveFailed');
        } finally {
            busy = false;
        }
    }
</script>

<section class="qm-remarks-section" data-state={loaded ? 'ready' : 'loading'} aria-label={t('remarks')}>
    {#if error}<p role="alert">{error}</p>
        <Button label={t('retry')} onclick={load} />{/if}
    <div class="qm-remarks">
        {#each remarks as remark (remark.id)}<div class="qm-remark">
                {@html options.renderBlockDOM
                    ? options.renderBlockDOM(remark.dom)
                    : options.renderMarkdown(remark.markdown)}<Button
                    label={t('nativeEdit')}
                    icon="edit"
                    onclick={() => openBlock(remark.id)}
                />
            </div>{/each}
    </div>
    <label
        >{t('addRemark')}<textarea oninput={draftInput} value={text} disabled={busy || !loaded} rows="3"
        ></textarea></label
    >
    <Button label={t('addRemark')} disabled={busy || !loaded || !text.trim()} onclick={add} />
</section>
