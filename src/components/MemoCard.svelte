<script>
    import { tick } from 'svelte';
    import { COLLECT_TAG, parseMemoMarkdown } from '../core/data.js';
    import { safeURL } from '../views/context.js';
    import { hideCollectionTag } from '../core/render.js';
    import Button from './Button.svelte';
    import Icon from './Icon.svelte';
    import TaskFlag from './TaskFlag.svelte';
    import AudioPlayer from './AudioPlayer.svelte';
    let {
        memo,
        editorContent,
        audioService,
        t,
        renderMarkdown,
        renderBlockDOM,
        openBlock,
        choose,
        onmenu,
        onimage,
        review = false,
        enter = false,
        draft = false,
        collapseLongMemos = true,
        onedit,
        oninsight,
        desktop = false,
        previewReference,
        showBacklinks,
        onretrytranscription,
        ontranscriptionsettings,
        transcriptionConfigured = true,
        referenceCount = 0
    } = $props();
    let card,
        body = $state(),
        cancelPreview,
        collapsed = $state(true),
        clipped = $state(false);
    let parsed = $derived(parseMemoMarkdown(memo.markdown));
    let date = $derived(String(memo.created || ''));
    let rendered = $derived.by(() => {
        if (!renderMarkdown) return { html: '', hasTags: false, audio: [] };
        const template = document.createElement('template');
        const preview = document.createElement('template');
        preview.innerHTML = memo.dom || '';
        hideCollectionTag(preview.content, memo.tags || []);
        const transcripts = [...preview.content.querySelectorAll('[custom-qingmo-transcript="next"]')]
            .map(node => node.nextElementSibling)
            .filter(node => node?.getAttribute('data-type') === 'NodeParagraph');
        const prose = preview.content.cloneNode(true);
        for (const audio of prose.querySelectorAll('[custom-qingmo-transcript="next"]'))
            if (audio.nextElementSibling?.getAttribute('data-type') === 'NodeParagraph')
                audio.nextElementSibling.remove();
        prose.querySelectorAll('[data-type="NodeAudio"],.protyle-attr,.protyle-icons').forEach(node => node.remove());
        const previewAudio = preview.content.querySelectorAll('[data-type="NodeAudio"]');
        if (
            !prose.textContent.replace(/[\u200b\u2060]/g, '').trim() &&
            !preview.content.querySelector('img') &&
            previewAudio.length === 1 &&
            previewAudio[0].getAttribute('custom-qingmo-body-initialized') !== '1' &&
            transcripts.length === 1
        )
            previewAudio[0].before(transcripts[0].cloneNode(true));
        for (const node of transcripts) node.remove();
        template.innerHTML = renderBlockDOM ? renderBlockDOM(preview.innerHTML) : renderMarkdown(parsed.text);
        hideCollectionTag(template.content, memo.tags || []);
        template.content.querySelectorAll('a').forEach(a => {
            const href = safeURL(a.getAttribute('href'));
            if (href) {
                a.href = href;
                a.rel = 'noopener noreferrer';
                a.target = '_blank';
            } else a.removeAttribute('href');
        });
        template.content
            .querySelectorAll('img,iframe,object,embed,script,style,form,input,button')
            .forEach(e => e.remove());
        const source = document.createElement('template');
        source.innerHTML = memo.dom || '';
        const nativeAudio = [...source.content.querySelectorAll('audio')];
        const audio = [...template.content.querySelectorAll('audio')]
            .map((node, index) => {
                const path = safeURL(node.getAttribute('src'), true);
                const pending =
                    nativeAudio[index]?.closest('[data-type=NodeAudio]')?.getAttribute('custom-qingmo-transcribe') ===
                    'pending';
                const native = nativeAudio[index]?.closest('[data-type=NodeAudio]');
                const next = native?.nextElementSibling;
                const transcript =
                    native?.getAttribute('custom-qingmo-transcript') === 'next' &&
                    next?.getAttribute('data-type') === 'NodeParagraph'
                        ? next.textContent.replace(/\u200b/g, '')
                        : '';
                node.remove();
                return { path, pending, transcript, id: native?.getAttribute('data-node-id') };
            })
            .filter(item => item.path);
        for (const link of template.content.querySelectorAll('a[href^="siyuan://blocks/"]')) {
            const parent = link.parentElement;
            if (
                parent &&
                parent.textContent.trim() === link.textContent.trim() &&
                parent.querySelectorAll('a').length === 1
            )
                link.classList.add('qm-reference');
        }
        let hasTags = false;
        template.content.querySelectorAll('[data-type="tag"],em').forEach(node => {
            const tag = node.textContent.replace(/^#|#$/g, '');
            if (node.tagName === 'EM' && (!(memo.tags || []).includes(tag) || node.textContent !== '#' + tag + '#'))
                return;
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'qm-inline-tag';
            button.textContent = '#' + tag;
            button.dataset.tag = tag;
            node.replaceWith(button);
            hasTags = true;
        });
        return { html: template.innerHTML, hasTags, audio };
    });
    $effect(() => {
        rendered;
        collapseLongMemos;
        editorContent;
        body;
        tick().then(() => {
            if (body && collapsed) clipped = body.scrollHeight > body.clientHeight + 12;
        });
    });
    $effect(() => () => cancelPreview?.());
    function context(event) {
        if (event.target.closest('.qm-card-editor')) return;
        const selection = card.ownerDocument.defaultView.getSelection();
        const text =
            selection &&
            !selection.isCollapsed &&
            card.contains(selection.anchorNode) &&
            card.contains(selection.focusNode)
                ? selection.toString()
                : '';
        if (!text && event.target.closest('a,.qm-image-button')) return;
        event.preventDefault();
        event.stopPropagation();
        onmenu(memo, card, event, text);
    }
</script>

<article
    bind:this={card}
    class="qm-card"
    class:qm-review-card={review}
    class:qm-card-enter={enter}
    data-id={memo.id}
    data-state={editorContent ? 'editing' : 'reading'}
    tabindex="-1"
    oncontextmenu={context}
>
    <div class="qm-card-header">
        <div class="qm-card-meta">
            <TaskFlag {memo} />
            <time
                >{#if memo.pinned}{t('pinnedLabel')} ·
                {/if}{date.length >= 12
                    ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)} ${date.slice(8, 10)}:${date.slice(10, 12)}`
                    : date}{#if draft}<span title={t('hasEditDraft')}> · {t('draftLabel')}</span>{/if}</time
            >
        </div>
        {#if oninsight}<button type="button" class="qm-card-insight" onclick={() => oninsight(memo)}
                ><Icon name="circle-dot" />{t('insightEntry')}</button
            >{/if}<Button
            label={t('memoActions')}
            icon="more"
            class="qm-card-more"
            onclick={e => onmenu(memo, e.currentTarget)}
        />
    </div>
    {#if editorContent}<div class="qm-card-editor">{@render editorContent(memo)}</div>{:else}
        {#if memo.type === 'd'}<Button
                label={t('openNative')}
                class="qm-document-title"
                onclick={() => openBlock(memo.id)}>{memo.source}</Button
            >{/if}
        {#if memo.external && memo.type !== 'd' && !memo.qingmoDay}<Button
                label={t('source', { title: memo.source || '' })}
                class="qm-source"
                onclick={() => openBlock(memo.id)}
            />{/if}
        <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
        <div
            bind:this={body}
            class="qm-body"
            class:qm-collapsed={collapseLongMemos && collapsed && !review}
            class:qm-clipped={collapseLongMemos && clipped && !review}
            onpointerover={e => {
                const link = e.target.closest('a[href^="siyuan://blocks/"]');
                const id = link?.getAttribute('href')?.match(/^siyuan:\/\/blocks\/(\d{14}-[a-z0-9]{7})$/)?.[1];
                if (id && !link.contains(e.relatedTarget)) {
                    cancelPreview?.();
                    cancelPreview = previewReference?.(id, {
                        currentTarget: link,
                        clientX: e.clientX,
                        clientY: e.clientY,
                        ctrlKey: e.ctrlKey,
                        metaKey: e.metaKey
                    });
                }
            }}
            onpointerout={e => {
                if (e.target.closest('a[href^="siyuan://blocks/"]')) cancelPreview?.();
            }}
            ondblclick={e => {
                if (desktop && !e.target.closest('a,button,[data-tag],img,audio,video')) onedit?.(memo);
            }}
            onclick={e => {
                const tag = e.target.closest('[data-tag]');
                if (tag) choose({ tag: tag.dataset.tag });
                const link = e.target.closest('a');
                const id = link?.getAttribute('href')?.match(/^siyuan:\/\/blocks\/(\d{14}-[a-z0-9]{7})$/)?.[1];
                if (id) {
                    e.preventDefault();
                    openBlock(id);
                }
            }}
        >
            {#if renderMarkdown}{@html rendered.html}{:else}{parsed.text}{/if}
        </div>
        {#if collapseLongMemos && clipped && !review}<Button
                label={t(collapsed ? 'expand' : 'collapse')}
                class="qm-expand"
                aria-expanded={!collapsed}
                onclick={() => (collapsed = !collapsed)}
            />{/if}
        {#each rendered.audio as segment}<AudioPlayer
                path={segment.path}
                {audioService}
                {t}
                pending={segment.pending}
                {transcriptionConfigured}
                transcript={segment.transcript}
                onretry={!onretrytranscription
                    ? undefined
                    : notifyCost => onretrytranscription(memo, segment.id, notifyCost)}
                onsettings={ontranscriptionsettings}
            />{/each}
        {#if memo.type === 'd' || !rendered.hasTags}<div class="qm-card-tags">
                {#each (memo.tags || []).filter(tag => tag !== COLLECT_TAG) as tag}<button
                        type="button"
                        class="qm-inline-tag"
                        onclick={() => choose({ tag })}>#{tag}</button
                    >{/each}
            </div>{/if}
        <div class="qm-images">
            {#each (memo.images || parsed.images).filter(p => safeURL(p, true)) as path, index}<Button
                    label={t('viewImage')}
                    class="qm-image-button"
                    onclick={() =>
                        onimage(
                            (memo.images || parsed.images).filter(p => safeURL(p, true)),
                            index
                        )}><img src={safeURL(path, true)} alt={t('attachedImage')} loading="lazy" /></Button
                >{/each}
        </div>
        {#if memo.references?.length}<div class="qm-reference-list">
                {#each memo.references as reference}<button
                        type="button"
                        class="qm-reference-row"
                        onclick={() => openBlock(reference.id)}
                        onpointerover={event => {
                            cancelPreview?.();
                            cancelPreview = previewReference?.(reference.id, event);
                        }}
                        onpointerout={() => cancelPreview?.()}
                    >
                        <span
                            class="qm-reference-direction"
                            aria-label={t(reference.incoming ? 'referencedBy' : 'referencesTo')}
                            >{reference.incoming ? '↘' : '↖'}</span
                        >
                        <span class="qm-reference-summary"
                            ><time
                                >{String(reference.created).slice(0, 4)}-{String(reference.created).slice(
                                    4,
                                    6
                                )}-{String(reference.created).slice(6, 8)}</time
                            >：{reference.content}</span
                        >
                    </button>{/each}
            </div>{:else if referenceCount > 0}<Button
                label={t('referencedCount', { count: referenceCount })}
                icon="link"
                class="qm-reference-count"
                onclick={event => showBacklinks?.(memo.id, event)}
                ><span>{t('referencedCount', { count: referenceCount })}</span></Button
            >{/if}
    {/if}
</article>

<style>
    :global(.qm-reference-count) {
        display: flex;
        gap: 4px;
        margin-top: 12px;
        color: var(--qm-link);
        font-size: 13px;
        min-height: 44px;
    }
    .qm-card-insight {
        display: none;
        align-items: center;
        gap: 4px;
        margin-left: auto;
        margin-right: 8px;
        min-height: 28px;
        border: 0;
        background: transparent;
        color: var(--qm-link);
        font-size: 12px;
        visibility: hidden;
    }
    .qm-card-insight :global(svg) {
        width: 12px;
        height: 12px;
    }
    @media (hover: hover) {
        .qm-card-insight {
            display: flex;
        }
        .qm-card:hover .qm-card-insight,
        .qm-card:focus-within .qm-card-insight {
            visibility: visible;
        }
    }
</style>
