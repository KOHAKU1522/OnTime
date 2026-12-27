import { buildMacroTask, isMacroDue, macroTaskId, todayKey } from "./macroSchedule.js";
const key = type => `ontime.local.${type}`;
export function readLocal(type) { const raw = localStorage.getItem(key(type)); if (!raw) return []; const data = JSON.parse(raw); if (!Array.isArray(data)) throw new Error("Invalid local data"); return data; }
export function writeLocal(type, data) { localStorage.setItem(key(type), JSON.stringify(data)); window.dispatchEvent(new Event("ontime-local-change")); }
export function addLocal(type, data) { const item = { ...data, id: data.id ?? crypto.randomUUID() }; writeLocal(type, [...readLocal(type), item]); return item; }
export function updateLocal(type, id, patch) { const items = readLocal(type); if (!items.some(item => item.id === id)) throw new Error("Item not found"); writeLocal(type, items.map(item => item.id === id ? { ...item, ...patch } : item)); }
export function deleteLocal(type, id, showToast) {
    const items = readLocal(type);
    const item = items.find(entry => entry.id === id);
    if (!item) return;
    writeLocal(type, items.filter(entry => entry.id !== id));
    showToast?.("タスクを削除しました", () => {
        if (!readLocal(type).some(entry => entry.id === id)) addLocal(type, item);
    });
}
export function runLocalMacros(timeZone, now = new Date()) { const macros = readLocal("macros"), tasks = readLocal("tasks"); let changed = false; for (const macro of macros) { if (!isMacroDue(macro, now, timeZone)) continue; const id = macroTaskId(macro.id, now, timeZone); if (!tasks.some(task => task.id === id)) tasks.push({ ...buildMacroTask(macro.id, macro, now, timeZone), id }); macro.lastTriggeredKey = todayKey(now, timeZone); changed = true; } if (changed) { writeLocal("tasks", tasks); writeLocal("macros", macros); } }
