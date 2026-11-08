import { DEFAULT_SETTINGS, normalizeRootPath } from './data.js';

export function createSettings({ initial, persist, onChange = () => {} }) {
    const { pathTemplate, floatingButton, ...saved } =
        initial && typeof initial === 'object' && !Array.isArray(initial) ? initial : {};
    // Read the old template only during settings upgrade; subsequent saves omit it.
    const rootPath =
        saved.rootPath ?? (pathTemplate ? '/' + pathTemplate.split('/').filter(Boolean)[0] : DEFAULT_SETTINGS.rootPath);
    let current = { ...DEFAULT_SETTINGS, ...saved, rootPath: normalizeRootPath(rootPath) };
    let pending = Promise.resolve();
    return {
        get value() {
            return current;
        },
        async acknowledgeTranscriptionRetry() {
            if (current.transcriptionRetryHintSeen) return false;
            await this.save({ transcriptionRetryHintSeen: true });
            return true;
        },
        save(patch) {
            const changes = { ...patch };
            // 标签页与侧栏共享同一文件；下一次保存须合并上一次已写入的值。
            const saving = pending.then(async () => {
                const next = { ...current, ...changes };
                next.rootPath = normalizeRootPath(next.rootPath);
                await persist(next);
                current = next;
                onChange(current);
                return current;
            });
            pending = saving.catch(() => {});
            return saving;
        }
    };
}
