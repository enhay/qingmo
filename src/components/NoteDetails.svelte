<script>
    import { getContext, onMount, onDestroy } from 'svelte';
    import { CONTEXT } from '../views/context.js';
    import { QUADRANTS } from '../core/todo.js';
    import { parseMemoMarkdown } from '../core/data.js';
    import { hideCollectionTag } from '../core/render.js';
    import Button from './Button.svelte';
    const { options, shared } = getContext(CONTEXT),
        { todos, t } = options;
    let {
        memo,
        onchange = () => {},
        onsettings = () => {},
        onadded = () => {},
        onsaved = () => {},
        onremoved = () => {}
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
        quadrant = $state(3),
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
            quadrant = task?.quadrant >= 0 ? task.quadrant : 3;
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
    const shortcuts = [
        ['today', dateAfter(0)],
        ['tomorrow', dateAfter(1)],
        ['nextMonday', dateAfter((8 - new Date().getDay()) % 7 || 7)]
    ];
    const custom = $derived(!!due && !shortcuts.some(([, value]) => value === due));
    function dateLabel(value) {
        const [y, m, d] = value.split('-').map(Number);
        const day = '日一二三四五六'[new Date(y, m - 1, d).getDay()];
        return (y === new Date().getFullYear() ? '' : y + '年') + `${m}月${d}日 周${day}`;
    }
    function openPicker(event) {
        try {
            event.currentTarget.showPicker();
        } catch {
            // 不支持或未处于用户操作中时，交给系统默认的点按行为。
        }
    }
</script>

<div
    class="qm-note-details"
    aria-busy={busy || !loaded}
    data-state={busy ? 'saving' : error ? 'error' : loaded ? 'ready' : 'loading'}
>
    <div class="qm-body qm-detail-preview">{@html preview}</div>
    {#if error}<p role="alert">{error}</p>
        <Button label={t('retry')} onclick={load} />{/if}
    <fieldset aria-label={t('todo')} disabled={busy || !loaded}>
        {#if !loaded && !error}<p role="status">{t('loading')}</p>{/if}
        {#if !shared.settings.notebook}<Button label={t('chooseNotebook')} onclick={onsettings} />{/if}
        <label class="qm-task-field"
            ><span>{t('todoQuadrant')}</span><select bind:value={quadrant}
                >{#each QUADRANTS as name, i}<option value={i}>{name}</option>{/each}</select
            ></label
        >
        <div class="qm-task-field" role="group" aria-label={t('todoDue')}>
            <span>{t('todoDue')}</span>
            <div class="qm-date-shortcuts">
                {#each shortcuts as [key, value]}<Button
                        label={t(key)}
                        aria-pressed={due === value}
                        onclick={() => (due = value)}
                    />{/each}<label class="qm-date-custom" data-state={custom ? 'selected' : 'idle'}
                    ><span>{custom ? dateLabel(due) : t('todoPickDate')}</span><input
                        type="date"
                        aria-label={custom ? t('todoDue') + ' ' + dateLabel(due) : t('todoPickDate')}
                        bind:value={due}
                        onclick={openPicker}
                    /></label
                ><Button label={t('todoNoDate')} aria-pressed={!due} onclick={() => (due = '')} />
            </div>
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
</div>
