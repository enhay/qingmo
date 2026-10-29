<script>
    import { onMount, untrack } from 'svelte';
    let { label, onclick, keyboardVisible = false } = $props();
    let editing = $state(false),
        keyboardOpen = $state(untrack(() => keyboardVisible));
    export function setKeyboardVisible(value) {
        keyboardOpen = value;
    }
    onMount(() => {
        let active = true;
        const update = () => {
            if (!active) return;
            const element = document.activeElement;
            editing =
                !!element &&
                (element.isContentEditable ||
                    element.matches(
                        'textarea, input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]):not([type="color"])'
                    ));
        };
        const focusOut = () => queueMicrotask(update);
        document.addEventListener('focusin', update);
        document.addEventListener('focusout', focusOut);
        update();
        return () => {
            active = false;
            document.removeEventListener('focusin', update);
            document.removeEventListener('focusout', focusOut);
        };
    });
</script>

<button type="button" class="qingmo-floating" hidden={editing || keyboardOpen} aria-label={label} {onclick}>+</button>

<style>
    .qingmo-floating[hidden] {
        display: none;
    }
    .qingmo-floating {
        position: fixed;
        right: 20px;
        bottom: calc(72px + env(safe-area-inset-bottom));
        width: 52px;
        height: 52px;
        border-radius: 50%;
        border: 1px solid var(--b3-border-color);
        background: var(--b3-theme-primary);
        color: var(--b3-theme-on-primary);
        font-size: 30px;
        z-index: 100;
    }
</style>
