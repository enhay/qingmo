import test from 'node:test';
import assert from 'node:assert/strict';
import { createSettings } from '../src/core/settings.js';

// 后续若把保存改成直接写 patch，或在排队前合并旧值，会丢失另一视图刚保存的字段。
test('标签页与侧栏保存不同字段后，文件与共享设置保留两边改动', async () => {
    let persisted;
    const settings = createSettings({
        initial: { notebook: 'book', reviewCount: 5 },
        persist: async value => {
            persisted = structuredClone(value);
        }
    });
    await Promise.all([settings.save({ reviewCount: 3 }), settings.save({ openOnStartup: true })]);
    assert.equal(persisted.reviewCount, 3);
    assert.equal(persisted.openOnStartup, true);
    assert.deepEqual(settings.value, persisted);
    const reopened = createSettings({ initial: persisted, persist: async () => {} });
    assert.equal(reopened.value.reviewCount, 3);
    assert.equal(reopened.value.openOnStartup, true);
});

// 防止后续设置合并重新接受多级模板，使用户无法预测实际保存位置。
test('保存位置只接受一级目录，旧模板升级后不再写回', async () => {
    let persisted;
    const settings = createSettings({
        initial: { notebook: 'book', pathTemplate: '/想法/{yyyy}/{MM}/{yyyy-MM-dd}' },
        persist: async value => {
            persisted = structuredClone(value);
        }
    });
    assert.equal(settings.value.rootPath, '/想法');
    await settings.save({ rootPath: ' /速记 ' });
    assert.equal(persisted.rootPath, '/速记');
    assert.equal(Object.hasOwn(persisted, 'pathTemplate'), false);
    for (const rootPath of ['', '/', '/a/b', '/{yyyy}', '..', '/a\\b', '/a\nb']) {
        await assert.rejects(settings.save({ rootPath }), { code: 'ROOT_PATH_INVALID' });
    }
    assert.equal(settings.value.rootPath, '/速记');
});

// 设置恢复或重试入口调整时，不能重新弹出已经提示过的计费说明。
test('重试计费提示只出现一次，重新读取设置后不再提示', async () => {
    let persisted;
    const settings = createSettings({
        initial: {},
        persist: async value => {
            persisted = structuredClone(value);
        }
    });
    assert.equal(await settings.acknowledgeTranscriptionRetry(), true);
    assert.equal(persisted.transcriptionRetryHintSeen, true);
    assert.equal(await settings.acknowledgeTranscriptionRetry(), false);
    const reopened = createSettings({ initial: persisted, persist: async () => {} });
    assert.equal(await reopened.acknowledgeTranscriptionRetry(), false);
});
