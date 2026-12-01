<script>
    import { onMount, tick } from 'svelte';
    import Button from './Button.svelte';
    let {
        label,
        closeLabel,
        onclose,
        children,
        actions = false,
        avoidKeyboard = false,
        heading = true,
        class: className = '',
        anchor,
        point,
        root,
        state: dialogState,
        selected = false
    } = $props();
    let panel,
        backdrop,
        left = $state(8),
        top = $state(8);
    function focusableControls() {
        return [...panel.querySelectorAll(':is(button,input,select,textarea,a[href]):not(:disabled)')].filter(
            node => node.tabIndex >= 0 && node.getClientRects().length && !node.closest('[inert]')
        );
    }
    onMount(() => {
        tick().then(() => {
            if (actions && root) {
                const r = root.getBoundingClientRect(),
                    a = anchor?.getBoundingClientRect(),
                    width = panel.offsetWidth,
                    height = panel.offsetHeight;
                const x = point
                    ? point.x - r.left
                    : className === 'qm-list-menu'
                      ? a.left - r.left
                      : a.right - r.left - width;
                const below = a ? a.bottom - r.top + 6 : 8;
                const y = point ? point.y - r.top : below + height <= r.height - 8 ? below : a.top - r.top - height - 6;
                left = Math.max(8, Math.min(x, r.width - width - 8));
                top = Math.max(8, Math.min(y, r.height - height - 8));
            }
            const controls = focusableControls();
            (controls.find(node => !node.hasAttribute('data-dialog-close')) || controls[0] || panel).focus();
        });
    });
    function keyboard(e) {
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onclose();
            return;
        }
        if (e.key === 'Tab') {
            const focusable = focusableControls();
            const first = focusable[0],
                last = focusable.at(-1);
            if (e.shiftKey && panel.ownerDocument.activeElement === first) {
                e.preventDefault();
                last?.focus();
            } else if (!e.shiftKey && panel.ownerDocument.activeElement === last) {
                e.preventDefault();
                first?.focus();
            }
        }
        if (actions && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
            e.preventDefault();
            const buttons = focusableControls().filter(node => node.tagName === 'BUTTON');
            let i = buttons.indexOf(panel.ownerDocument.activeElement);
            i =
                e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? buttons.length - 1
                      : (i + (e.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
            buttons[i]?.focus();
        }
    }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
    bind:this={backdrop}
    class:qm-action-backdrop={actions}
    class:qm-avoid-keyboard={avoidKeyboard}
    class="qm-modal-backdrop"
    onclick={e => {
        if (e.target === backdrop) onclose();
    }}
    onkeydown={keyboard}
>
    <div
        bind:this={panel}
        class={'qm-dialog ' + className}
        class:qm-action-panel={actions}
        class:qm-history-selected={selected}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        data-state={dialogState}
        style:left={actions ? left + 'px' : undefined}
        style:top={actions ? top + 'px' : undefined}
        tabindex="-1"
    >
        {#if !actions && heading}<div class="qm-dialog-heading">
                <strong>{label}</strong><Button data-dialog-close label={closeLabel} icon="close" onclick={onclose} />
            </div>{/if}
        {@render children?.()}
    </div>
</div>
