// 읽어주기(speechSynthesis)와 말로 조작하기(webkitSpeechRecognition).
// 들은 말은 저장하지 않고, C# 쪽에서 명령인지 확인한 뒤 바로 버린다.
// 앱이 읽는 동안에는 듣기를 멈춘다 (자기 목소리를 명령으로 알아듣지 않게).

const synth = window.speechSynthesis;
const isKorean = v => /^ko([-_]|$)/i.test(v.lang);

export const canSpeak = () => !!synth && 'SpeechSynthesisUtterance' in window;
export const canListen = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);

// 목소리 목록은 늦게 채워질 수 있어서 잠깐 기다린다
export async function koreanVoices() {
    if (!canSpeak()) return [];
    if (synth.getVoices().length === 0) {
        await new Promise(resolve => {
            const done = () => { synth.removeEventListener('voiceschanged', done); clearTimeout(t); resolve(); };
            const t = setTimeout(done, 1500);
            synth.addEventListener('voiceschanged', done);
        });
    }
    return synth.getVoices().filter(isKorean).map(v => ({ id: v.voiceURI, name: v.name }));
}

// ---------- 읽어주기 ----------
let host = null;            // C# 화면 (DotNetObjectReference)
let queue = [];
let current = null;         // 가비지로 사라지면 끝남 이벤트가 안 와서 붙잡아 둔다
let guard = 0;
let startTimer = 0;
let speaking = false;

function tell(name, ...args) {
    if (host) host.invokeMethodAsync(name, ...args).catch(() => { /* 화면을 나가는 중 */ });
}

function setSpeaking(on) {
    if (speaking === on) return;
    speaking = on;
    if (on) pauseListening();
    else scheduleListen(300);
    tell('OnSpeaking', on);
}

// 길면 중간에 끊기는 기기가 있어서 문장마다 나눠 읽는다
function sentences(text) {
    return (text.match(/[^.!?\n]+(?:[.!?]+|\n|$)/g) || [text])
        .reduce((list, s) => {
            // "3.5큰술"의 점에서는 나누지 않는다
            if (list.length && /\d\.$/.test(list[list.length - 1]) && /^\d/.test(s)) list[list.length - 1] += s;
            else list.push(s);
            return list;
        }, [])
        .map(s => s.trim()).filter(Boolean);
}

export function speak(text, rate, voiceId, afterCurrent) {
    if (!canSpeak() || !text) return;
    const items = sentences(text).map(t => ({ t, rate, voiceId }));
    if (afterCurrent && speaking) { queue.push(...items); return; }
    const wasTalking = speaking || synth.speaking || synth.pending;
    drop();
    queue = items;
    setSpeaking(true);
    // 멈춘 직후에 바로 읽히면 무시하는 기기가 있어서 조금 띄운다
    startTimer = setTimeout(next, wasTalking ? 120 : 0);
}

function next() {
    const item = queue.shift();
    if (!item) { current = null; setSpeaking(false); return; }
    const u = new SpeechSynthesisUtterance(item.t);
    u.lang = 'ko-KR';
    u.rate = item.rate || 1;
    const voices = synth.getVoices();
    const v = (item.voiceId && voices.find(x => x.voiceURI === item.voiceId)) || voices.find(isKorean);
    if (v) u.voice = v;
    current = u;
    const finish = () => {
        if (current !== u) return;      // 이미 다른 글로 넘어감
        clearTimeout(guard);
        next();
    };
    u.onend = finish;
    u.onerror = finish;
    // 끝남 이벤트가 안 오는 기기에서도 듣기가 멈춘 채로 있지 않게
    guard = setTimeout(() => { if (current === u) { synth.cancel(); finish(); } }, 5000 + item.t.length * 400 / u.rate);
    synth.speak(u);
}

function drop() {
    clearTimeout(guard);
    clearTimeout(startTimer);
    queue = [];
    current = null;
    if (synth) synth.cancel();
}

export function stopSpeaking() {
    drop();
    setSpeaking(false);
}

// ---------- 말로 조작하기 ----------
const MAX_FAILS = 5;
let wantListen = false;
let session = null;
let listenTimer = 0;
let fails = 0;

function scheduleListen(ms) {
    clearTimeout(listenTimer);
    if (wantListen) listenTimer = setTimeout(startSession, ms);
}

function startSession() {
    if (!wantListen || speaking || session || document.visibilityState !== 'visible') return;
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new Rec();
    rec.lang = 'ko-KR';
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    rec.continuous = false;             // 안드로이드에서는 어차피 끊긴다. 끝나면 onend에서 다시 시작
    const startedAt = Date.now();
    let failed = false, quiet = false;
    session = rec;

    rec.onresult = e => {
        if (session !== rec || speaking || !wantListen) return;
        fails = 0;
        quiet = true;
        const r = e.results[e.results.length - 1];
        tell('OnHeard', Array.from(r, a => a.transcript));
    };
    rec.onerror = e => {
        if (session !== rec) return;
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { giveUp('denied'); return; }
        if (e.error === 'audio-capture') { giveUp('nomic'); return; }
        if (e.error === 'no-speech' || e.error === 'aborted') quiet = true;   // 조용했을 뿐, 고장이 아님
        else failed = true;
    };
    rec.onend = () => {
        if (session !== rec) return;
        session = null;
        if (failed || (!quiet && Date.now() - startedAt < 500)) fails++;
        else fails = 0;
        if (fails >= MAX_FAILS) { giveUp('failed'); return; }
        scheduleListen(fails ? 600 * fails : 200);
    };
    try { rec.start(); }
    catch {
        session = null;
        if (++fails >= MAX_FAILS) giveUp('failed');
        else scheduleListen(600 * fails);
    }
}

function pauseListening() {
    clearTimeout(listenTimer);
    const s = session;
    session = null;
    if (s) { try { s.abort(); } catch { /* 이미 멈춤 */ } }
}

function giveUp(reason) {
    wantListen = false;
    pauseListening();
    tell('OnListenStopped', reason);
}

export function startListening() {
    if (!canListen()) return;
    wantListen = true;
    fails = 0;
    startSession();
}

export function stopListening() {
    wantListen = false;
    pauseListening();
}

// 앱이 뒤로 가면 멈추고, 다시 앞으로 오면 다시 듣는다
function onVisibility() {
    if (document.visibilityState === 'visible') scheduleListen(300);
    else { stopSpeaking(); pauseListening(); }
}

export function attach(dotnet) {
    host = dotnet;
    document.addEventListener('visibilitychange', onVisibility);
}

export function detach() {
    host = null;
    document.removeEventListener('visibilitychange', onVisibility);
    stopListening();
    stopSpeaking();
}
