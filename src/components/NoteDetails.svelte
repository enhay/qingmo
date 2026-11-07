<script>
    import { getContext, onMount, onDestroy } from 'svelte';
    import { CONTEXT } from '../views/context.js';
    import { QUADRANTS } from '../core/todo.js';
    import { parseMemoMarkdown } from '../core/data.js';
    import { hideCollectionTag } from '../core/render.js';
    import Button from './Button.svelte';
    import Remarks from './Remarks.svelte';
    const { options, shared } = getContext(CONTEXT),
        { todos, t } = options;
    let {
        memo,
        onchange = () => {},
        onsettings = () => {},
        onadded = () => {},
        onsaved = () => {},
        onremoved = () => {},
        onedit = () => options.openBlock(memo.id)
    } = $props();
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
    let active = true;
    onDestroy(() => {
        active = false;
    });
    async function load() {
        error = '';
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
    async function run(action, success) {
        if (busy) return;
        busy = true;
        error = '';
        try {
            await action();
            await onchange();
            if (active) success();
        } catch {
            error = t('noteDetailsFailed');
        } finally {
            busy = false;
        }
    }
    function dateAfter(days) {
        const d = new Date();
        d.setDate(d.getDate() + days);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
</script>

<div
    class="qm-note-details"
    aria-busy={busy || !loaded}
    data-state={busy ? 'saving' : error ? 'error' : loaded ? 'ready' : 'loading'}
>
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
        {#if !loaded && !error}<p role="status">{t('loading')}</p>{/if}
        {#if !shared.settings.notebook}<Button label={t('chooseNotebook')} onclick={onsettings} />{/if}
        <label class="qm-task-field"
            ><span>{t('todoQuadrant')}</span><select bind:value={quadrant}
                ><option value="" disabled>{t('todoChooseQuadrant')}</option>{#each QUADRANTS as name, i}<option
                        value={i}>{name}</option
                    >{/each}</select
            ></label
        >
        <label class="qm-task-field"><span>{t('todoDue')}</span><input type="date" bind:value={due} /></label>
        <div class="qm-date-shortcuts">
            <Button
                label={t('today')}
                aria-pressed={due === dateAfter(0)}
                onclick={() => (due = dateAfter(0))}
            /><Button
                label={t('tomorrow')}
                aria-pressed={due === dateAfter(1)}
                onclick={() => (due = dateAfter(1))}
            /><Button label={t('todoNoDate')} aria-pressed={!due} onclick={() => (due = '')} />
        </div>
        {#if task}<label class="qm-done-toggle"><input type="checkbox" bind:checked={done} />{t('todoDone')}</label
            >{/if}
        <Button
            class="qm-primary"
            disabled={!shared.settings.notebook || !Number.isInteger(quadrant)}
            label={t(busy ? 'saving' : task ? 'todoSave' : 'todoAdd')}
            onclick={() =>
                run(
                    () => todos.save(memo.id, { quadrant, due, done }),
                    () => (task ? onsaved() : onadded(quadrant))
                )}
        />
        {#if task}<Button
                class="qm-danger"
                label={t('todoRemove')}
                onclick={() => run(() => todos.remove(task.id), onremoved)}
            />{/if}
    </fieldset>
    <section class="qm-detail-remarks" aria-label={t('remarks')}>
        <h3>{t('remarks')}</h3>
        <Remarks memoId={memo.id} {onchange} />
    </section>
</div>
