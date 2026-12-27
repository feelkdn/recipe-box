// 폰 기능 모음: 화면 꺼짐 방지, 진동, 알림음, 타이머 저장. 지원 안 되는 환경에서는 조용히 넘어간다.

// ---------- 화면 꺼짐 방지 ----------
let sentinel = null;
let wanted = false;

async function requestLock() {
    try {
        if ('wakeLock' in navigator && !sentinel) {
            sentinel = await navigator.wakeLock.request('screen');
            sentinel.addEventListener('release', () => { sentinel = null; });
        }
    } catch { /* 지원 안 함 / 허용 안 됨: 조용히 */ }
    return sentinel !== null;
}

// 앱이 다시 앞으로 오면 다시 요청 (브라우저는 화면을 벗어나면 잠금을 풀어 버림)
document.addEventListener('visibilitychange', () => {
    if (wanted && document.visibilityState === 'visible') requestLock();
});

export async function keepAwake() {
    wanted = true;
    return await requestLock();
}

export async function releaseAwake() {
    wanted = false;
    try { if (sentinel) await sentinel.release(); } catch { /* 무시 */ }
    sentinel = null;
}

// ---------- 알림음과 진동 ----------
let audioCtx = null;

// 소리는 사용자가 화면을 누른 뒤에만 낼 수 있어서, 타이머를 시작할 때 미리 준비해 둔다.
export function prepareAudio() {
    try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        audioCtx = audioCtx || new AC();
        if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch { /* 무시 */ }
}

export function alarm() {
    try { if (navigator.vibrate) navigator.vibrate([400, 200, 400, 200, 400]); } catch { /* 아이폰은 진동 없음 */ }
    try {
        prepareAudio();
        if (!audioCtx) return;
        const t0 = audioCtx.currentTime;
        [0, 0.35, 0.7].forEach(off => {
            const o = audioCtx.createOscillator();
            const g = audioCtx.createGain();
            o.type = 'sine';
            o.frequency.value = 880;
            g.gain.setValueAtTime(0.0001, t0 + off);
            g.gain.exponentialRampToValueAtTime(0.4, t0 + off + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.25);
            o.connect(g);
            g.connect(audioCtx.destination);
            o.start(t0 + off);
            o.stop(t0 + off + 0.3);
        });
    } catch { /* 무시 */ }
}

// ---------- 타이머 저장 (끝나는 시각을 기억해서 화면을 나갔다 와도 남은 시간이 맞게) ----------
const TIMER_KEY = 'rb_timers';

export function loadTimers() {
    try { return localStorage.getItem(TIMER_KEY); } catch { return null; }
}

export function saveTimers(json) {
    try { localStorage.setItem(TIMER_KEY, json); } catch { /* 무시 */ }
}

export function viewportWidth() {
    return window.innerWidth;
}

// 말을 알아들었을 때 나는 짧은 "톡"
export function tock() {
    try {
        prepareAudio();
        if (!audioCtx) return;
        const t = audioCtx.currentTime;
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = 'triangle';
        o.frequency.setValueAtTime(620, t);
        o.frequency.exponentialRampToValueAtTime(320, t + 0.06);
        g.gain.setValueAtTime(0.35, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
        o.connect(g);
        g.connect(audioCtx.destination);
        o.start(t);
        o.stop(t + 0.09);
    } catch { /* 무시 */ }
}
