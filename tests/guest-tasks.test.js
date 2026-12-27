import assert from "node:assert/strict";
import { test } from "node:test";
import { addLocal, updateLocal, deleteLocal, readLocal } from "../src/utils/localData.js";

test("guest task edits, completion, deletion and undo persist in storage", async () => {
    const data = new Map();
    globalThis.window = new EventTarget();
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
    } });
    const { id } = addLocal("tasks", { taskName: "初稿", completed: false });
    updateLocal("tasks", id, { taskName: "校正" });
    updateLocal("tasks", id, { completed: true });
    const reloaded = await import("../src/utils/localData.js?reload");
    const expected = [{ id, taskName: "校正", completed: true }];
    assert.deepEqual(reloaded.readLocal("tasks"), expected);
    let undo;
    deleteLocal("tasks", id, (message, restore) => {
        assert.equal(message, "タスクを削除しました");
        undo = restore;
    });
    assert.deepEqual(reloaded.readLocal("tasks"), []);
    undo();
    undo();
    assert.deepEqual(readLocal("tasks"), expected);

    localStorage.setItem = () => { throw new Error("quota"); };
    assert.throws(() => deleteLocal("tasks", id, () => assert.fail("unexpected toast")), /quota/);
    assert.deepEqual(readLocal("tasks"), expected);
});
