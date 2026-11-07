<script>
    import { getContext, onMount } from 'svelte';
    import { CONTEXT } from '../views/context.js';
    import { QUADRANTS } from '../core/todo.js';
    import { parseMemoMarkdown } from '../core/data.js';
    import { hideCollectionTag } from '../core/render.js';
    import Button from './Button.svelte';
    import Remarks from './Remarks.svelte';
    const { options, shared } = getContext(CONTEXT),
        { todos, t } = options;
    let { memo, onchange = () => {}, onsettings = () => {}, onedit = () => options.openBlock(memo.id) } = $props();
    const preview = $derived.by(() => {
        const template = options.container.ownerDocument.createElement('template');
        template.innerHTML =
            memo.dom && options.renderBlockDOM
                ? options.renderBlockDOM(memo.dom)
                : options.renderMarkdown(parseMemoMarkdown(memo.markdown || '').text);
        hideCollectionTag(template.content, memo.tags || []);
        return template.innerHTML;
    });
    let task = $state(null),
        quadrant = $state(''),
        due = $state(''),
        done = $state(false),
        busy = $state(false),
        error = $state(''),
        loaded = $state(false);
    async function load() {
        try {
            task = (await todos.list()).find(x => x.noteId === memo.id) || null;
            quadrant = task?.quadrant >= 0 ? task.quadrant : '';
            due = task?.due || '';
            done = task?.done || false;
            loaded = true;
        } catch {
            error = t('noteDetailsFailed');
        }
    }
    onMount(load);
    async function run(action) {
        if (busy) return;
        busy = true;
        error = '';
        try {
            await action();
            await load();
            await onchange();
        } catch {
            error = t('noteDetailsFailed');
        } finally {
            busy = false;
        }
    }
    function quickDate(days) {
        const d = new Date();
        d.setDate(d.getDate() + days);
        due = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
</script>

<div class="qm-note-details" data-state={error ? 'error' : loaded ? 'ready' : 'loading'}>
    <div class="qm-body qm-detail-preview">{@html preview}</div>
    <div class="qm-note-actions">
        <Button
            label={t(memo.type === 'p' || memo.type === 's' ? 'edit' : 'nativeEdit')}
            icon="edit"
            onclick={onedit}
        />{#if memo.type === 'p' || memo.type === 's'}<Button
                label={t('openNative')}
                icon="exit"
                onclick={() => options.openBlock(memo.id)}
            />{/if}
    </div>
    {#if error}<p role="alert">{error}</p>
        <Button label={t('retry')} onclick={load} />{/if}
    <fieldset disabled={busy || !loaded}>
        <legend>{t('todo')}</legend>
        {#if !shared.settings.notebook}<Button label={t('chooseNotebook')} onclick={onsettings} />{/if}
        <label
            >{t('todoQuadrant')}<select bind:value={quadrant}
                ><option value="" disabled>{t('todoChooseQuadrant')}</option>{#each QUADRANTS as name, i}<option
                        value={i}>{name}</option
                    >{/each}</select
            ></label
        >
        <label>{t('todoDue')}<input type="date" bind:value={due} /></label>
        <div class="qm-date-shortcuts">
            <Button label={t('today')} onclick={() => quickDate(0)} /><Button
                label={t('tomorrow')}
                onclick={() => quickDate(1)}
            /><Button label={t('todoNoDate')} onclick={() => (due = '')} />
        </div>
        {#if task}<label class="qm-done-toggle"><input type="checkbox" bind:checked={done} />{t('todoDone')}</label
            >{/if}
        <Button
            class="qm-primary"
            disabled={!shared.settings.notebook || !Number.isInteger(quadrant)}
            label={t(task ? 'todoSave' : 'todoAdd')}
            onclick={() => run(() => todos.save(memo.id, { quadrant, due, done }))}
        />
        {#if task}<Button
                class="qm-danger"
                label={t('todoRemove')}
                onclick={() => run(() => todos.remove(task.id))}
            />{/if}
    </fieldset>
    <h3>{t('remarks')}</h3>
    <Remarks memoId={memo.id} {onchange} />
</div>
