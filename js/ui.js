// 목록 화면에서 쓰는 작은 화면 도우미.

// 앱 안의 「뒤로」: 이 앱의 기록에 목록 화면이 있으면 그 자리로 돌아간다.
// 새로 여는 것이 아니라서 보던 스크롤 위치가 남고, 폰의 뒤로가기와 똑같이 움직인다.
// 돌아갈 목록이 없으면(링크로 바로 연 경우, 오래된 브라우저) false.
export function backToHome() {
    const nav = window.navigation;
    if (!nav || !nav.currentEntry) return false;
    const home = new URL(document.baseURI).pathname;
    const entries = nav.entries();
    for (let i = nav.currentEntry.index - 1; i >= 0; i--) {
        if (new URL(entries[i].url).pathname === home) {
            history.go(i - nav.currentEntry.index);
            return true;
        }
    }
    return false;
}

// 시트: 브라우저의 <dialog>를 쓴다. Esc와 폰의 뒤로가기로 닫히고, 뒤 화면은 눌리지 않고,
// 닫으면 원래 버튼으로 포커스가 돌아온다.
export function openSheet(dialog) {
    if (!dialog || dialog.open) return;
    if (!dialog.dataset.ready) {
        dialog.dataset.ready = '1';
        dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });   // 바깥쪽을 누르면 닫기
    }
    dialog.showModal();
}

export function closeSheet(dialog) {
    if (dialog && dialog.open) dialog.close();
}

// 골라 둔 칩이 화면 밖에 있으면 보이는 곳으로 옮긴다.
export function revealChip(row) {
    const on = row && row.querySelector('.chip.on');
    if (!on) return;
    const r = row.getBoundingClientRect(), c = on.getBoundingClientRect();
    if (c.left < r.left || c.right > r.right) row.scrollLeft += c.left - r.left - (r.width - c.width) / 2;
}
