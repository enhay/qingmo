<script>
    import { getContext, onMount, onDestroy, untrack } from 'svelte';
    import { CONTEXT } from '../views/context.js';
    import Button from './Button.svelte';
    const { options, shared } = getContext(CONTEXT),
        { repository, t, openBlock } = options;
    let { memoId, onchange = () => options.onNotesChanged?.(), submitButton = true } = $props();
    let remarks = $state([]),
        busy = $state(false),
        error = $state(''),
        saved = $state(false),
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
        saved = false;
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
    /** 提交当前输入；没有输入时视为成功，保存失败返回 false 并保留草稿。 */
    export async function add() {
        if (!text.trim()) return true;
        if (busy) return false;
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
            saved = true;
            return true;
        } catch {
            persistDraft();
            error = t('remarkSaveFailed');
            return false;
        } finally {
            busy = false;
        }
    }
    function content(remark) {
        const template = options.container.ownerDocument.createElement('template');
        template.innerHTML = remark.dom;
        const header = template.content.querySelector('[data-type="NodeParagraph"]');
        if (
            header?.textContent.trim().startsWith('备注 · ') &&
            header.querySelector(`[data-type~="block-ref"][data-id="${memoId}"]`)
        )
            header.remove();
        return options.renderBlockDOM(template.innerHTML);
    }
    function date(value) {
        const text = String(value || '');
        return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)} ${text.slice(8, 10)}:${text.slice(10, 12)}`;
    }
</script>

<section
    class="qm-remarks-section"
    data-state={busy ? 'saving' : error ? 'error' : loaded ? 'ready' : 'loading'}
    aria-label={t('remarks')}
>
    {#if error}<p role="alert">{error}</p>
        <Button label={t('retry')} onclick={load} />{/if}
    <div class="qm-remarks">
        {#each remarks as remark (remark.id)}<div class="qm-remark">
                <button
                    type="button"
                    class="qm-remark-date"
                    aria-label={t('nativeEdit')}
                    onclick={() => openBlock(remark.id)}><time>{date(remark.created)}</time></button
                >
                <div class="qm-remark-content">{@html content(remark)}</div>
            </div>{/each}
    </div>
    <textarea
        aria-label={t('addRemark')}
        placeholder={t('remarkPlaceholder')}
        oninput={draftInput}
        value={text}
        disabled={busy || !loaded}
        rows="2"></textarea>
    {#if submitButton}<div class="qm-remark-submit">
            <span role="status">{saved ? t('remarkAdded') : ''}</span>
            <Button
                class="qm-remark-save"
                label={t(busy ? 'saving' : 'addRemark')}
                disabled={busy || !loaded || !text.trim()}
                onclick={add}
            />
        </div>{/if}
</section>
