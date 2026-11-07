import test from 'node:test';
import assert from 'node:assert/strict';
import { keyboardInset } from '../src/views/context.js';

// 后续若又用窗口总高度代替容器边界，随键盘缩小的手机全屏层会重复上移。
test('输入面板只避让容器被键盘遮住的部分，容器缩小后不重复避让', () => {
    const viewport = { height: 500, offsetTop: 0 };
    assert.equal(keyboardInset(800, viewport), 300);
    assert.equal(keyboardInset(500, viewport), 0);
    assert.equal(keyboardInset(480, viewport), 0);
    assert.equal(keyboardInset(800, { height: 500, offsetTop: 50 }), 250);
    assert.equal(keyboardInset(800, { height: 800, offsetTop: 0 }), 0);
    assert.equal(keyboardInset(800, undefined), 0);
});
