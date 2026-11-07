import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoRepository } from '../src/core/data.js';
import { TodoRepository, dueState } from '../src/core/todo.js';

// 若把原块 ID 当作数据库条目 ID 写入，内核可能返回成功却不更新任务。
test('任务字段写入条目，正文读取原块，重复加入仍是一项任务', async () => {
    const noteId = '20400305120000-aaaaaaa',
        itemID = '20400305120000-bbbbbbb';
    const fields = {
        quadrant: '20400305110000-fffffff',
        due: '20400305110000-ggggggg',
        done: '20400305110000-hhhhhhh'
    };
    const primary = { key: { type: 'block' }, values: [{ blockID: itemID, block: { id: noteId, content: '旧摘要' } }] };
    const columns = Object.entries(fields).map(([name, id]) => ({
        key: { id, type: { quadrant: 'select', due: 'date', done: 'checkbox' }[name] },
        values: []
    }));
    let body = '当前正文';
    const request = async (path, args) => {
        if (path === '/api/av/getAttributeView') return { av: { keyValues: [primary, ...columns] } };
        if (path === '/api/sqlite/flushTransaction') return null;
        if (path === '/api/query/sql') return [{ id: noteId, type: 'p' }];
        if (path === '/api/block/getBlockDOM')
            return {
                dom: `<div data-node-id="${noteId}" data-type="NodeParagraph"><div contenteditable="true">${body}</div></div>`
            };
        if (path === '/api/block/getBlockKramdown') {
            assert.equal(args.id, noteId);
            return { kramdown: body };
        }
        if (path === '/api/av/setAttributeViewBlockAttr') {
            assert.equal(args.itemID, itemID);
            columns.find(column => column.key.id === args.keyID).values = [{ blockID: itemID, ...args.value }];
            return null;
        }
        throw new Error('Unexpected native operation: ' + path);
    };
    const notes = new MemoRepository(request);
    const repository = new TodoRepository(
        request,
        { value: { todoDatabase: { id: '20400305110000-iiiiiii', fields } } },
        undefined,
        ids => notes.readBlocks(ids)
    );
    const saved = await repository.save(noteId, { quadrant: 1, due: '2040-03-06', done: false });
    assert.deepEqual(
        { quadrant: saved.quadrant, due: saved.due, done: saved.done, title: saved.title },
        { quadrant: 1, due: '2040-03-06', done: false, title: '当前正文' }
    );
    body = '正文已修改';
    await repository.save(noteId, { quadrant: 2, due: '', done: true });
    const tasks = await repository.list();
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].title, '正文已修改');
    assert.equal(tasks[0].due, '');
    assert.equal(tasks[0].done, true);
});

test('截止日期按本地日历日区分未设置、今天和逾期', () => {
    const now = new Date(2040, 2, 5, 23, 59);
    assert.equal(dueState('', now), 'none');
    assert.equal(dueState('2040-03-04', now), 'overdue');
    assert.equal(dueState('2040-03-05', now), 'today');
    assert.equal(dueState('2040-03-06', now), 'future');
});
