const DEFAULT_SETTINGS = {
    notebook: '',
    rootPath: '/轻墨',
    openOnStartup: false,
    collapseLongMemos: true,
    reviewCount: 5,
    favoriteTags: [],
    reviewScope: { tag: '', start: '', end: '' },
    tencentSecretId: '',
    tencentSecretKey: '',
    transcriptionRetryHintSeen: false
};
// 收录开关标签：正文或文档标签精确等于它时收入轻墨（PRD 6.1）。
const COLLECT_TAG = '轻墨';
const COLLECT_CONTAINERS = { i: 'NodeListItem', b: 'NodeBlockquote', s: 'NodeSuperBlock' };
const COLLECT_BLOCK_TYPES = { p: 'NodeParagraph', h: 'NodeHeading', d: 'NodeDocument', ...COLLECT_CONTAINERS };
// The body and the recording transcript are separate native paragraphs. Consumers
// select one source without editing the stored note or comparing strings for deduplication.
export function memoContentDOM(dom, doc) {
    const template = doc.createElement('template');
    template.innerHTML = dom || '';
    template.content
        .querySelectorAll('script,style,.protyle-attr,.protyle-icons,.protyle-action')
        .forEach(node => node.remove());
    const transcripts = [...template.content.querySelectorAll('[custom-qingmo-transcript="next"]')]
        .map(node => node.nextElementSibling)
        .filter(node => node?.getAttribute('data-type') === 'NodeParagraph');
    const body = template.content.cloneNode(true);
    for (const audio of body.querySelectorAll('[custom-qingmo-transcript="next"]'))
        if (audio.nextElementSibling?.getAttribute('data-type') === 'NodeParagraph') audio.nextElementSibling.remove();
    body.querySelectorAll(
        'audio,video,[data-type="NodeAudio"],[data-type="NodeVideo"],[data-type="NodeBlockQueryEmbed"]'
    ).forEach(node => node.remove());
    for (const tag of body.querySelectorAll('[data-type~="tag"]'))
        if (tag.textContent.replace(/[\u200b\u2060]/g, '').replace(/^#|#$/g, '') === COLLECT_TAG) tag.remove();
    if (body.textContent.replace(/[\u200b\u2060]/g, '').trim()) for (const node of transcripts) node.remove();
    template.content
        .querySelectorAll(
            'img,audio,video,[data-type="NodeAudio"],[data-type="NodeVideo"],[data-type="NodeBlockQueryEmbed"]'
        )
        .forEach(node => node.remove());
    return template.content;
}

export function memoContentText(dom, doc, searchable = false) {
    const content = memoContentDOM(dom, doc);
    if (searchable)
        for (const tag of content.querySelectorAll('[data-type~="tag"]'))
            tag.textContent = '#' + tag.textContent.replace(/^#|#$/g, '') + '#';
    for (const node of content.querySelectorAll('br,[data-type="NodeParagraph"],p,li'))
        node.append(doc.createTextNode('\n'));
    return content.textContent.replace(/[\u200b\u2060]/g, '').trim();
}

// ECMAScript whitespace used by countText; SQLite length counts Unicode code points.
const TEXT_WHITESPACE = [
    9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233,
    8239, 8287, 12288, 65279
];
const textLengthSQL = expression =>
    `length(${TEXT_WHITESPACE.reduce((sql, code) => `replace(${sql},char(${code}),'')`, expression)})`;
const COLLECT_TOKEN = '#' + COLLECT_TAG + '#';
const literal = value => "'" + String(value).replace(/'/g, "''") + "'";
const containerTypesSQL = Object.keys(COLLECT_CONTAINERS).map(literal).join(',');

function collectionTagNodes(element) {
    return Array.from(element.querySelectorAll('[data-type~="tag"]')).filter(
        tag => tag.textContent.replace(/^[\u2060\u200b#]+|[\u2060\u200b#]+$/g, '') === COLLECT_TAG
    );
}
function collectionTagOwner(tag) {
    const owner = tag.closest('[data-node-id]');
    const parent = owner?.parentElement?.closest('[data-node-id]');
    return owner?.getAttribute('data-type') === 'NodeParagraph' &&
        Object.values(COLLECT_CONTAINERS).includes(parent?.getAttribute('data-type'))
        ? parent
        : owner;
}
function hasCollectionTag(element) {
    return collectionTagNodes(element).some(tag => collectionTagOwner(tag) === element);
}
function canTagBlock(element) {
    return Object.values(COLLECT_BLOCK_TYPES).includes(element?.getAttribute('data-type'));
}
function nativeBlockElement(doc, dom, id) {
    const template = doc.createElement('template');
    template.innerHTML = dom;
    const block = Array.from(template.content.querySelectorAll('[data-node-id]')).find(
        node => node.getAttribute('data-node-id') === id
    );
    if (!block) throw Object.assign(new Error('MEMO_INVALID_DOM'), { code: 'MEMO_INVALID_DOM' });
    return block;
}
const localDay = date =>
    `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
function lastYearToday(date = new Date()) {
    const year = date.getFullYear() - 1,
        month = date.getMonth();
    return localDay(new Date(year, month, Math.min(date.getDate(), new Date(year, month + 1, 0).getDate())));
}
const validImage = value => typeof value === 'string' && /^assets\//.test(value) && !/[\r\n<>]/.test(value);
const unique = values => [...new Set(values)];

// Code fences and inline code retain literal hashes rather than becoming tags.
function transformProse(markdown, transform) {
    let fence = null;
    const output = [];
    for (const [lineIndex, line] of markdown.split('\n').entries()) {
        const marker = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
        if (fence) {
            if (marker && marker[1][0] === fence.character && marker[1].length >= fence.length && !marker[2].trim())
                fence = null;
            output.push(line);
            continue;
        }
        if (marker && (marker[1][0] !== '`' || !marker[2].includes('`'))) {
            fence = { character: marker[1][0], length: marker[1].length };
            output.push(line);
            continue;
        }
        const runs = [...line.matchAll(/`+/g)];
        let cursor = 0;
        let rendered = '';
        let hasCode = false;
        for (let i = 0; i < runs.length; i++) {
            const close = runs.findIndex((run, index) => index > i && run[0].length === runs[i][0].length);
            if (close < 0) continue;
            rendered += transform(line.slice(cursor, runs[i].index), lineIndex, false) || '';
            cursor = runs[close].index + runs[close][0].length;
            rendered += line.slice(runs[i].index, cursor);
            hasCode = true;
            i = close;
        }
        const tail = transform(line.slice(cursor), lineIndex, !hasCode);
        if (!hasCode && tail === null) continue;
        output.push(rendered + (tail || ''));
    }
    return output.join('\n');
}
function normalizeTags(text) {
    return transformProse(String(text), part =>
        part.replace(/(^|\s)#([^\s#]+)(#?)(?=\s|$)/g, (all, before, tag) => before + '#' + tag + '#')
    );
}
function editableMarkdown(markdown, rootId, wholeDocument = false) {
    let text = String(markdown || '');
    // The superblock's own attributes are supplied separately on update.
    const wrapper = text
        .trim()
        .match(/^(?:\{:[^\n]*\}\s*\n)?\{\{\{(?:row|col)\s*\n([\s\S]*)\n\}\}\}(?:\s*\n\{:[^\n]*\})?$/);
    if (wrapper) text = wrapper[1];
    // List item IALs can precede their text. Keep user attributes after removing
    // generated identity fields, and never modify literal code.
    const lines = text.split('\n');
    return transformProse(text, (part, lineIndex) => {
        let previous = lineIndex - 1;
        while (previous >= 0 && !lines[previous].trim()) previous--;
        if (/^\s*<audio\b[^>]*>[\s\S]*<\/audio>\s*$/.test(lines[previous] || '') && /^\s*\{:[^\n]*\}\s*$/.test(part))
            return part;
        const cleaned = part.replace(/\{:\s*([^\n]*?)\}/g, (all, attributes) => {
            const identity = attributes.match(/(?:^|\s)id="(\d{14}-[a-z0-9]{7})"/);
            if (!identity) return all;
            // The selected block's attributes are read and preserved by save(), not edited as prose.
            // Whole documents are read-only previews; child attributes stay in the source document.
            if (wholeDocument || identity[1] === rootId) return '';
            const remaining = attributes.replace(/(?:^|\s)(?:id|updated)="[^"]*"/g, '').trim();
            return remaining ? '{: ' + remaining + '}' : '';
        });
        return part.trim() && !cleaned.trim() ? null : cleaned;
    });
}
function parseMemoMarkdown(markdown) {
    const body = editableMarkdown(markdown);
    const lines = body.split('\n');
    const attachments = new Map();
    transformProse(body, (part, index, wholeLine) => {
        const match = wholeLine && part.match(/^!\[\]\(<?(assets\/[^\s)>]+)>?\)$/);
        if (match && validImage(match[1]) && (index === 0 || !lines[index - 1].trim()))
            attachments.set(index, match[1]);
        return part;
    });
    const images = [];
    let end = lines.length;
    let cursor = end - 1;
    while (cursor >= 0) {
        if (!lines[cursor].trim()) {
            cursor--;
            continue;
        }
        if (!attachments.has(cursor)) break;
        images.unshift(attachments.get(cursor));
        end = cursor;
        cursor--;
    }
    return { text: images.length ? lines.slice(0, end).join('\n').replace(/\n+$/, '') : body, images };
}
function allImagePaths(markdown) {
    const images = [];
    transformProse(markdown, part => {
        for (const match of part.matchAll(/!\[[^\]]*\]\(<?(assets\/[^\s)>]+)>?(?:\s+"[^"]*")?\)/g)) {
            if (validImage(match[1])) images.push(match[1]);
        }
        return part;
    });
    return images;
}

class DraftStore {
    constructor(storage) {
        this.storage = storage;
    }
    load(id = 'new') {
        try {
            const value = JSON.parse(this.storage.getItem('qingmo:draft:' + id));
            if (
                !value ||
                typeof value.text !== 'string' ||
                !Array.isArray(value.images) ||
                !value.images.every(validImage)
            )
                return null;
            return { text: value.text, images: value.images.slice() };
        } catch (_) {
            return null;
        }
    }
    save(id, draft) {
        try {
            if (
                !draft ||
                typeof draft.text !== 'string' ||
                !Array.isArray(draft.images) ||
                !draft.images.every(validImage)
            )
                return false;
            this.storage.setItem(
                'qingmo:draft:' + id,
                JSON.stringify({ text: draft.text, images: draft.images.slice() })
            );
            return true;
        } catch (_) {
            return false;
        }
    }
    remove(id = 'new') {
        try {
            this.storage.removeItem('qingmo:draft:' + id);
            return true;
        } catch (_) {
            return false;
        }
    }
}

const MEMOS = `remark_tree(id) AS (
 SELECT block_id FROM attributes WHERE name='custom-qingmo-remark-for' AND value<>''
 UNION ALL SELECT b.id FROM blocks b JOIN remark_tree r ON b.parent_id=r.id
), all_tags AS (
 SELECT block_id,content AS name FROM spans WHERE instr(' '||type||' ',' tag ')>0
), tagged_docs AS (
 SELECT DISTINCT b.id FROM blocks b JOIN all_tags t ON t.block_id=b.id WHERE b.type='d' AND t.name=${literal(COLLECT_TAG)}
), tag_candidates AS (
 SELECT DISTINCT CASE WHEN b.type='p' AND p.type IN (${containerTypesSQL}) THEN p.id ELSE b.id END AS id
 FROM spans sp JOIN blocks b ON b.id=sp.block_id LEFT JOIN blocks p ON p.id=b.parent_id
 WHERE instr(' '||sp.type||' ',' tag ')>0 AND sp.content=${literal(COLLECT_TAG)} AND b.type<>'d'
), climb(candidate,id,parent_id,depth) AS (
 SELECT t.id,b.id,b.parent_id,0 FROM tag_candidates t JOIN blocks b ON b.id=t.id
 UNION ALL SELECT c.candidate,p.id,p.parent_id,c.depth+1 FROM climb c JOIN blocks p ON p.id=c.parent_id
 WHERE p.type NOT IN ('d','h')
), tagged AS (
 SELECT DISTINCT (SELECT c.id FROM climb c JOIN tag_candidates outer_tag ON outer_tag.id=c.id
   WHERE c.candidate=t.id ORDER BY c.depth DESC LIMIT 1) AS id
 FROM tag_candidates t
), memos AS (
 SELECT b.id,b.created,b.type,b.root_id FROM blocks b WHERE b.id IN (SELECT id FROM tagged UNION SELECT id FROM tagged_docs)
 AND b.id NOT IN (SELECT id FROM remark_tree)
 AND (b.type='d' OR b.root_id NOT IN (SELECT id FROM tagged_docs))
)`;
const TREE = `WITH RECURSIVE ${MEMOS}, descendants(memo_id,id,whole_doc) AS (
 SELECT id,id,type='d' FROM memos UNION ALL SELECT d.memo_id,b.id,d.whole_doc FROM blocks b JOIN descendants d ON b.parent_id=d.id JOIN blocks current ON current.id=d.id
 WHERE b.id NOT IN (SELECT id FROM remark_tree) AND (d.whole_doc OR (b.type<>'h' AND current.type<>'h'))
)`;
const descendant = condition =>
    `EXISTS (SELECT 1 FROM descendants d JOIN blocks c ON c.id=d.id WHERE d.memo_id=m.id AND (${condition}))`;
function dailyOrder(ids, day) {
    let seed = 2166136261;
    for (const char of String(day)) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
    const result = ids.slice().sort();
    for (let i = result.length - 1; i > 0; i--) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        const j = (seed >>> 0) % (i + 1);
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}
function normalizeRootPath(value) {
    if (typeof value !== 'string') throw Object.assign(new Error('ROOT_PATH_INVALID'), { code: 'ROOT_PATH_INVALID' });
    const name = value.trim().replace(/^\//, '');
    if (!name || name === '.' || name === '..' || /[/\\{}\x00-\x1f\x7f]/.test(name))
        throw Object.assign(new Error('ROOT_PATH_INVALID'), { code: 'ROOT_PATH_INVALID' });
    return '/' + name;
}

async function createDocument(request, { notebook, path, markdown }) {
    const parts = path.split('/').filter(Boolean);
    for (let depth = 1; depth < parts.length; depth++) {
        const parentPath = '/' + parts.slice(0, depth).join('/');
        const ids = await request('/api/filetree/getIDsByHPath', { notebook, path: parentPath });
        if (!ids.length) {
            await request('/api/filetree/createDocWithMd', { notebook, path: parentPath, markdown: '' });
            // SiYuan 3.8.9 resolves children through metadata that is queued after document creation.
            await request('/api/sqlite/flushTransaction', {});
        }
    }
    const id = await request('/api/filetree/createDocWithMd', { notebook, path, markdown });
    await request('/api/sqlite/flushTransaction', {});
    return id;
}

class MemoRepository {
    constructor(request, doc = globalThis.document) {
        this.request = request;
        this.doc = doc;
        this.history = null;
        this.contentProjections = new Map();
    }
    async sql(stmt) {
        // Native writes queue transactions and indexing separately from API success.
        await this.request('/api/sqlite/flushTransaction', {});
        return this.request('/api/query/sql', { stmt });
    }
    async readBlocks(ids) {
        if (!Array.isArray(ids) || ids.some(id => !/^\d{14}-[a-z0-9]{7}$/.test(id)))
            throw Object.assign(new Error('MEMO_INVALID'), { code: 'MEMO_INVALID' });
        if (!ids.length) return [];
        const rows = await this.sql(`SELECT id,type FROM blocks WHERE id IN (${unique(ids).map(literal).join(',')})`);
        return Promise.all(
            rows.map(async row => {
                const body = await this.nativeBody(row.id, row.type === 'd');
                return {
                    id: row.id,
                    content: body.dom.includes('custom-qingmo-transcript="next"')
                        ? memoContentText(body.dom, this.doc)
                        : parseMemoMarkdown(body.markdown).text
                };
            })
        );
    }
    async getNotebooks() {
        const data = await this.request('/api/notebook/lsNotebooks', {});
        return (data.notebooks || []).filter(item => !item.closed).map(({ id, name }) => ({ id, name }));
    }
    async get(id) {
        const rows = await this
            .sql(`${TREE} SELECT m.id,m.created,m.type,m.root_id,(SELECT owned.hash FROM blocks owned WHERE owned.id=m.id) AS hash,r.content AS source,day.value AS qingmoDay,added.value AS added,marker.value AS marker,pinned.value AS pinned,
      (SELECT json_group_array(DISTINCT t.name) FROM descendants d JOIN all_tags t ON t.block_id=d.id WHERE d.memo_id=m.id) AS tagsJSON
      FROM memos m JOIN blocks r ON r.id=m.root_id
      LEFT JOIN attributes day ON day.block_id=r.id AND day.name='custom-qingmo-day'
      LEFT JOIN attributes added ON added.block_id=m.id AND added.name='custom-qingmo-added'
      LEFT JOIN attributes marker ON marker.block_id=m.id AND marker.name='custom-qingmo-memo'
      LEFT JOIN attributes pinned ON pinned.block_id=m.id AND pinned.name='custom-qingmo-pinned'
      WHERE m.id=${literal(id)} LIMIT 1`);
        if (!rows.length) return null;
        return this.hydrate(rows[0]);
    }
    async nativeBody(id, wholeDocument = false) {
        const [result, native] = await Promise.all([
            this.request('/api/block/getBlockKramdown', { id }),
            this.request('/api/block/getBlockDOM', { id })
        ]);
        if (typeof native.dom !== 'string') throw new Error('MEMO_INVALID_DOM');
        let sourceMarkdown = result.kramdown,
            sourceDOM = native.dom;
        if (wholeDocument && sourceDOM.includes('custom-qingmo-remark-for=')) {
            const template = this.doc.createElement('template');
            template.innerHTML = sourceDOM;
            for (const remark of template.content.querySelectorAll('[custom-qingmo-remark-for]')) {
                const { kramdown } = await this.request('/api/block/getBlockKramdown', {
                    id: remark.getAttribute('data-node-id')
                });
                sourceMarkdown = sourceMarkdown.replace(kramdown.trim(), '');
                remark.remove();
            }
            sourceDOM = template.innerHTML;
        }
        const markdown = editableMarkdown(sourceMarkdown, id, wholeDocument);
        return { markdown, dom: sourceDOM };
    }
    projectContent(row, dom) {
        const text = memoContentText(dom, this.doc);
        const projection = {
            hash: row.hash,
            text,
            searchable: memoContentText(dom, this.doc, true),
            words: Array.from(text.replace(/\s/gu, '')).length
        };
        if (row.hash) this.contentProjections.set(row.id, projection);
        return projection;
    }
    async contentProjection(row) {
        const cached = this.contentProjections.get(row.id);
        if (row.hash && cached?.hash === row.hash) return cached;
        const body = await this.nativeBody(row.id, row.type === 'd');
        return this.projectContent(row, body.dom);
    }
    async hydrate(row) {
        const { markdown, dom } = await this.nativeBody(row.id, row.type === 'd');
        const parsed = parseMemoMarkdown(markdown);
        const projection = dom.includes('custom-qingmo-transcript="next"') ? this.projectContent(row, dom) : null;
        return {
            ...row,
            pinned: row.pinned === '1',
            pendingAudio:
                /<div\b(?=[^>]*\bdata-type="NodeAudio")(?=[^>]*\bcustom-qingmo-transcribe="pending")[^>]*>/.test(dom),
            markdown,
            dom,
            content: projection?.text ?? parsed.text,
            tags: JSON.parse(row.tagsJSON || '[]'),
            images: allImagePaths(markdown),
            external: row.type !== 's' || row.added === '1' || row.marker !== '1'
        };
    }
    async list({
        id = '',
        keyword = '',
        tag = '',
        kind = 'all',
        day = '',
        source = 'all',
        order = 'newest',
        offset = 0,
        metadataOnly = false
    } = {}) {
        const where = [];
        if (id) where.push(`m.id=${literal(id)}`);
        if (keyword) where.push(descendant(`instr(lower(c.content),lower(${literal(keyword)}))>0`));
        if (tag)
            where.push(
                descendant(
                    `EXISTS (SELECT 1 FROM all_tags t WHERE t.block_id=c.id AND (t.name=${literal(tag)} OR instr(t.name,${literal(tag + '/')})=1))`
                )
            );
        if (kind === 'audio') where.push(descendant("c.type='audio'"));
        if (kind === 'image')
            where.push(descendant(`EXISTS (SELECT 1 FROM spans sp WHERE sp.block_id=c.id AND sp.type='img')`));
        if (kind === 'link')
            where.push(
                descendant(
                    `EXISTS (SELECT 1 FROM spans sp WHERE sp.block_id=c.id AND (sp.type='a' OR instr(' '||sp.type||' ',' a ')>0))`
                )
            );
        if (kind === 'untagged')
            where.push(
                `NOT ${descendant(`EXISTS (SELECT 1 FROM all_tags t WHERE t.block_id=c.id AND t.name<>${literal(COLLECT_TAG)})`)}`
            );
        if (day) {
            if (!/^\d{8}$/.test(day)) throw Object.assign(new Error('INVALID_DAY'), { code: 'INVALID_DAY' });
            where.push(`substr(m.created,1,8)=${literal(day)}`);
        }
        const external = "(m.type<>'s' OR COALESCE(added.value,'')='1' OR COALESCE(marker.value,'')<>'1')";
        if (source === 'external') where.push(external);
        if (source === 'native') where.push(`NOT ${external}`);
        const direction = order === 'oldest' ? 'ASC' : 'DESC';
        const start = Number.isSafeInteger(offset) && offset >= 0 ? offset : 0;
        const matches = [],
            loaded = new Map();
        let scan = keyword ? 0 : start,
            skipped = 0;
        while (true) {
            const rows = await this
                .sql(`${TREE} SELECT m.id,m.created,m.type,m.root_id,(SELECT owned.hash FROM blocks owned WHERE owned.id=m.id) AS hash,r.content AS source,day.value AS qingmoDay,added.value AS added,marker.value AS marker,pinned.value AS pinned,
      (SELECT json_group_array(DISTINCT t.name) FROM descendants d JOIN all_tags t ON t.block_id=d.id WHERE d.memo_id=m.id) AS tagsJSON
      FROM memos m JOIN blocks r ON r.id=m.root_id
      LEFT JOIN attributes day ON day.block_id=r.id AND day.name='custom-qingmo-day'
      LEFT JOIN attributes added ON added.block_id=m.id AND added.name='custom-qingmo-added'
      LEFT JOIN attributes marker ON marker.block_id=m.id AND marker.name='custom-qingmo-memo'
      LEFT JOIN attributes pinned ON pinned.block_id=m.id AND pinned.name='custom-qingmo-pinned'
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY CASE WHEN pinned.value='1' THEN 0 ELSE 1 END,m.created ${direction},m.id ${direction} LIMIT 21 OFFSET ${scan}`);
            for (const row of rows) {
                if (keyword) {
                    let projection = this.contentProjections.get(row.id);
                    if (!row.hash || projection?.hash !== row.hash) {
                        const memo = await this.hydrate(row);
                        loaded.set(row.id, memo);
                        projection = this.contentProjections.get(row.id) || this.projectContent(row, memo.dom);
                    }
                    if (!projection.searchable.toLowerCase().includes(keyword.toLowerCase())) continue;
                    if (skipped++ < start) continue;
                }
                matches.push(row);
                if (matches.length === 21) break;
            }
            if (!keyword || matches.length === 21 || rows.length < 21) break;
            scan += rows.length;
        }
        const items = metadataOnly
            ? matches.slice(0, 20)
            : await Promise.all(matches.slice(0, 20).map(row => loaded.get(row.id) || this.hydrate(row)));
        return { items, hasMore: matches.length > 20 };
    }

    async referenceCounts(memos) {
        if (!memos.length) return {};
        // Matches SiYuan 3.8.7 fillBlockRefCount / QueryRefCountInBox: count
        // reference occurrences of this block, without rolling up its children.
        const rows = await this.request('/api/query/sql', {
            stmt: `SELECT def_block_id,COUNT(*) AS count FROM refs WHERE def_block_id IN (${memos.map(memo => literal(memo.id)).join(',')}) GROUP BY def_block_id`
        });
        return Object.fromEntries(rows.map(row => [row.def_block_id, row.count]));
    }
    async backlinkDefinitions(id) {
        return this.request('/api/block/getRefIDs', { id, notebook: '' });
    }
    async referenceSummaries(memos) {
        if (!memos.length) return {};
        const ids = memos.map(memo => literal(memo.id)).join(',');
        const rows = await this.sql(`WITH RECURSIVE
            members(owner,id) AS (
                SELECT id,id FROM blocks WHERE id IN (${ids})
                UNION ALL SELECT m.owner,b.id FROM blocks b JOIN members m ON b.parent_id=m.id
            ), relations AS (
                SELECT m.owner AS memoId,r.block_id AS sourceId,r.def_block_id AS targetId,
                       r.def_block_id=m.owner AS incoming
                FROM members m JOIN refs r ON r.block_id=m.id OR (m.id=m.owner AND r.def_block_id=m.owner)
            ), excerpts(owner,id) AS (
                SELECT sourceId,sourceId FROM relations UNION SELECT targetId,targetId FROM relations
                UNION ALL SELECT e.owner,b.id FROM blocks b JOIN excerpts e ON b.parent_id=e.id
            )
            SELECT r.*,b.created AS sourceCreated,d.created AS targetCreated,
                (SELECT group_concat(c.content,' ') FROM excerpts e JOIN blocks c ON c.id=e.id
                 WHERE e.owner=r.sourceId AND NOT EXISTS (SELECT 1 FROM blocks child WHERE child.parent_id=c.id)) AS sourceContent,
                (SELECT group_concat(c.content,' ') FROM excerpts e JOIN blocks c ON c.id=e.id
                 WHERE e.owner=r.targetId AND NOT EXISTS (SELECT 1 FROM blocks child WHERE child.parent_id=c.id)) AS targetContent
            FROM relations r JOIN blocks b ON b.id=r.sourceId JOIN blocks d ON d.id=r.targetId
            ORDER BY b.created,r.sourceId`);
        return Object.fromEntries(
            memos.map(memo => [
                memo.id,
                rows
                    .filter(row => row.memoId === memo.id)
                    .map(row => ({
                        id: row.incoming ? row.sourceId : row.targetId,
                        created: row.incoming ? row.sourceCreated : row.targetCreated,
                        content: row.incoming ? row.sourceContent : row.targetContent,
                        incoming: Boolean(row.incoming)
                    }))
                    .filter(
                        (row, index, all) =>
                            all.findIndex(other => other.id === row.id && other.incoming === row.incoming) === index
                    )
            ])
        );
    }

    async referenceCandidates(keyword = '', exclude = '') {
        const [local, native] = await Promise.all([
            this.list({ keyword, order: 'newest' }),
            this.request('/api/search/searchRefBlock', { id: exclude, rootID: '', k: keyword, beforeLen: 0 })
        ]);
        const blocks = native.blocks || [];
        const ownership = blocks.length
            ? await this.sql(
                  `${TREE} SELECT d.id,d.memo_id,m.created,(SELECT group_concat(c.content, char(10)) FROM descendants leaf JOIN blocks c ON c.id=leaf.id WHERE leaf.memo_id=d.memo_id AND NOT EXISTS (SELECT 1 FROM blocks child WHERE child.parent_id=c.id)) AS excerpt FROM descendants d JOIN memos m ON m.id=d.memo_id WHERE d.id IN (${blocks.map(b => literal(b.id)).join(',')})`
              )
            : [];
        const owners = new Map(ownership.map(row => [row.id, row]));
        const items = local.items
            .filter(memo => memo.id !== exclude)
            .slice(0, 5)
            .map(memo => ({
                id: memo.id,
                label: parseMemoMarkdown(memo.markdown).text.slice(0, 60),
                dom: memo.dom,
                created: memo.created,
                local: true
            }));
        const seen = new Set(items.map(item => item.id));
        for (const block of blocks) {
            const owner = owners.get(block.id);
            const id = owner?.memo_id || block.id;
            if (id === exclude || seen.has(id)) continue;
            seen.add(id);
            if (owner) {
                items.push({ id, label: (owner.excerpt || '').slice(0, 60), created: owner.created, local: true });
            } else
                items.push({
                    id,
                    label: block.refText || block.content.replace(/<[^>]*>/g, ''),
                    path: block.hPath,
                    local: false
                });
        }
        return [...items.filter(item => item.local).slice(0, 5), ...items.filter(item => !item.local)];
    }
    async setPinned(id, pinned) {
        if (!(await this.get(id))) throw Object.assign(new Error('MEMO_NOT_FOUND'), { code: 'MEMO_NOT_FOUND' });
        await this.request('/api/attr/setBlockAttrs', { id, attrs: { 'custom-qingmo-pinned': pinned ? '1' : '' } });
        const attrs = await this.request('/api/attr/getBlockAttrs', { id });
        if ((attrs['custom-qingmo-pinned'] === '1') !== Boolean(pinned))
            throw Object.assign(new Error('PIN_SAVE_FAILED'), { code: 'PIN_SAVE_FAILED' });
        return { id, pinned: Boolean(pinned) };
    }
    async rangeIds(scope = {}) {
        const { tag, start, end } = normalizeScope(scope),
            where = [];
        if (tag)
            where.push(
                descendant(
                    `EXISTS (SELECT 1 FROM all_tags t WHERE t.block_id=c.id AND (t.name=${literal(tag)} OR instr(t.name,${literal(tag + '/')})=1))`
                )
            );
        if (start) where.push(`substr(m.created,1,8)>=${literal(start)}`);
        if (end) where.push(`substr(m.created,1,8)<=${literal(end)}`);
        const ids = [];
        for (let offset = 0; ; offset += 512) {
            const rows = await this.sql(
                `${TREE} SELECT m.id FROM memos m ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.created DESC,m.id DESC LIMIT 512 OFFSET ${offset}`
            );
            ids.push(...rows.map(row => row.id));
            if (rows.length < 512) break;
        }
        return ids;
    }
    async allIds() {
        const ids = [];
        for (let offset = 0; ; offset += 512) {
            const rows = await this.sql(
                `WITH RECURSIVE ${MEMOS} SELECT id FROM memos ORDER BY id LIMIT 512 OFFSET ${offset}`
            );
            ids.push(...rows.map(row => row.id));
            if (rows.length < 512) break;
        }
        return ids;
    }
    async addTarget(id) {
        const rows = await this.sql(`WITH RECURSIVE ${MEMOS}, target AS (
      SELECT CASE WHEN b.type='p' AND p.type IN (${containerTypesSQL}) THEN p.id ELSE b.id END AS id
      FROM blocks b LEFT JOIN blocks p ON p.id=b.parent_id WHERE b.id=${literal(id)}
    ), parents(id,parent_id,type) AS (
      SELECT x.id,x.parent_id,x.type FROM blocks x JOIN target t ON x.id=t.id
      UNION ALL SELECT p.id,p.parent_id,p.type FROM parents x JOIN blocks p ON p.id=x.parent_id WHERE p.type NOT IN ('d','h')
    ) SELECT b.id,b.type FROM blocks b JOIN target t ON b.id=t.id
      WHERE b.type IN (${Object.keys(COLLECT_BLOCK_TYPES).map(literal).join(',')})
      AND b.root_id NOT IN (SELECT id FROM tagged_docs)
      AND NOT EXISTS (SELECT 1 FROM parents x JOIN memos m ON m.id=x.id) LIMIT 1`);
        return rows[0] || null;
    }
    async canAdd(id) {
        return Boolean(await this.addTarget(id));
    }
    async add(id) {
        const target = await this.addTarget(id);
        if (!target) throw Object.assign(new Error('MEMO_NOT_ADDABLE'), { code: 'MEMO_NOT_ADDABLE' });
        id = target.id;
        if (target.type === 'd') {
            const attrs = await this.request('/api/attr/getBlockAttrs', { id });
            const tags = String(attrs.tags || '')
                .split(',')
                .filter(Boolean);
            if (!tags.some(tag => tag.trim() === COLLECT_TAG)) tags.push(COLLECT_TAG);
            await this.request('/api/attr/setBlockAttrs', { id, attrs: { tags: tags.join(',') } });
        } else if (Object.hasOwn(COLLECT_CONTAINERS, target.type)) {
            // Insert only the new child; existing child IDs, layouts and attributes stay with SiYuan.
            await this.request('/api/block/appendBlock', { parentID: id, dataType: 'markdown', data: COLLECT_TOKEN });
        } else {
            const { dom } = await this.request('/api/block/getBlockDOM', { id });
            const block = nativeBlockElement(this.doc, dom, id);
            const editable = Array.from(block.querySelectorAll('[contenteditable="true"]')).find(
                element => element.closest('[data-node-id]') === block
            );
            if (!editable) throw Object.assign(new Error('MEMO_INVALID_DOM'), { code: 'MEMO_INVALID_DOM' });
            const tag = this.doc.createElement('span');
            tag.setAttribute('data-type', 'tag');
            tag.textContent = COLLECT_TAG;
            editable.append(this.doc.createTextNode(' '), tag);
            await this.request('/api/block/updateBlock', { id, dataType: 'dom', data: block.outerHTML });
        }
        return { id };
    }
    async remove(id) {
        const memo = await this.get(id);
        if (!memo) throw Object.assign(new Error('MEMO_NOT_FOUND'), { code: 'MEMO_NOT_FOUND' });
        const attrs = await this.request('/api/attr/getBlockAttrs', { id });
        if (memo.type === 'd') {
            const tags = String(attrs.tags || '')
                .split(',')
                .filter(value => value.trim() !== COLLECT_TAG)
                .join(',');
            await this.request('/api/attr/setBlockAttrs', { id, attrs: { tags } });
            return { id };
        }
        const leaves = await this.sql(
            `WITH RECURSIVE nodes(id) AS (SELECT ${literal(id)} UNION ALL SELECT b.id FROM blocks b JOIN nodes n ON b.parent_id=n.id JOIN blocks current ON current.id=n.id WHERE b.type<>'h' AND current.type<>'h') SELECT DISTINCT n.id FROM nodes n JOIN spans sp ON sp.block_id=n.id WHERE instr(' '||sp.type||' ',' tag ')>0 AND sp.content=${literal(COLLECT_TAG)}`
        );
        for (const row of leaves) {
            const { dom } = await this.request('/api/block/getBlockDOM', { id: row.id });
            const block = nativeBlockElement(this.doc, dom, row.id);
            for (const tag of collectionTagNodes(block)) {
                const types = tag
                    .getAttribute('data-type')
                    .split(' ')
                    .filter(type => type !== 'tag');
                // A combined tag/link retains its link text and target when the tag mark is removed.
                if (types.includes('a')) tag.setAttribute('data-type', types.join(' '));
                else tag.remove();
            }
            await this.request('/api/block/updateBlock', { id: row.id, dataType: 'dom', data: block.outerHTML });
        }
        return { id };
    }
    async periodStats({ year = new Date().getFullYear(), month = null } = {}) {
        if (
            !Number.isInteger(year) ||
            year < 1 ||
            year > 9999 ||
            (month !== null && (!Number.isInteger(month) || month < 1 || month > 12))
        )
            throw new Error('INVALID_PERIOD');
        const prefix = String(year).padStart(4, '0') + (month === null ? '' : String(month).padStart(2, '0'));
        const contentLength = textLengthSQL("COALESCE(b.content,'')");
        // Native content includes each image's alt, destination and title. Remove
        // their lengths using the image spans, rather than removing matching prose.
        const imageText = `COALESCE(sp.content,'') || replace(replace(replace(substr(sp.markdown,instr(sp.markdown,'](')+2,length(sp.markdown)-instr(sp.markdown,'](')-2),'"',''),'<',''),'>','')`;
        const imageLength = textLengthSQL(imageText);
        const rows = await this.sql(`${TREE}, span_words AS (
            SELECT sp.block_id,SUM(CASE WHEN sp.type='img' THEN ${imageLength} WHEN instr(' '||sp.type||' ',' tag ')>0 THEN 2 ELSE 0 END) AS excluded
            FROM spans sp WHERE sp.type='img' OR instr(' '||sp.type||' ',' tag ')>0 GROUP BY sp.block_id
        ), leaf_words AS (
            SELECT b.id,MAX(0,${contentLength}-COALESCE(sp.excluded,0)) AS words
            FROM blocks b LEFT JOIN span_words sp ON sp.block_id=b.id WHERE b.type NOT IN ('d','audio','video','iframe') AND NOT EXISTS (SELECT 1 FROM blocks child WHERE child.parent_id=b.id)
        ), memo_words AS (
            SELECT m.id,m.type,substr(m.created,1,8) AS day,COALESCE(SUM(w.words),0) AS words,
                EXISTS(SELECT 1 FROM descendants td JOIN attributes ta ON ta.block_id=td.id WHERE td.memo_id=m.id AND ta.name='custom-qingmo-transcript' AND ta.value='next') AS hasTranscript
            FROM memos m LEFT JOIN descendants d ON d.memo_id=m.id LEFT JOIN leaf_words w ON w.id=d.id
            WHERE substr(m.created,1,${prefix.length})=${literal(prefix)} GROUP BY m.id
        ) SELECT * FROM memo_words ORDER BY day,id`);
        const linked = rows.filter(row => row.hasTranscript);
        if (linked.length) {
            const hashes = new Map(
                (
                    await this.sql(
                        `SELECT id,hash FROM blocks WHERE id IN (${linked.map(row => literal(row.id)).join(',')})`
                    )
                ).map(row => [row.id, row.hash])
            );
            for (const row of linked)
                row.words = (await this.contentProjection({ ...row, hash: hashes.get(row.id) })).words;
        }
        const days = new Map();
        for (const row of rows) {
            const day = days.get(row.day) || { date: row.day, count: 0, words: 0 };
            day.count++;
            day.words += row.words;
            days.set(row.day, day);
        }
        const grouped = new Map();
        for (const day of days.values()) {
            const date = month === null ? day.date.slice(0, 6) : day.date;
            const bucket = grouped.get(date) || { date, count: 0, words: 0, days: 0, maxCount: 0, maxWords: 0 };
            bucket.count += day.count;
            bucket.words += day.words;
            bucket.days++;
            bucket.maxCount = Math.max(bucket.maxCount, day.count);
            bucket.maxWords = Math.max(bucket.maxWords, day.words);
            grouped.set(date, bucket);
        }
        const buckets = [...grouped.values()];
        return {
            year,
            month,
            memoCount: buckets.reduce((sum, row) => sum + row.count, 0),
            wordCount: buckets.reduce((sum, row) => sum + row.words, 0),
            recordDays: buckets.reduce((sum, row) => sum + row.days, 0),
            maxCount: Math.max(0, ...buckets.map(row => row.maxCount)),
            maxWords: Math.max(0, ...buckets.map(row => row.maxWords)),
            buckets: buckets.map(row => ({ date: row.date, count: row.count, words: row.words }))
        };
    }
    async stats() {
        const today = new Date();
        const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        start.setDate(start.getDate() - start.getDay() - 77);
        const nativeTags = `${TREE}, native_tags AS (SELECT DISTINCT d.memo_id,t.name,m.created FROM descendants d JOIN memos m ON m.id=d.memo_id JOIN all_tags t ON t.block_id=d.id WHERE t.name<>'')`;
        const summaryRows = await this.sql(
            `${nativeTags} SELECT (SELECT count(*) FROM memos) AS memoCount,(SELECT min(created) FROM memos) AS firstCreated,count(DISTINCT name) AS tagCount FROM native_tags LIMIT 1`
        );
        const heatRows = await this.sql(
            `WITH RECURSIVE ${MEMOS} SELECT substr(created,1,8) AS date,count(*) AS count FROM memos WHERE substr(created,1,8)>=${literal(localDay(start))} AND substr(created,1,8)<=${literal(localDay(today))} GROUP BY substr(created,1,8) LIMIT 84`
        );
        // Expand native tags into ancestors in SQLite and deduplicate each memo
        // before counting: a/b and a/c contribute only once to their parent a.
        const tagTree = `${nativeTags}, tag_paths(memo_id,name,rest,created) AS (
      SELECT memo_id,'',name,created FROM native_tags
      UNION ALL
      SELECT memo_id,name || CASE WHEN name='' THEN '' ELSE '/' END || CASE WHEN instr(rest,'/')>0 THEN substr(rest,1,instr(rest,'/')-1) ELSE rest END,
        CASE WHEN instr(rest,'/')>0 THEN substr(rest,instr(rest,'/')+1) ELSE '' END,created
      FROM tag_paths WHERE rest<>''
    )`;
        const tags = [];
        for (let offset = 0; ; offset += 512) {
            const batch = await this.sql(
                `${tagTree} SELECT name,count(DISTINCT memo_id) AS count,max(created) AS lastUsed FROM tag_paths WHERE name<>'' GROUP BY name ORDER BY lastUsed DESC,name LIMIT 512 OFFSET ${offset}`
            );
            tags.push(...batch);
            if (batch.length < 512) break;
        }
        const summary = summaryRows[0];
        const dayMap = new Map(heatRows.map(row => [row.date, row.count]));
        const heatmap = [];
        for (let date = new Date(start); localDay(date) <= localDay(today); date.setDate(date.getDate() + 1))
            heatmap.push({ date: localDay(date), count: dayMap.get(localDay(date)) || 0 });
        const first = summary.firstCreated && summary.firstCreated.slice(0, 8);
        const calendar = day => Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8));
        return {
            memoCount: summary.memoCount,
            tagCount: summary.tagCount,
            dayCount: first ? Math.max(1, Math.round((calendar(localDay(today)) - calendar(first)) / 86400000) + 1) : 0,
            heatmap,
            tags
        };
    }
    hasCollectionTag(markdown, type = 's') {
        const lute = this.doc.defaultView.Lute.New();
        lute.SetTag(true);
        lute.SetSuperBlock(true);
        const template = this.doc.createElement('template');
        const text = normalizeTags(markdown);
        template.innerHTML = lute.Md2BlockDOM(type === 's' ? `{{{row\n${text}\n}}}` : text);
        const root = template.content.firstElementChild;
        return Boolean(root && hasCollectionTag(root));
    }
    async save({ id, text, images = [] }, settings, date = new Date()) {
        if (typeof text !== 'string' || !Array.isArray(images) || !images.every(validImage))
            throw Object.assign(new Error('MEMO_INVALID'), { code: 'MEMO_INVALID' });
        if (!text.trim() && !images.length) throw Object.assign(new Error('MEMO_EMPTY'), { code: 'MEMO_EMPTY' });
        let attrs = { 'custom-qingmo-memo': '1' },
            current;
        if (id) {
            current = await this.get(id);
            if (!current) throw Object.assign(new Error('MEMO_NOT_FOUND'), { code: 'MEMO_NOT_FOUND' });
            const original = parseMemoMarkdown(current.markdown);
            const proposed = parseMemoMarkdown(text);
            if (
                normalizeTags(original.text) === normalizeTags(proposed.text) &&
                JSON.stringify(original.images) === JSON.stringify([...proposed.images, ...images])
            )
                return { id };
            attrs = { ...(await this.request('/api/attr/getBlockAttrs', { id })), id };
            if (current.type === 'p') {
                if (
                    images.length ||
                    /\n\s*\n/.test(text) ||
                    /(?:^|\n)\s*(?:[-*+] |\d+\. |>|#{1,6} |```|~~~)/.test(text)
                )
                    throw Object.assign(new Error('MEMO_STRUCTURED_EDIT'), { code: 'MEMO_STRUCTURED_EDIT' });
                const ial = Object.entries(attrs)
                    .filter(([key]) => /^[\w-]+$/.test(key))
                    .map(([key, value]) => `${key}="${String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`)
                    .join(' ');
                const body =
                    normalizeTags(text) + images.map(path => '\n\n![](' + path.replace(/ /g, '%20') + ')').join('');
                if (this.history) {
                    if (this.history.sameContent(current, body + '\n{: ' + ial + '}')) return { id };
                    await this.history.snapshot(current);
                }
                await this.request('/api/block/updateBlock', {
                    id,
                    dataType: 'markdown',
                    data: body + '\n{: ' + ial + '}'
                });
                return { id };
            }
            if (current.type !== 's')
                throw Object.assign(new Error('MEMO_NOT_EDITABLE'), { code: 'MEMO_NOT_EDITABLE' });
        }
        if (!id)
            text = text.replace(
                /(<audio\b[^>]*>[\s\S]*?<\/audio>[ \t]*\r?\n(?:[ \t]*\r?\n)*)\{:\s*([^\n]*?)\}/g,
                (_, audio, attributes) => {
                    const kept = attributes.replace(/(?:^|\s)(?:id|updated)="[^"]*"/g, '').trim();
                    return audio + (kept ? '{: ' + kept + '}' : '');
                }
            );
        const parsed = parseMemoMarkdown(text);
        let body =
            normalizeTags(parsed.text) +
            [...parsed.images, ...images].map(path => '\n\n![](' + path.replace(/ /g, '%20') + ')').join('');
        if (!id && !this.hasCollectionTag(body)) body += '\n\n' + COLLECT_TOKEN;
        const ial = Object.entries(attrs)
            .filter(([key]) => /^[\w-]+$/.test(key))
            .map(
                ([key, value]) =>
                    `${key}="${String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;')}"`
            )
            .join(' ');
        const data = `{{{row\n${body}\n}}}\n{: ${ial}}`;
        if (id) {
            if (this.history) {
                if (this.history.sameContent(current, data)) return { id };
                await this.history.snapshot(current);
            }
            await this.request('/api/block/updateBlock', { id, dataType: 'markdown', data });
            return { id };
        }
        const day = localDay(date);
        const docs = await this.sql(
            `SELECT b.id FROM blocks b JOIN attributes a ON a.block_id=b.id WHERE b.type='d' AND a.name='custom-qingmo-day' AND a.value=${literal(day)} ORDER BY b.created,b.id LIMIT 1`
        );
        let parentID = docs[0] && docs[0].id;
        if (!parentID) {
            if (!settings.notebook) throw Object.assign(new Error('NOTEBOOK_REQUIRED'), { code: 'NOTEBOOK_REQUIRED' });
            const rootPath = normalizeRootPath(settings.rootPath ?? DEFAULT_SETTINGS.rootPath);
            const dateTitle = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
            const path = `${rootPath}/${dateTitle.slice(0, 7)}/${dateTitle}`;
            const ids = await this.request('/api/filetree/getIDsByHPath', { notebook: settings.notebook, path });
            parentID =
                ids[0] || (await createDocument(this.request, { notebook: settings.notebook, path, markdown: '' }));
            await this.request('/api/attr/setBlockAttrs', { id: parentID, attrs: { 'custom-qingmo-day': day } });
        }
        const result = await this.request('/api/block/appendBlock', { parentID, dataType: 'markdown', data });
        const operation = result && result.flatMap(transaction => transaction.doOperations || []).find(op => op.id);
        if (!operation) throw Object.assign(new Error('MEMO_SAVED_ID_MISSING'), { code: 'MEMO_SAVED_ID_MISSING' });
        return { id: operation.id };
    }
    async remarks(id) {
        const rows = await this.sql(
            `SELECT b.id,b.created FROM blocks b JOIN attributes a ON a.block_id=b.id WHERE a.name='custom-qingmo-remark-for' AND a.value=${literal(id)} ORDER BY b.created,b.id`
        );
        return Promise.all(
            rows.map(async row => {
                const [{ kramdown }, { dom }] = await Promise.all([
                    this.request('/api/block/getBlockKramdown', { id: row.id }),
                    this.request('/api/block/getBlockDOM', { id: row.id })
                ]);
                return { ...row, dom, markdown: editableMarkdown(kramdown, row.id) };
            })
        );
    }
    async addRemark(id, text) {
        if (typeof text !== 'string' || !text.trim())
            throw Object.assign(new Error('REMARK_EMPTY'), { code: 'REMARK_EMPTY' });
        const rows = await this.sql(`SELECT id,root_id FROM blocks WHERE id=${literal(id)}`);
        if (!rows.length) throw Object.assign(new Error('MEMO_NOT_FOUND'), { code: 'MEMO_NOT_FOUND' });
        // Keep remarks outside the body being replaced by note edits and history restore.
        // A native reference preserves the association in SiYuan's editor as well.
        const time = new Date().toLocaleString('zh-CN', { hour12: false });
        const result = await this.request('/api/block/appendBlock', {
            parentID: rows[0].root_id,
            dataType: 'markdown',
            data: `{{{row\n备注 · ${time} · ((${id}))\n\n${text.trim().replace(/[\\`*_[\]{}<>#~|.!()+-]/g, '\\$&')}\n}}}\n{: custom-qingmo-remark-for="${id}"}`
        });
        const operation = result?.flatMap(t => t.doOperations || []).find(op => op.id);
        if (!operation) throw Object.assign(new Error('REMARK_WRITE_FAILED'), { code: 'REMARK_WRITE_FAILED' });
        return operation.id;
    }
    async delete(id) {
        const memo = await this.get(id);
        if (!memo || memo.external) throw Object.assign(new Error('MEMO_NOT_FOUND'), { code: 'MEMO_NOT_FOUND' });
        return this.request('/api/block/deleteBlock', { id });
    }
    async upload(files) {
        const uploaded = [];
        try {
            for (const file of files) {
                const form = new FormData();
                form.append('assetsDirPath', '/assets/');
                form.append('file[]', file);
                const data = await this.request('/api/asset/upload', form);
                const paths = Object.values(data.succMap || {}).filter(validImage);
                uploaded.push(...paths);
                if ((data.errFiles || []).length || !paths.length)
                    throw Object.assign(new Error('UPLOAD_FAILED'), { code: 'UPLOAD_FAILED' });
            }
            return unique(uploaded);
        } catch (error) {
            error.paths = unique(uploaded);
            error.uploaded = error.paths;
            throw error;
        }
    }
}
function normalizeScope(scope = {}) {
    const date = value => {
        if (!value) return '';
        const day = String(value).replace(/-/g, '');
        if (!/^\d{8}$/.test(day)) throw Object.assign(new Error('INVALID_RANGE'), { code: 'INVALID_RANGE' });
        const d = new Date(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8));
        if (localDay(d) !== day) throw Object.assign(new Error('INVALID_RANGE'), { code: 'INVALID_RANGE' });
        return day;
    };
    const result = { tag: String(scope.tag || '').trim(), start: date(scope.start), end: date(scope.end) };
    if (result.start && result.end && result.start > result.end)
        throw Object.assign(new Error('INVALID_RANGE'), { code: 'INVALID_RANGE' });
    return result;
}
function stableReviewIds(ids, scope, storage, date = new Date()) {
    const normalized = normalizeScope(scope),
        day = localDay(date),
        identity = JSON.stringify(normalized);
    // 保留默认全部范围原有日期抽样；每个受限范围有独立的本机序列。
    const key = 'qingmo:review:' + day + (Object.values(normalized).some(Boolean) ? ':' + identity : '');
    let saved = [];
    try {
        const value = JSON.parse(storage?.getItem(key));
        if (Array.isArray(value)) saved = unique(value.filter(id => typeof id === 'string'));
    } catch {}
    const current = new Set(ids),
        seen = new Set(saved),
        kept = saved.filter(id => current.has(id));
    const order = kept.concat(
        dailyOrder(
            ids.filter(id => !seen.has(id)),
            day + identity
        )
    );
    try {
        storage?.setItem(key, JSON.stringify(order));
    } catch {}
    return order;
}
export {
    normalizeRootPath,
    createDocument,
    lastYearToday,
    COLLECT_TAG,
    canTagBlock,
    hasCollectionTag,
    normalizeScope,
    stableReviewIds,
    transformProse,
    MemoRepository,
    DraftStore,
    parseMemoMarkdown,
    normalizeTags,
    DEFAULT_SETTINGS,
    dailyOrder
};
