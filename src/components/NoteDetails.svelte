<script>
    import { getContext, onMount, onDestroy } from 'svelte';
    import { CONTEXT } from '../views/context.js';
    import { QUADRANTS } from '../core/todo.js';
    import { parseMemoMarkdown } from '../core/data.js';
    import { hideCollectionTag } from '../core/render.js';
    import Button from './Button.svelte';
    import Icon from './Icon.svelte';
    import Remarks from './Remarks.svelte';
    const { options, shared } = getContext(CONTEXT),
        { todos, t } = options;
    let {
        memo,
        initialQuadrant = 3,
        onchange = () => {},
        ontaskchange = () => {},
        onsettings = () => {},
        onadded = () => {},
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
        loaded = $state(false),
        remarks = $state();
    let active = true;
    onDestroy(() => {
        active = false;
    });
    function apply(row) {
        task = row;
        quadrant = row?.quadrant >= 0 ? row.quadrant : initialQuadrant;
        due = row?.due || '';
        done = row?.done || false;
    }
    async function load() {
        error = '';
        try {
            apply((await todos.list()).find(x => x.noteId === memo.id) || null);
            loaded = true;
        } catch {
            error = t('noteDetailsFailed');
        }
    }
    onMount(load);
    async function add() {
        if (busy) return;
        busy = true;
        error = '';
        try {
            await todos.save(memo.id, { quadrant, due, done: false });
            await ontaskchange();
            if (!active) return;
            apply((await todos.list()).find(x => x.noteId === memo.id) || null);
            // 备注失败时任务已加入，面板保留并显示备注错误与草稿。
            if ((await remarks?.add()) !== false && active) onadded(quadrant);
        } catch {
            error = t('noteDetailsFailed');
        } finally {
            busy = false;
        }
    }
    // 已有任务改完立即保存；失败时恢复为保存前的值。
    async function update(patch) {
        if (!task || busy) return;
        const previous = { quadrant, due, done };
        ({ quadrant = quadrant, due = due, done = done } = patch);
        busy = true;
        error = '';
        try {
            await todos.patch(task.id, patch);
            await ontaskchange();
        } catch {
            if (active) ({ quadrant, due, done } = previous);
            error = t('noteDetailsFailed');
        } finally {
            busy = false;
        }
    }
    async function remove() {
        if (busy) return;
        busy = true;
        error = '';
        try {
            await todos.remove(task.id);
            await ontaskchange();
            if (active) onremoved();
        } catch {
            error = t('noteDetailsFailed');
        } finally {
            busy = false;
        }
    }
    const choose = patch => (task ? update(patch) : ({ quadrant = quadrant, due = due } = patch));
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
    <div class="qm-task-head" data-state={done ? 'done' : 'open'}>
        {#if task}<label class="qm-task-check"
                ><input
                    type="checkbox"
                    checked={done}
                    disabled={busy}
                    aria-label={t('todoDone')}
                    onchange={event => {
                        event.currentTarget.checked = done;
                        update({ done: !done });
                    }}
                /></label
            >{/if}
        <div class="qm-body qm-detail-preview">{@html preview}</div>
    </div>
    {#if error}<p role="alert">{error}</p>
        {#if !loaded}<Button label={t('retry')} onclick={load} />{/if}{/if}
    <fieldset aria-label={t('todo')} disabled={!loaded}>
        {#if !loaded && !error}<p role="status">{t('loading')}</p>{/if}
        {#if !shared.settings.notebook}<Button label={t('chooseNotebook')} onclick={onsettings} />{/if}
        <div class="qm-task-field" role="group" aria-label={t('todoQuadrant')}>
            <span>{t('todoQuadrant')}</span>
            <div class="qm-date-shortcuts qm-quadrant-options">
                {#each QUADRANTS as name, i}<Button
                        label={name}
                        data-quadrant={i}
                        aria-pressed={quadrant === i}
                        disabled={busy}
                        onclick={() => choose({ quadrant: i })}><Icon name="flag" /><span>{name}</span></Button
                    >{/each}
            </div>
        </div>
        <div class="qm-task-field" role="group" aria-label={t('todoDue')}>
            <span>{t('todoDue')}</span>
            <div class="qm-date-shortcuts">
                {#each shortcuts as [key, value]}<Button
                        label={t(key)}
                        aria-pressed={due === value}
                        disabled={busy}
                        onclick={() => choose({ due: value })}
                    />{/each}<label class="qm-date-custom" data-state={custom ? 'selected' : 'idle'}
                    ><span>{custom ? dateLabel(due) : t('todoPickDate')}</span><input
                        type="date"
                        aria-label={custom ? t('todoDue') + ' ' + dateLabel(due) : t('todoPickDate')}
                        value={due}
                        disabled={busy}
                        onclick={openPicker}
                        onchange={event => choose({ due: event.currentTarget.value })}
                    /></label
                ><Button
                    label={t('todoNoDate')}
                    aria-pressed={!due}
                    disabled={busy}
                    onclick={() => choose({ due: '' })}
                />
            </div>
        </div>
    </fieldset>
    {#if loaded}<Remarks bind:this={remarks} memoId={memo.id} {onchange} submitButton={!!task} />{/if}
    {#if !task}<Button
            class="qm-primary"
            disabled={!loaded || busy || !shared.settings.notebook}
            label={t(busy ? 'saving' : 'todoAdd')}
            onclick={add}
        />{:else}<Button
            class="qm-danger qm-task-remove"
            label={t('todoRemove')}
            disabled={busy}
            onclick={remove}
        />{/if}
</div>
