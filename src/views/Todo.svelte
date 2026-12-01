<script>
    import { getContext, onMount } from 'svelte';
    import { CONTEXT } from './context.js';
    import { COLLECT_TAG } from '../core/data.js';
    import { hideCollectionTag } from '../core/render.js';
    import { QUADRANTS, dueState } from '../core/todo.js';
    import Button from '../components/Button.svelte';
    import Icon from '../components/Icon.svelte';
    import Dialog from '../components/Dialog.svelte';
    const { options, shared } = getContext(CONTEXT),
        { todos, repository, t, openBlock } = options;
    let { onback, ondetails, inert = false } = $props();
    function summary(markdown) {
        const template = options.container.ownerDocument.createElement('template');
        template.innerHTML = options.renderMarkdown(markdown || '');
        hideCollectionTag(template.content, [COLLECT_TAG]);
        for (const node of template.content.querySelectorAll('p,li,pre,blockquote')) node.append(' ');
        return (
            template.content.textContent
                .replace(/[\u200b\u2060]/g, '')
                .replace(/\s+/g, ' ')
                .trim() || t('untitledNote')
        );
    }
    let pane = $state(),
        moreButton = $state(),
        more = $state(false);
    let picking = $state(false),
        candidates = $state([]),
        pickLoading = $state(false),
        pickError = $state(''),
        pickQuery = $state(''),
        pickMore = $state(false),
        dragging = $state(null),
        dropTarget = $state(-1);
    async function pick(reset = true) {
        if (pickLoading) return;
        picking = true;
        pickLoading = true;
        pickError = '';
        try {
            const result = await repository.list({ keyword: pickQuery, offset: reset ? 0 : candidates.length });
            candidates = reset ? result.items : candidates.concat(result.items);
            pickMore = result.hasMore;
        } catch {
            pickError = t('noteDetailsFailed');
        } finally {
            pickLoading = false;
        }
    }
    async function move(index) {
        if (!dragging || dragging.quadrant === index || busy) return;
        dropTarget = -1;
        const row = dragging;
        dragging = null;
        busy = true;
        try {
            await todos.patch(row.id, { quadrant: index });
            await refresh();
        } catch {
            error = t('noteDetailsFailed');
        } finally {
            busy = false;
        }
    }
    let items = $state([]),
        selected = $state(-1),
        completed = $state(false),
        error = $state(''),
        busy = $state(false),
        loading = $state(true);
    const taskNotes = $derived(new Set(items.map(row => row.noteId)));
    export async function refresh() {
        loading = true;
        try {
            items = await todos.list();
            shared.setTasks(items);
            error = '';
        } catch {
            error = t('noteDetailsFailed');
        } finally {
            loading = false;
        }
    }
    onMount(refresh);
    export function showQuadrant(index) {
        selected = index;
        completed = false;
    }
    export function handleBack() {
        if (more) {
            more = false;
            return true;
        }
        if (picking) {
            picking = false;
            return true;
        }
        if (selected >= 0) {
            selected = -1;
            return true;
        }
        return false;
    }
    async function details(row) {
        if (!row.noteId || !row.sourceAvailable) {
            error = t('todoSourceMissing');
            return;
        }
        try {
            const memo = await repository.get(row.noteId);
            if (memo) ondetails(memo);
            else openBlock(row.noteId);
        } catch {
            error = t('noteDetailsFailed');
        }
    }
    async function toggle(row) {
        if (busy) return;
        busy = true;
        try {
            await todos.patch(row.id, { done: !row.done });
            await refresh();
        } catch {
            error = t('noteDetailsFailed');
        } finally {
            busy = false;
        }
    }
</script>

<section
    bind:this={pane}
    {inert}
    class="qm-review qm-todo"
    data-state={loading ? 'loading' : error ? 'error' : 'ready'}
