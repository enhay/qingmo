<script>
    import { getContext } from 'svelte';
    import { CONTEXT } from '../views/context.js';
    import { QUADRANTS, dueState } from '../core/todo.js';
    import Icon from './Icon.svelte';
    const { shared, options, noteDetails } = getContext(CONTEXT);
    let { memo } = $props();
    let task = $derived(shared.tasks.find(x => x.noteId === memo.id));
</script>

{#if task}<button
        class="qm-task-flag"
        data-quadrant={task.quadrant}
        data-state={task.done ? 'done' : dueState(task.due)}
        title={QUADRANTS[task.quadrant] || options.t('todoUnclassified')}
        aria-label={[
            QUADRANTS[task.quadrant] || options.t('todoUnclassified'),
            task.due ? options.t('todoDue') + ' ' + task.due : '',
            task.done ? options.t('todoDone') : ''
        ]
            .filter(Boolean)
            .join('，')}
        onclick={() => noteDetails(memo)}
        ><Icon name="flag" />{#if task.due}<small
                >{task.due.startsWith(String(new Date().getFullYear())) ? task.due.slice(5) : task.due}</small
            >{/if}{#if task.done}<Icon name="check" />{/if}</button
    >{/if}
