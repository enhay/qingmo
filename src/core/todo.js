import { createDocument } from './data.js';
export const QUADRANTS = ['重要且紧急', '重要不紧急', '紧急不重要', '不重要不紧急'];
const fail = code => Object.assign(new Error(code), { code });
export function dueState(date, today = new Date()) {
    const now = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    return !date ? 'none' : date < now ? 'overdue' : date === now ? 'today' : 'future';
}
function dateText(stamp) {
    const d = new Date(stamp);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export class TodoRepository {
    constructor(request, settings, newID, readBlocks) {
        this.request = request;
        this.settings = settings;
        this.newID = newID;
        this.readBlocks = readBlocks;
    }
    async list() {
        const config = this.settings.value.todoDatabase;
        if (!config || config.ready === false) return [];
        const { av } = await this.request('/api/av/getAttributeView', { id: config.id });
        const keys = av.keyValues;
        for (const [name, type] of [
            ['quadrant', 'select'],
            ['due', 'date'],
            ['done', 'checkbox']
        ])
            if (!keys.some(k => k.key.id === config.fields[name] && k.key.type === type))
                throw fail('TODO_SCHEMA_INVALID');
        const value = (key, id) => keys.find(k => k.key.id === config.fields[key])?.values?.find(v => v.blockID === id);
        const rows = keys.find(k => k.key.type === 'block')?.values || [];
        const ids = rows.map(row => row.block?.id).filter(id => /^\d{14}-[a-z0-9]{7}$/.test(id || ''));
        const sources = new Map((await this.readBlocks(ids)).map(source => [source.id, source]));
        return Promise.all(
            rows.map(async row => {
                const quadrant = value('quadrant', row.blockID)?.mSelect?.[0]?.content;
                const due = value('due', row.blockID)?.date;
                const sourceAvailable = sources.has(row.block?.id);
                const source = sources.get(row.block?.id);
                return {
                    sourceAvailable,
                    id: row.blockID,
                    noteId: row.block?.id || '',
                    title: source ? source.content : row.block?.content || '',
                    quadrant: QUADRANTS.indexOf(quadrant),
                    due: due?.isNotEmpty ? dateText(due.content) : '',
                    done: !!value('done', row.blockID)?.checkbox?.checked
                };
            })
        );
    }
    async ensure() {
        const config = this.settings.value.todoDatabase;
        if (config && config.ready !== false) return config;
        // A tab and dock can join their first tasks simultaneously in one plugin instance.
        if (!this.initializing)
            this.initializing = this.initialize().finally(() => {
                this.initializing = null;
            });
        return this.initializing;
    }
    async initialize() {
        let config = this.settings.value.todoDatabase;
        if (!config) {
            const s = this.settings.value;
            if (!s.notebook) throw fail('NOTEBOOK_REQUIRED');
            const path = `${s.rootPath}/待办`;
            const existing = await this.request('/api/filetree/getIDsByHPath', { notebook: s.notebook, path });
            const docID =
                existing[0] || (await createDocument(this.request, { notebook: s.notebook, path, markdown: '' }));
            config = {
                id: this.newID(),
                docID,
                fields: { quadrant: this.newID(), due: this.newID(), done: this.newID() },
                ready: false
            };
            // Persist native identities before multi-step setup so an explicit retry resumes it.
            await this.settings.save({ todoDatabase: config });
        }
        const rendered = await this.request('/api/av/renderAttributeView', { id: config.id, createIfNotExist: true });
        if (!config.defaultKeys) {
            config = {
                ...config,
                defaultKeys: rendered.view.columns
                    .filter(c => c.type !== 'block' && !Object.values(config.fields).includes(c.id))
                    .map(c => c.id)
            };
            await this.settings.save({ todoDatabase: config });
        }
        if (!config.blockID) {
            const children = await this.request('/api/block/getChildBlocks', { id: config.docID });
            for (const child of children) {
                if (child.type !== 'av') continue;
                const { dom } = await this.request('/api/block/getBlockDOM', { id: child.id });
                if (dom.includes(`data-av-id="${config.id}"`)) {
                    config = { ...config, blockID: child.id };
                    break;
                }
            }
            if (!config.blockID) {
                const tx = await this.request('/api/block/appendBlock', {
                    parentID: config.docID,
                    dataType: 'dom',
                    data: `<div data-type="NodeAttributeView" data-av-id="${config.id}" data-av-type="table"></div>`
                });
                const blockID = tx.flatMap(t => t.doOperations || []).find(op => op.id)?.id;
                if (!blockID) throw fail('TODO_CREATE_FAILED');
                config = { ...config, blockID };
            }
            await this.settings.save({ todoDatabase: config });
        }
        const { av } = await this.request('/api/av/getAttributeView', { id: config.id });
        for (const [name, label, type] of [
            ['quadrant', '象限', 'select'],
            ['due', '截止日期', 'date'],
            ['done', '已完成', 'checkbox']
        ]) {
            if (!av.keyValues.some(k => k.key.id === config.fields[name]))
                await this.request('/api/av/addAttributeViewKey', {
                    avID: config.id,
                    keyID: config.fields[name],
                    keyName: label,
                    keyType: type,
                    keyIcon: '',
                    previousKeyID: ''
                });
        }
        for (const keyID of config.defaultKeys)
            if (av.keyValues.some(k => k.key.id === keyID))
                await this.request('/api/av/removeAttributeViewKey', { avID: config.id, keyID });
        const definition = (await this.request('/api/av/getAttributeView', { id: config.id })).av;
        const choices = definition.keyValues.find(k => k.key.id === config.fields.quadrant).key.options || [];
        if (QUADRANTS.some(name => !choices.some(option => option.name === name))) {
            // Public cell writes register native select options. The temporary item is
            // removed before setup becomes readable; no source note is created.
            if (!config.seedItemID) {
                config = { ...config, seedItemID: this.newID() };
                await this.settings.save({ todoDatabase: config });
            }
            if (
                !definition.keyValues
                    .find(k => k.key.type === 'block')
                    ?.values?.some(v => v.blockID === config.seedItemID)
            )
                await this.request('/api/av/addAttributeViewBlocks', {
                    avID: config.id,
                    blockID: config.blockID,
                    srcs: [
                        {
                            id: config.seedItemID,
                            itemID: config.seedItemID,
                            isDetached: true,
                            content: '象限选项初始化'
                        }
                    ],
                    ignoreDefaultFill: true
                });
            for (const [index, name] of QUADRANTS.entries())
                await this.request('/api/av/setAttributeViewBlockAttr', {
                    avID: config.id,
                    keyID: config.fields.quadrant,
                    itemID: config.seedItemID,
                    value: { type: 'select', mSelect: [{ content: name, color: String([1, 2, 3, 0][index]) }] }
                });
        }
        if (config.seedItemID) {
            const current = (await this.request('/api/av/getAttributeView', { id: config.id })).av;
            if (current.keyValues.find(k => k.key.type === 'block')?.values?.some(v => v.blockID === config.seedItemID))
                await this.request('/api/av/removeAttributeViewBlocks', {
                    avID: config.id,
                    srcIDs: [config.seedItemID]
                });
        }
        const { defaultKeys, seedItemID, ...ready } = config;
        config = { ...ready, ready: true };
        await this.settings.save({ todoDatabase: config });
        return config;
    }
    async save(noteId, { quadrant, due = '', done = false }) {
        if (typeof due !== 'string' || typeof done !== 'boolean') throw fail('TODO_INVALID');
        if (!/^\d{14}-[a-z0-9]{7}$/.test(noteId) || !Number.isInteger(quadrant) || quadrant < 0 || quadrant > 3)
            throw fail('TODO_INVALID');
        if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || dateText(new Date(due + 'T00:00:00').getTime()) !== due))
            throw fail('TODO_INVALID');
        const config = await this.ensure();
        let row = (await this.list()).find(t => t.noteId === noteId);
        if (!row) {
            await this.request('/api/av/addAttributeViewBlocks', {
                avID: config.id,
                blockID: config.blockID,
                srcs: [{ id: noteId, isDetached: false }],
                ignoreDefaultFill: true
            });
            row = (await this.list()).find(t => t.noteId === noteId);
        }
        if (!row) throw fail('TODO_BIND_FAILED');
        return this.patch(row.id, { quadrant, due, done });
    }
    async patch(id, patch) {
        if (
            !patch ||
            typeof patch !== 'object' ||
            Array.isArray(patch) ||
            Object.keys(patch).some(key => !['quadrant', 'due', 'done'].includes(key))
        )
            throw fail('TODO_INVALID');
        const config = this.settings.value.todoDatabase;
        const row = (await this.list()).find(item => item.id === id);
        if (!row) throw fail('TODO_NOT_FOUND');
        const { quadrant, due, done } = { ...row, ...patch };
        if (
            typeof due !== 'string' ||
            typeof done !== 'boolean' ||
            !Number.isInteger(quadrant) ||
            quadrant < 0 ||
            quadrant > 3
        )
            throw fail('TODO_INVALID');
        if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || dateText(new Date(due + 'T00:00:00').getTime()) !== due))
            throw fail('TODO_INVALID');
        for (const [key, value] of [
            [
                'quadrant',
                { type: 'select', mSelect: [{ content: QUADRANTS[quadrant], color: String([1, 2, 3, 0][quadrant]) }] }
            ],
            [
                'due',
                {
                    type: 'date',
                    date: {
                        content: due ? new Date(due + 'T00:00:00').getTime() : 0,
                        isNotEmpty: !!due,
                        isNotTime: true
                    }
                }
            ],
            ['done', { type: 'checkbox', checkbox: { checked: done } }]
        ])
            if (Object.hasOwn(patch, key))
                await this.request('/api/av/setAttributeViewBlockAttr', {
                    avID: config.id,
                    keyID: config.fields[key],
                    itemID: id,
                    value
                });
        const saved = (await this.list()).find(item => item.id === id);
        if (!saved || Object.keys(patch).some(key => saved[key] !== patch[key])) throw fail('TODO_WRITE_FAILED');
        return saved;
    }
    async remove(itemID) {
        const config = this.settings.value.todoDatabase;
        if (!config) throw fail('TODO_NOT_FOUND');
        await this.request('/api/av/removeAttributeViewBlocks', { avID: config.id, srcIDs: [itemID] });
        if ((await this.list()).some(t => t.id === itemID)) throw fail('TODO_WRITE_FAILED');
    }
}