>
    <header>
        <Button label={t('back')} icon="chevron-left" onclick={() => (selected < 0 ? onback() : (selected = -1))} />
        <h2>{selected < 0 ? t('todo') : QUADRANTS[selected]}{completed ? ' · ' + t('todoDone') : ''}</h2>
        <div class="qm-todo-tools">
            <Button
                bind:element={moreButton}
                class="qm-round"
                label={t('noteOptions')}
                icon="more"
                aria-expanded={more}
                onclick={() => (more = true)}
            />
        </div>
    </header>
    {#if error}<div class="qm-todo-error">
            <p role="alert">{error}</p>
            <Button class="qm-secondary" label={t('retry')} onclick={refresh} />
        </div>{/if}
    <div class:qm-quadrant-expanded={selected >= 0} class="qm-quadrants">
        {#each QUADRANTS as name, index}
            {#if selected < 0 || selected === index}<div
                    class="qm-quadrant"
                    role="region"
                    aria-label={name}
                    data-quadrant={index}
                    data-drop-target={dropTarget === index}
                    ondragover={event => {
                        if (!dragging || dragging.quadrant === index) return;
                        event.preventDefault();
                        dropTarget = index;
                    }}
                    ondragleave={event => {
                        if (!event.currentTarget.contains(event.relatedTarget)) dropTarget = -1;
                    }}
                    ondrop={event => {
                        event.preventDefault();
                        move(index);
                    }}
                >
                    <button class="qm-quadrant-title" onclick={() => (selected = index)}
                        ><span>{['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ'][index]}</span>{name}</button
                    >
                    <div class="qm-quadrant-items">
                        {#each items.filter(row => row.quadrant === index && row.done === completed) as row (row.id)}
                            <div
                                class="qm-task-row"
                                data-item-id={row.id}
                                data-state={row.done ? 'done' : 'open'}
                                role="group"
                                aria-label={summary(row.title)}
                                draggable={!busy && !loading}
                                ondragstart={event => {
                                    dragging = row;
                                    event.dataTransfer.setData('text/plain', row.id);
                                    event.dataTransfer.effectAllowed = 'move';
                                }}
                                ondragend={() => {
                                    dragging = null;
                                    dropTarget = -1;
                                }}
                            >
                                <label class="qm-task-check"
                                    ><input
                                        type="checkbox"
                                        checked={row.done}
                                        disabled={busy || loading}
                                        aria-label={t('todoDone')}
                                        onchange={event => {
                                            event.currentTarget.checked = row.done;
                                            toggle(row);
                                        }}
                                    /></label
                                ><button class="qm-task-title" onclick={() => details(row)}
                                    ><span>{summary(row.title)}</span>{#if row.due}<small data-state={dueState(row.due)}
                                            >{dueState(row.due) === 'today'
                                                ? t('today')
                                                : dueState(row.due) === 'overdue'
                                                  ? t('todoOverdue') + ' · ' + row.due
                                                  : row.due}</small
                                        >{/if}</button
                                >
                            </div>
                        {:else}{#if loading || error || selected >= 0}<p class="qm-quadrant-empty">
                                    {loading ? t('loading') : error ? t('todoReadUnavailable') : t('todoEmpty')}
                                </p>{/if}{/each}
                    </div>
                </div>{/if}
        {/each}
    </div>
    {#if items.some(row => row.quadrant < 0)}<p role="status">{t('todoUnclassified')}</p>
        {#each items.filter(row => row.quadrant < 0) as row}<Button
                label={summary(row.title)}
                onclick={() => details(row)}
            />{/each}{/if}
    <button class="qm-todo-add" aria-label={t('todoPickNote')} onclick={() => pick()}><Icon name="plus" /></button>
    {#if more}<Dialog
            actions
            label={t('noteOptions')}
            closeLabel={t('closeDialog')}
            root={pane}
            anchor={moreButton}
            onclose={() => (more = false)}
        >
            <Button
                class="qm-dialog-action"
                label={t(completed ? 'todoShowOpen' : 'todoShowDone')}
                icon="check"
                aria-pressed={completed}
                onclick={() => {
                    completed = !completed;
                    more = false;
                }}><span>{t(completed ? 'todoShowOpen' : 'todoShowDone')}</span></Button
            >
            {#if shared.settings.todoDatabase?.docID}<Button
                    class="qm-dialog-action"
                    label={t('openTodoDatabase')}
                    icon="exit"
                    onclick={() => {
                        more = false;
                        openBlock(shared.settings.todoDatabase.docID);
                    }}><span>{t('openTodoDatabase')}</span></Button
                >{/if}
        </Dialog>{/if}
    {#if picking}<Dialog
            avoidKeyboard
            class="qm-todo-picker"
            label={t('todoPickNote')}
            closeLabel={t('closeDialog')}
            onclose={() => (picking = false)}
        >
            <form
                onsubmit={event => {
                    event.preventDefault();
                    pick();
                }}
            >
                <input placeholder={t('todoSearchNotes')} aria-label={t('search')} bind:value={pickQuery} /><Button
                    label={t('search')}
                    disabled={pickLoading}
                    onclick={() => pick()}
                />
            </form>
            {#if pickLoading}<p role="status">{t('loading')}</p>{:else if pickError}<p role="alert">{pickError}</p>
                <Button label={t('retry')} onclick={() => pick()} />{:else if !candidates.length}<p role="status">
                    {t('todoNoNotes')}
                </p>{/if}
            {#each candidates as memo}{@const title = summary(memo.content || memo.source)}{@const exists =
                    taskNotes.has(memo.id)}<Button
                    label={title + (exists ? ' · ' + t('alreadyTodo') : '')}
                    onclick={() => {
                        picking = false;
                        ondetails(memo, selected >= 0 ? selected : 3);
                    }}
                    ><span class="qm-picker-title">{title}</span>{#if exists}<small>{t('alreadyTodo')}</small
                        >{/if}</Button
                >{/each}{#if pickMore}<Button
                    disabled={pickLoading}
                    label={t('loadMore')}
                    onclick={() => pick(false)}
                />{/if}
        </Dialog>{/if}
</section>
