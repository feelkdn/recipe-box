// IndexedDB 작은 래퍼. DB 이름 recipe-box, 저장소 recipes / photos.
const DB_NAME = 'recipe-box';
const DB_VERSION = 2;
let dbPromise;

function open() {
    if (!dbPromise) {
        dbPromise = new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains('recipes')) db.createObjectStore('recipes');
                if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos');
                if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');   // v2: API 키 등 (백업에 안 들어감)
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => { dbPromise = null; reject(req.error); };
        });
    }
    return dbPromise;
}

async function run(store, mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => resolve(req ? req.result : undefined);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
    });
}

export const get = (store, key) => run(store, 'readonly', s => s.get(key));
export const put = (store, key, value) => run(store, 'readwrite', s => s.put(value, key));
export const remove = (store, key) => run(store, 'readwrite', s => s.delete(key));
export const getAll = (store) => run(store, 'readonly', s => s.getAll());

// ---- 사진: 사파리 호환을 위해 Blob이 아닌 바이트로 저장하고, 보여줄 때 Blob URL로 바꾼다 ----
export async function putPhoto(key, bytes, type) {
    await put('photos', key, { type, data: new Uint8Array(bytes) });
}

export async function getPhotoUrl(key) {
    const v = await get('photos', key);
    if (!v) return null;
    return URL.createObjectURL(new Blob([v.data], { type: v.type }));
}

export function createUrl(bytes, type) {
    return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
}

export function revokeUrl(url) {
    try { URL.revokeObjectURL(url); } catch { /* 무시 */ }
}

// ---- 브라우저가 데이터를 함부로 지우지 않게 ----
export async function requestPersist() {
    try {
        if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
    } catch { /* 무시 */ }
    return false;
}

// ---- 아주 작은 플래그 (예시 레시피를 이미 넣었는지 등) ----
export const getFlag = (name) => { try { return localStorage.getItem('rb_' + name); } catch { return null; } };
export const setFlag = (name, value) => { try { localStorage.setItem('rb_' + name, value); } catch { /* 무시 */ } };

// ---- 백업: 레시피 + 사진을 파일 하나로 ----
let pendingBackup = null;

function toBase64(bytes) {
    let s = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s);
}

function fromBase64(b64) {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
}

/** 파일로 저장한다. 폰에서는 공유창(파일에 저장 / 드라이브 등), PC에서는 내려받기. 반환: saved | shared | cancelled */
export async function exportBackup(recipesJson, photoKeys, fileName, exportedAt) {
    const photos = {};
    for (const key of photoKeys) {
        const v = await get('photos', key);
        if (v) photos[key] = { type: v.type, data: toBase64(new Uint8Array(v.data)) };
    }
    const payload = { app: 'recipe-box', version: 1, exportedAt, recipes: JSON.parse(recipesJson), photos };
    const file = new File([JSON.stringify(payload)], fileName, { type: 'application/json' });

    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (touch && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({ files: [file], title: fileName });
            return 'shared';
        } catch (e) {
            if (e && e.name === 'AbortError') return 'cancelled';
            // 공유창을 못 쓰면 내려받기로
        }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return 'saved';
}

/** 고른 파일을 읽어서 검사하고 잠시 들고 있는다. 반환: JSON 문자열 {recipes, photoCount} 또는 {error}. 파일을 안 골랐으면 null */
export async function readBackup(input) {
    pendingBackup = null;
    const f = input && input.files && input.files[0];
    if (!f) return null;
    try {
        const data = JSON.parse(await f.text());
        if (!data || data.app !== 'recipe-box' || !Array.isArray(data.recipes)) return JSON.stringify({ error: 'format' });
        pendingBackup = data;
        return JSON.stringify({ recipes: data.recipes, photoCount: Object.keys(data.photos || {}).length / 2 | 0 });
    } catch {
        return JSON.stringify({ error: 'format' });
    } finally {
        input.value = '';
    }
}

/** 들고 있던 백업에서, 가져오기로 한 레시피의 사진만 저장 */
export async function applyBackupPhotos(photoIds) {
    if (!pendingBackup || !pendingBackup.photos) return 0;
    let n = 0;
    for (const id of photoIds) {
        for (const key of [id, id + '_thumb']) {
            const p = pendingBackup.photos[key];
            if (p) { await put('photos', key, { type: p.type, data: fromBase64(p.data) }); n++; }
        }
    }
    return n;
}

export function clearBackup() { pendingBackup = null; }

export async function isPersisted() {
    try { return !!(navigator.storage && navigator.storage.persisted && await navigator.storage.persisted()); } catch { return false; }
}

// ---- 설정 (API 키 등): 백업 파일에는 넣지 않는다 ----
export const getSetting = (name) => run('settings', 'readonly', s => s.get(name));
export const putSetting = (name, value) => run('settings', 'readwrite', s => s.put(value, name));
export const removeSetting = (name) => run('settings', 'readwrite', s => s.delete(name));

// ---- 이미지 주소에서 바이트 받기. 브라우저 보안(CORS)으로 막히면 null (오류를 띄우지 않음) ----
export async function fetchImage(url) {
    try {
        const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (!r.ok) return null;
        const type = r.headers.get('content-type') || '';
        if (!type.startsWith('image/')) return null;
        const buf = new Uint8Array(await r.arrayBuffer());
        return buf.length > 0 && buf.length < 5 * 1024 * 1024 ? buf : null;
    } catch {
        return null;
    }
}

// ---- 클립보드 읽기 (허용 안 되면 null) ----
export async function readClipboard() {
    try { return await navigator.clipboard.readText(); } catch { return null; }
}
