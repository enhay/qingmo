import { COLLECT_TAG, normalizeTags, transformProse } from '../core/data.js';
const escapeHTML = text =>
    String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const blockId = /^\d{14}-[a-z0-9]{7}$/;
const nativePattern =
    /\(\((\d{14}-[a-z0-9]{7})(?:\s+(['"])((?:\\.|(?!\2)[\s\S])*?)\2)?\)\)|<audio\b[^>]*>[\s\S]*?<\/audio>(?:[ \t\n\u0001]*\{:[^}]*\})?/gi;
function nativeParts(markdown, replace) {
    return transformProse(
        String(markdown).replace(
            /<\/audio>((?:[ \t]*\n)+)(?=\{:)/g,
            (_, gap) => '</audio>' + gap.replace(/\n/g, '\u0001')
        ),
        part => part.replace(nativePattern, source => replace(source.replace(/\u0001/g, '\n')))
    ).replace(/\u0001/g, '\n');
}
const escapeInline = text =>
    text
        .replace(/\\/g, '\\\\')
        .replace(/([`*_\[\]~^$])/g, '\\$1')
        .replace(/={2,}/g, run => run.replace(/=/g, '\\='));
const escapeMarkdown = text =>
    escapeInline(text)
        .replace(/([<>])/g, '\\$1')
        .replace(/(^|\n)(\s*)([-+>#])(?=\s|$)/g, '$1$2\\$3')
        .replace(/(^|\n)(\s*)(-+)(?=[ \t]*(?:\n|$))/g, '$1$2\\$3')
        .replace(/(^|\n)(\s*)(\d+)([.)])(?=\s|$)/g, '$1$2$3\\$4');
const INLINE_SHORTCUTS = [
    [/(^|[\s\u00a0])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, 'b'],
    [/(^|[\s\u00a0])\*([^*\s](?:[^*]*[^*\s])?)\*$/, 'i'],
    [/(^|[^`])`([^`]+)`$/, 'code'],
    [/(^|[^!])\[([^\[\]]+)\]\(([^()\s]+)\)$/, 'a']
];
// Chrome writes line breaks inside <pre> as <br>, so read them back as newlines.
function textOf(root) {
    const walker = (root.ownerDocument || root).createTreeWalker(root, 5);
    let text = '';
    while (walker.nextNode()) {
        const node = walker.currentNode;
        text += node.nodeType === 3 ? node.nodeValue : node.nodeName === 'BR' ? '\n' : '';
    }
    return text.replace(/\u200b/g, '');
}
const isBlock = node => !node || (node.nodeType === 1 && /^(?:P|DIV|UL|OL|LI|BLOCKQUOTE|PRE)$/.test(node.tagName));
// Lute pretty-prints HTML with newlines after <br> and between blocks; the pre-wrap input would show them as extra lines.
function dropLayoutNewlines(root) {
    const walker = root.ownerDocument.createTreeWalker(root, 4);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (const text of texts) {
        const parent = text.parentNode;
        if (parent.nodeType === 1 && parent.closest('pre')) continue;
        if (text.previousSibling?.nodeName === 'BR') text.nodeValue = text.nodeValue.replace(/^\n/, '');
        if (
            !text.nodeValue ||
            (!text.nodeValue.trim() &&
                text.nodeValue.includes('\n') &&
                isBlock(text.previousSibling) &&
                isBlock(text.nextSibling) &&
                (parent.nodeType === 11 || parent === root || (isBlock(parent) && parent.tagName !== 'P')))
        )
            text.remove();
    }
}
function createEditor({ element, renderMarkdown, onChange, onSelection, onFiles }) {
    const doc = element.ownerDocument,
        win = doc.defaultView;
    let original = '',
        dirty = false,
        range = null,
        composing = false;
    element.contentEditable = 'true';
    element.setAttribute('role', 'textbox');
    element.setAttribute('aria-multiline', 'true');
    element.spellcheck = true;
    function selection() {
        const s = win.getSelection();
        return s?.rangeCount && element.contains(s.anchorNode) && element.contains(s.focusNode) ? s : null;
    }
    function remember() {
        const s = selection();
        if (s) range = s.getRangeAt(0).cloneRange();
        onSelection?.();
    }
    function restore() {
        element.focus();
        if (!selection() && range && element.contains(range.startContainer)) {
            const s = win.getSelection();
            s.removeAllRanges();
            s.addRange(range);
        }
    }
    const transcriptTargets = new WeakMap();
    function initializeAudioBody(node, copyToBody = true) {
        const source = decodeURIComponent(node.dataset.qmNative);
        if (source.includes('custom-qingmo-body-initialized="1"')) return false;
        const transcript = transcriptTargets.get(node);
        if (!transcript) return false;
        const preview = element.cloneNode(true);
        preview.querySelectorAll('[data-qm-audio],[data-qm-transcript]').forEach(item => item.remove());
        for (const tag of preview.querySelectorAll('[data-type~="tag"]'))
            if (tag.textContent.replace(/[\u200b\u2060]/g, '').replace(/^#|#$/g, '') === COLLECT_TAG) tag.remove();
        if (
            copyToBody &&
            element.querySelectorAll('[data-qm-audio]').length === 1 &&
            !preview.textContent.replace(/[\u200b\u2060]/g, '').trim() &&
            !preview.querySelector('img')
        ) {
            const body = doc.createElement('p');
            body.textContent = transcript.textContent;
            node.before(body);
        }
        node.dataset.qmNative = encodeURIComponent(source.replace(/}\s*$/, ' custom-qingmo-body-initialized="1"}'));
        return true;
    }
    function protectTranscript(node, paragraph) {
        transcriptTargets.set(node, paragraph);
        paragraph.dataset.qmTranscript = '';
        paragraph.hidden = true;
        paragraph.contentEditable = 'false';
    }
    function hideCollectionMarkers(hideEmptyParagraphs = false) {
        for (const node of element.querySelectorAll('[data-type~="tag"]')) {
            if (node.closest('pre,code')) continue;
            if (node.textContent.replace(/[\u200b\u2060#]/g, '') !== COLLECT_TAG) continue;
            node.dataset.qmCollection = '';
            node.hidden = true;
            node.contentEditable = 'false';
            if (!hideEmptyParagraphs) continue;
            const paragraph = node.closest('p');
            if (!paragraph) continue;
            const copy = paragraph.cloneNode(true);
            copy.querySelectorAll('[data-qm-collection]').forEach(tag => tag.remove());
            if (!copy.textContent.replace(/[\u200b\u2060]/g, '').trim() && !copy.querySelector('img,[data-qm-native]'))
                paragraph.hidden = true;
        }
    }
    function changed() {
        hideCollectionMarkers();
        for (const node of element.querySelectorAll('[data-qm-audio]')) {
            const target = transcriptTargets.get(node);
            if (target && node.nextElementSibling !== target) {
                node.dataset.qmNative = encodeURIComponent(
                    decodeURIComponent(node.dataset.qmNative).replace(/\s*custom-qingmo-transcript="next"/g, '')
                );
                transcriptTargets.delete(node);
            }
        }
        for (const node of element.querySelectorAll('font[color],[style]')) {
            node.removeAttribute('color');
            node.style.removeProperty('color');
        }
        dirty = true;
        remember();
        onChange?.();
    }
    element.addEventListener('input', changed);
    element.addEventListener('compositionstart', () => {
        composing = true;
    });
    element.addEventListener('compositionend', () => {
        composing = false;
        changed();
    });
    doc.addEventListener('selectionchange', remember);
    function nativeHTML(source) {
        const ref = source.match(/^\(\((\d{14}-[a-z0-9]{7})(?:\s+(['"])([\s\S]*)\2)?\)\)$/);
        if (ref)
            return (
                '<span data-type="block-ref" data-id="' +
                ref[1] +
                '" data-qm-native="' +
                escapeHTML(encodeURIComponent(source)) +
                '" contenteditable="false">' +
                escapeHTML(ref[3]?.replace(/\\(['"\\])/g, '$1') || ref[1]) +
                '</span>'
            );
        const match = source.match(/^<audio\b[^>]*>\s*<\/audio>(?:[ \t\n]*(\{:[^}]*\}))?$/i);
        if (!match) return '';
        const parsed = doc.createElement('template');
        parsed.innerHTML = source.slice(0, source.toLowerCase().indexOf('</audio>') + 8);
        const audio = parsed.content.querySelector('audio'),
            path = audio?.getAttribute('src');
        if (match[1]) {
            const attrs = match[1].slice(2, -1).trim();
            let consumed = '';
            for (const attr of attrs.matchAll(/([\w-]+)="([^"<>]*)"/g)) {
                if (!/^(?:id|updated|custom-[\w-]+)$/.test(attr[1])) return '';
                consumed += attr[0];
            }
            if (consumed.replace(/\s/g, '') !== attrs.replace(/\s/g, '')) return '';
        }
        source =
            '<audio controls="controls" src="' +
            escapeHTML(path || '') +
            '"></audio>' +
            (match[1] ? '\n' + match[1] : '');
        if (!path || !/^\/?assets\/[^\s<>"']+$/.test(path)) return '';
        return (
            '<div data-qm-audio="' +
            escapeHTML(path.replace(/^\//, '')) +
            '" data-qm-native="' +
            escapeHTML(encodeURIComponent(source)) +
            '" data-qm-key="' +
            escapeHTML(audio?.getAttribute('data-qm-key') || crypto.randomUUID()) +
            '" contenteditable="false"></div>'
        );
    }
    function sanitize(html) {
        const template = doc.createElement('template');
        template.innerHTML = html;
        const allowed = new Set(
            'P DIV BR STRONG B EM I U MARK S DEL UL OL LI BLOCKQUOTE PRE CODE A IMG SPAN AUDIO'.split(' ')
        );
        for (const node of Array.from(template.content.querySelectorAll('*'))) {
            if (!allowed.has(node.tagName)) {
                node.remove();
                continue;
            }
            if (node.tagName === 'SPAN' && node.style.backgroundColor && node.style.backgroundColor !== 'transparent')
                node.dataset.type = 'mark';
            for (const attr of Array.from(node.attributes)) {
                if (
                    ![
                        'href',
                        'src',
                        'alt',
                        'title',
                        'start',
                        'class',
                        'data-type',
                        'data-content',
                        'data-id',
                        'data-qm-native',
                        'data-qm-audio',
                        'data-qm-key',
                        'controls'
                    ].includes(attr.name)
                )
                    node.removeAttribute(attr.name);
            }
            for (const name of ['href', 'src']) {
                const value = node.getAttribute(name);
                if (
                    value !== null &&
                    !/^(?:https?:\/\/|mailto:|siyuan:\/\/blocks\/|\/?assets\/|#)/i.test(
                        value.replace(/[\u0000-\u0020\u007f]/g, '')
                    )
                )
                    node.removeAttribute(name);
            }
            if (node.tagName === 'IMG' && /^assets\//.test(node.getAttribute('src') || ''))
                node.setAttribute('src', '/' + node.getAttribute('src'));
            if (node.hasAttribute('class') && !(node.tagName === 'CODE' && /^language-[\w-]+$/.test(node.className)))
                node.removeAttribute('class');
            if (node.hasAttribute('data-qm-native')) {
                let source = '';
                try {
                    source = decodeURIComponent(node.dataset.qmNative);
                } catch {}
                const valid = nativeHTML(source);
                if (!valid) {
                    node.remove();
                    continue;
                }
                const clean = doc.createElement('template');
                clean.innerHTML = valid;
                const replacement = clean.content.firstElementChild;
                if (replacement.dataset.qmAudio && /^[\w-]+$/.test(node.dataset.qmKey || ''))
                    replacement.dataset.qmKey = node.dataset.qmKey;
                node.replaceWith(replacement);
            }
            if (node.tagName === 'A') node.setAttribute('rel', 'noopener noreferrer');
        }
        dropLayoutNewlines(template.content);
        return template.innerHTML;
    }
    function decorate() {
        for (const mark of Array.from(element.querySelectorAll('mark'))) {
            const span = doc.createElement('span');
            span.style.backgroundColor = '#ffeb80';
            while (mark.firstChild) span.append(mark.firstChild);
            mark.replaceWith(span);
        }
        for (const node of Array.from(element.querySelectorAll('span[data-type]'))) {
            const types = node.dataset.type.split(' ');
            if (types.includes('tag') || types.includes('block-ref')) continue;
            let child = doc.createDocumentFragment();
            while (node.firstChild) child.append(node.firstChild);
            for (const [type, tag] of [
                ['strong', 'b'],
                ['em', 'i'],
                ['u', 'u'],
                ['mark', 'span'],
                ['s', 's']
            ])
                if (types.includes(type)) {
                    const wrapper = doc.createElement(tag);
                    if (type === 'mark') wrapper.style.backgroundColor = '#ffeb80';
                    wrapper.append(child);
                    child = wrapper;
                }
            node.replaceWith(child);
        }
        for (const node of element.querySelectorAll('em,[data-type]')) {
            if (
                node.getAttribute('data-type')?.split(' ').includes('tag') ||
                (node.tagName === 'EM' && /^#[^#\s]+#$/.test(node.textContent))
            ) {
                node.dataset.type = 'tag';
                node.classList.add('qm-editor-tag');
            }
        }
    }
    // Host Markdown loses escapes inside inline formats, so edit from the rendered DOM and put the
    // native references and audio blocks back in document order; undefined when they cannot be matched.
    function spliceNative(html, parts) {
        const template = doc.createElement('template');
        template.innerHTML = html;
        const candidates = Array.from(template.content.querySelectorAll('audio[src],a[href^="siyuan://blocks/"]'));
        let at = 0;
        for (const [, rendered, source] of parts) {
            const ref = source.match(/^\(\((\d{14}-[a-z0-9]{7})/),
                path = ref ? '' : source.match(/\bsrc="\/?([^"]+)"/)?.[1];
            const index = candidates.findIndex(
                (node, i) =>
                    i >= at &&
                    (ref
                        ? node.getAttribute('href') === 'siyuan://blocks/' + ref[1]
                        : node.tagName === 'AUDIO' && (node.getAttribute('src') || '').replace(/^\//, '') === path)
            );
            if (index < 0) return undefined;
            at = index + 1;
            const native = doc.createElement('template');
            native.innerHTML = rendered;
            candidates[index].replaceWith(native.content);
        }
        return template.innerHTML;
    }
    function load(markdown, html, { copyToBody = true } = {}) {
        original = String(markdown || '');
        dirty = false;
        range = null;
        const protectedParts = [];
        const prepared = nativeParts(original, source => {
            const rendered = nativeHTML(source);
            if (!rendered) return source;
            const key = 'QMNATIVE' + protectedParts.length + 'TOKEN';
            protectedParts.push([key, rendered, source]);
            return key;
        });
        const spliced = html !== undefined && protectedParts.length ? spliceNative(html, protectedParts) : html;
        const useMarkdown = spliced === undefined;
        let rendered = useMarkdown
            ? renderMarkdown
                ? renderMarkdown(normalizeTags(prepared))
                : escapeHTML(prepared).replace(/\n/g, '<br>')
            : spliced;
        if (useMarkdown)
            for (const [key, native, source] of protectedParts) {
                // An audio div inside Lute's placeholder paragraph produces an extra empty
                // paragraph, breaking the association with the transcription that follows.
                if (/^<audio\b/i.test(source))
                    rendered = rendered.replace(new RegExp('<p\\b[^>]*>\\s*' + key + '\\s*</p>'), native);
                rendered = rendered.replace(key, native);
            }
        element.innerHTML = sanitize(rendered);
        let initialized = false;
        for (const node of element.querySelectorAll('[data-qm-audio]')) {
            if (
                decodeURIComponent(node.dataset.qmNative).includes('custom-qingmo-transcript="next"') &&
                node.nextElementSibling
            )
                protectTranscript(node, node.nextElementSibling);
        }
        for (const node of element.querySelectorAll('[data-qm-audio]'))
            initialized = initializeAudioBody(node, copyToBody) || initialized;
        decorate();
        hideCollectionMarkers(true);
        if (html !== undefined || initialized || element.querySelector('u span[style],u mark')) {
            dirty = true;
            original = value();
            dirty = false;
        }
    }
    function serialize(node, depth = 0, formats = []) {
        if (node.nodeType === 3) {
            const value = node.nodeValue.replace(/\u200b/g, '');
            return formats.length && value.trim()
                ? '<span data-type="' +
                      [...new Set(formats)].join(' ') +
                      '">' +
                      escapeInline(escapeHTML(value)) +
                      '</span>'
                : escapeMarkdown(value);
        }
        if (node.nodeType !== 1) return '';
        if (node.dataset.qmNative) {
            const source = decodeURIComponent(node.dataset.qmNative);
            return nativeHTML(source) ? (node.dataset.qmAudio ? '\n\n' + source + '\n\n' : source) : '';
        }
        formats = [...formats];
        const style = node.style;
        if (style.fontWeight === 'bold' || Number(style.fontWeight) >= 600) formats.push('strong');
        else if (style.fontWeight === 'normal' || style.fontWeight === '400')
            formats = formats.filter(x => x !== 'strong');
        if (style.fontStyle === 'italic') formats.push('em');
        else if (style.fontStyle === 'normal') formats = formats.filter(x => x !== 'em');
        if (style.textDecorationLine.includes('underline')) formats.push('u');
        if (style.textDecorationLine.includes('line-through')) formats.push('s');
        if (style.textDecorationLine === 'none') formats = formats.filter(x => x !== 'u' && x !== 's');
        if (['transparent', 'rgba(0, 0, 0, 0)', 'inherit', 'initial'].includes(style.backgroundColor))
            formats = formats.filter(x => x !== 'mark');
        else if (style.backgroundColor) formats.push('mark');
        const tag = node.tagName,
            type = node.dataset.type || '',
            children = (marks = formats) =>
                Array.from(node.childNodes)
                    .map(n => serialize(n, depth, marks))
                    .join('');
        if (type.split(' ').includes('tag')) return '#' + node.textContent.replace(/^#+|#+$/g, '') + '#';
        if (tag === 'BR') return '\n';
        if (tag === 'PRE') {
            const code = textOf(node),
                fence = '`'.repeat(Math.max(2, ...(code.match(/`+/g) || []).map(x => x.length)) + 1);
            return (
                '\n\n' +
                fence +
                (node.querySelector('code')?.className.match(/language-([\w-]+)/)?.[1] || node.dataset.language || '') +
                '\n' +
                code.replace(/\n$/, '') +
                '\n' +
                fence +
                '\n\n'
            );
        }
        if (tag === 'CODE') {
            const value = node.textContent,
                runs = value.match(/`+/g) || [],
                fence = '`'.repeat(Math.max(0, ...runs.map(x => x.length)) + 1),
                pad = /^`|`$|^ .* $/.test(value) ? ' ' : '';
            return fence + pad + value + pad + fence;
        }
        if (tag === 'IMG') {
            const src = node.getAttribute('src') || '';
            if (!src) return '';
            return (
                '![' +
                (node.getAttribute('alt') || '').replace(/\]/g, '\\]') +
                '](' +
                src.replace(/^\/assets\//, 'assets/') +
                ')'
            );
        }
        if (tag === 'A')
            return node.getAttribute('href') ? '[' + children() + '](' + node.getAttribute('href') + ')' : children();
        if (tag === 'STRONG' || tag === 'B') return children([...formats, 'strong']);
        if (tag === 'EM' || tag === 'I') return children([...formats, 'em']);
        if (tag === 'U' || type.split(' ').includes('u')) return children([...formats, 'u']);
        if (
            tag === 'MARK' ||
            type.split(' ').includes('mark') ||
            (node.style.backgroundColor &&
                !['transparent', 'rgba(0, 0, 0, 0)', 'inherit', 'initial'].includes(node.style.backgroundColor))
        )
            return children([...formats, 'mark']);
        if (tag === 'S' || tag === 'DEL') return children([...formats, 's']);
        if (tag === 'UL' || tag === 'OL') return '\n\n' + listMarkdown(node, formats) + '\n\n';
        if (tag === 'BLOCKQUOTE')
            return (
                '\n\n' +
                children()
                    .trim()
                    .split('\n')
                    .map(line => '> ' + line)
                    .join('\n') +
                '\n\n'
            );
        if (tag === 'P' || tag === 'DIV') {
            let previous = node.previousSibling;
            while (previous?.nodeType === 3 && !previous.nodeValue.trim()) previous = previous.previousSibling;
            return (isBlock(previous) ? '' : '\n\n') + children() + '\n\n';
        }
        return children();
    }
    // Chrome's indent puts a nested list beside its LI, Lute puts it inside; both belong to the previous item.
    function listMarkdown(list, formats) {
        let index = Number(list.getAttribute('start')) || 1;
        const items = [],
            isList = n => n.nodeName === 'UL' || n.nodeName === 'OL';
        for (const child of list.childNodes) {
            if (isList(child) && items.length) {
                items.at(-1).nested.push(child);
                continue;
            }
            if (
                !isList(child) &&
                child.nodeName !== 'LI' &&
                !(child.textContent.trim() || (child.nodeType === 1 && child.querySelector('img,[data-qm-native]')))
            )
                continue;
            const parts = child.nodeName === 'LI' ? Array.from(child.childNodes) : [child];
            items.push({ parts: parts.filter(n => !isList(n)), nested: parts.filter(isList) });
        }
        return items
            .map(item => {
                const marker = list.tagName === 'OL' ? index++ + '. ' : '- ',
                    text = item.parts
                        .map(n => serialize(n, 0, formats))
                        .join('')
                        .trim(),
                    nested = item.nested.map(n => listMarkdown(n, formats)).join('\n');
                return (marker + text + (nested ? '\n' + nested : '')).replace(/\n/g, '\n' + ' '.repeat(marker.length));
            })
            .join('\n');
    }
    function isEmpty() {
        if (element.querySelector('img,[data-qm-native]')) return false;
        const walker = doc.createTreeWalker(element, 4);
        while (walker.nextNode())
            if (
                !walker.currentNode.parentElement.closest('[data-qm-collection]') &&
                walker.currentNode.nodeValue.replace(/[\u200b\u2060]/g, '').trim()
            )
                return false;
        return true;
    }
    function value() {
        return dirty
            ? Array.from(element.childNodes)
                  .map(n => serialize(n))
                  .join('')
                  .trim()
            : original;
    }
    function insertHTML(html) {
        restore();
        doc.execCommand('insertHTML', false, html);
        changed();
    }
    function command(name) {
        restore();
        if (name === 'highlight') doc.execCommand('hiliteColor', false, active('highlight') ? 'inherit' : '#ffeb80');
        else if (name === 'quote')
            doc.execCommand(
                'formatBlock',
                false,
                doc.queryCommandValue('formatBlock') === 'blockquote' ? 'p' : 'blockquote'
            );
        else
            doc.execCommand(
                {
                    bold: 'bold',
                    underline: 'underline',
                    unordered: 'insertUnorderedList',
                    ordered: 'insertOrderedList'
                }[name] || name,
                false,
                null
            );
        changed();
    }
    function active(name) {
        if (!selection()) return false;
        if (name === 'quote') return doc.queryCommandValue('formatBlock') === 'blockquote';
        if (name === 'highlight') {
            const value = doc.queryCommandValue('backColor');
            return value === 'rgb(255, 235, 128)' || value === '#ffeb80';
        }
        return doc.queryCommandState({ unordered: 'insertUnorderedList', ordered: 'insertOrderedList' }[name] || name);
    }
    function token(marker = '#') {
        const s = selection();
        if (
            !s ||
            !s.isCollapsed ||
            s.anchorNode.nodeType !== 3 ||
            s.anchorNode.parentElement.closest('code,pre,[data-type="tag"]')
        )
            return null;
        const before = s.anchorNode.nodeValue.slice(0, s.anchorOffset),
            match = before.match(marker === '@' ? /(?:^|\s)@([^\s@]*)$/ : /(?:^|\s)#([^\s#]*)$/);
        if (!match) return null;
        const r = doc.createRange();
        r.setStart(s.anchorNode, s.anchorOffset - match[1].length - 1);
        r.setEnd(s.anchorNode, s.anchorOffset);
        return { name: match[1], range: r };
    }
    function completeTag(name) {
        const current = token();
        if (!current || !name) return false;
        range = current.range;
        const s = win.getSelection();
        s.removeAllRanges();
        s.addRange(range);
        insertHTML('<span data-type="tag" class="qm-editor-tag">#' + escapeHTML(name) + '#</span>&nbsp;');
        decorate();
        return true;
    }
    element.addEventListener('paste', event => {
        event.preventDefault();
        const data = event.clipboardData;
        if (data.files.length) onFiles?.([...data.files]);
        const pasted = doc.createElement('template');
        pasted.innerHTML = data.getData('text/html');
        if ([...data.files].some(file => file.type.startsWith('image/')))
            pasted.content.querySelectorAll('img').forEach(image => image.remove());
        insertHTML(
            data.getData('text/html')
                ? sanitize(pasted.innerHTML)
                : escapeHTML(data.getData('text/plain')).replace(/\n/g, '<br>')
        );
        decorate();
    });
    element.addEventListener('dragover', event => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault();
    });
    element.addEventListener('drop', event => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        onFiles?.([...event.dataTransfer.files]);
    });
    // Markdown typed at the start of a line or around words becomes the matching format as you type.
    function blockOf(node) {
        for (let n = node.nodeType === 1 ? node : node.parentElement; n && n !== element; n = n.parentElement)
            if (/^(?:P|DIV|LI|BLOCKQUOTE|PRE)$/.test(n.tagName)) return n;
        return element;
    }
    function select(target) {
        const s = win.getSelection();
        s.removeAllRanges();
        s.addRange(target);
    }
    function around(s) {
        const block = blockOf(s.anchorNode),
            before = doc.createRange(),
            after = doc.createRange();
        before.selectNodeContents(block);
        before.setEnd(s.anchorNode, s.anchorOffset);
        after.selectNodeContents(block);
        after.setStart(s.anchorNode, s.anchorOffset);
        return { block, before, head: textOf(before.cloneContents()), tail: textOf(after.cloneContents()) };
    }
    function inlineShortcut(s) {
        const node = s.anchorNode,
            before = node.nodeValue.slice(0, s.anchorOffset);
        for (const [pattern, tag] of INLINE_SHORTCUTS) {
            const match = before.match(pattern);
            if (!match || (tag === 'a' && !/^(?:https?:\/\/|mailto:|siyuan:\/\/blocks\/|#)/i.test(match[3]))) continue;
            const target = doc.createRange();
            target.setStart(node, match.index + match[1].length);
            target.setEnd(node, s.anchorOffset);
            select(target);
            doc.execCommand(
                'insertHTML',
                false,
                '<' +
                    tag +
                    (tag === 'a' ? ' href="' + escapeHTML(match[3]) + '"' : '') +
                    '>' +
                    escapeHTML(match[2]) +
                    '</' +
                    tag +
                    '>\u200b'
            );
            return true;
        }
        return false;
    }
    function blockShortcut(s) {
        const { block, before, head } = around(s),
            match = head.match(/^(?:([-*+])|(\d+)[.)]|(>))[ \u00a0]$/);
        if (
            !match ||
            block.closest('li,blockquote,pre') ||
            before.cloneContents().querySelector('img,[data-qm-native]')
        )
            return false;
        select(before);
        doc.execCommand('delete');
        if (match[3]) doc.execCommand('formatBlock', false, 'blockquote');
        else {
            doc.execCommand(match[1] ? 'insertUnorderedList' : 'insertOrderedList');
            const list = blockOf(win.getSelection().anchorNode).closest('ol');
            if (list && match[2] !== '1') list.setAttribute('start', String(Number(match[2])));
        }
        return true;
    }
    element.addEventListener('input', event => {
        if (composing || event.isComposing || event.inputType !== 'insertText') return;
        const s = selection();
        if (
            !s?.isCollapsed ||
            s.anchorNode.nodeType !== 3 ||
            s.anchorNode.parentElement.closest('code,pre,a,[data-type="tag"]')
        )
            return;
        if (/^[ \u00a0]$/.test(event.data) ? blockShortcut(s) : /[*`)]$/.test(event.data || '') && inlineShortcut(s))
            changed();
    });
    element.addEventListener('beforeinput', event => {
        if (event.inputType !== 'insertParagraph' || composing) return;
        const s = selection();
        if (!s?.isCollapsed) return;
        const { block, before, head, tail } = around(s);
        if (block.tagName === 'PRE') {
            event.preventDefault();
            if (!tail.trim() && head.endsWith('\n\n')) {
                doc.execCommand('delete');
                doc.execCommand('delete');
                const paragraph = doc.createElement('p');
                paragraph.append(doc.createElement('br'));
                block.after(paragraph);
                const target = doc.createRange();
                target.setStart(paragraph, 0);
                select(target);
            } else doc.execCommand('insertText', false, '\n');
            changed();
            return;
        }
        const fence = head.match(/^```([\w-]*)$/);
        if (!fence || tail.trim() || block.closest('li,blockquote')) return;
        event.preventDefault();
        select(before);
        doc.execCommand('delete');
        doc.execCommand('formatBlock', false, 'pre');
        const pre = blockOf(win.getSelection().anchorNode);
        if (pre.tagName === 'PRE' && fence[1]) pre.dataset.language = fence[1];
        changed();
    });
    element.addEventListener('keydown', event => {
        if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey || composing || event.isComposing)
            return;
        const s = selection();
        if (!s || !blockOf(s.anchorNode).closest('li')) return;
        event.preventDefault();
        doc.execCommand(event.shiftKey ? 'outdent' : 'indent');
        changed();
    });
    return {
        load,
        value,
        isEmpty,
        command,
        captureCaret() {
            return (selection()?.getRangeAt(0) || range)?.cloneRange() || null;
        },
        restoreCaret(saved) {
            element.focus();
            const valid = saved && element.contains(saved.startContainer) && element.contains(saved.endContainer);
            range = valid ? saved.cloneRange() : doc.createRange();
            if (!valid) {
                range.selectNodeContents(element);
                range.collapse(false);
            }
            const selected = win.getSelection();
            selected.removeAllRanges();
            selected.addRange(range);
            return Boolean(valid);
        },
        completeReference(id, label) {
            const current = token('@');
            if (!current) return false;
            range = current.range;
            select(range);
            this.insertReference(id, label);
            return true;
        },
        insertReference(id, label = '') {
            if (!blockId.test(id)) throw new Error('InvalidBlockId');
            const source =
                '((' +
                id +
                (label ? " '" + String(label).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'" : '') +
                '))';
            insertHTML(nativeHTML(source) + '<p><br></p>');
        },
        insertAudio(path, { pending = true, id } = {}) {
            if (!/^assets\/[^\s<>"']+$/.test(path) || (id && !blockId.test(id))) throw new Error('InvalidAudioPath');
            const existing = new Set(this.audioSegments().map(audio => audio.key));
            const attrs = [id ? 'id="' + id + '"' : '', pending ? 'custom-qingmo-transcribe="pending"' : '']
                .filter(Boolean)
                .join(' ');
            insertHTML(
                nativeHTML(
                    '<audio controls="controls" src="' +
                        escapeHTML(path) +
                        '"></audio>' +
                        (attrs ? '\n{: ' + attrs + '}' : '')
                ) + '<p><br></p>'
            );
            return this.audioSegments().find(audio => !existing.has(audio.key));
        },
        removeAudio(key) {
            const node = Array.from(element.querySelectorAll('[data-qm-audio]')).find(
                node => node.dataset.qmKey === key
            );
            if (!node) return false;
            transcriptTargets.get(node)?.remove();
            node.remove();
            changed();
            return true;
        },
        audioSegments() {
            return Array.from(element.querySelectorAll('[data-qm-audio]')).map(node => ({
                key: node.dataset.qmKey,
                path: node.dataset.qmAudio,
                transcript: transcriptTargets.get(node)?.textContent.replace(/[\u200b\u2060]/g, '') || '',
                id: decodeURIComponent(node.dataset.qmNative).match(/(?:^|\s)id="(\d{14}-[a-z0-9]{7})"/)?.[1],
                pending: /custom-qingmo-transcribe="pending"/.test(decodeURIComponent(node.dataset.qmNative))
            }));
        },
        applyTranscription(key, text, { copyToBody = true } = {}) {
            const node = Array.from(element.querySelectorAll('[data-qm-audio]')).find(
                node => node.dataset.qmKey === key
            );
            if (!node) return false;
            // Reuse only explicitly associated text; leave unassociated legacy paragraphs intact.
            const previous = transcriptTargets.get(node);
            const paragraph = previous && node.nextElementSibling === previous ? previous : doc.createElement('p');
            paragraph.textContent = text;
            node.after(paragraph);
            protectTranscript(node, paragraph);
            node.dataset.qmNative = encodeURIComponent(
                decodeURIComponent(node.dataset.qmNative)
                    .replace(/\s*custom-qingmo-transcribe="pending"/g, '')
                    .replace(/\s*custom-qingmo-transcript="next"/g, '')
                    .replace(
                        /(<\/audio>)([\s\S]*)$/,
                        (_, end, attrs) =>
                            end +
                            (attrs.trim()
                                ? attrs.replace(/}$/, ' custom-qingmo-transcript="next"}')
                                : '\n{: custom-qingmo-transcript="next"}')
                    )
                    .replace(/\n\{:\s*\}/g, '')
            );
            initializeAudioBody(node, copyToBody);
            changed();
            return true;
        },
        highlightToken() {
            const current = token();
            if (win.CSS?.highlights && win.Highlight) {
                if (current) win.CSS.highlights.set('qm-tag-input', new win.Highlight(current.range));
                else win.CSS.highlights.delete('qm-tag-input');
            }
        },
        active,
        token,
        completeTag,
        insert(text) {
            restore();
            doc.execCommand('insertText', false, text);
            changed();
        },
        get composing() {
            return composing;
        },
        canEdit(markdown, dom) {
            let unsafe = false;
            const math = dom === undefined || /inline-math|NodeMathBlock/.test(dom);
            const plain = nativeParts(markdown, source => (nativeHTML(source) ? '' : source));
            transformProse(plain, part => {
                const text = part.replace(/\\[\\$]/g, '');
                if (
                    /\{:\s|\{\{\{|\(\(\d{14}-|!\[.*\]\(.*\s+"|\]\([^\n]*\s+"/.test(text) ||
                    (math && /\$[^$\n]+\$/.test(text))
                )
                    unsafe = true;
                return part;
            });
            if (unsafe) return false;
            const template = doc.createElement('template');
            template.innerHTML = renderMarkdown ? renderMarkdown(plain) : escapeHTML(plain);
            const supported = new Set(
                'P DIV BR STRONG B EM I U MARK S DEL UL OL LI BLOCKQUOTE PRE CODE A IMG SPAN AUDIO'.split(' ')
            );
            return Array.from(template.content.querySelectorAll('*')).every(
                node =>
                    supported.has(node.tagName) &&
                    (!node.dataset.type ||
                        node.dataset.type
                            .split(' ')
                            .every(type => ['tag', 'strong', 'em', 'u', 'mark', 's'].includes(type)))
            );
        },
        destroy() {
            win.CSS?.highlights?.delete('qm-tag-input');
            doc.removeEventListener('selectionchange', remember);
        }
    };
}
export { createEditor };
