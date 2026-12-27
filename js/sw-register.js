// 서비스 워커 등록 (CSP 때문에 index.html 안의 인라인 스크립트 대신 파일로 둔다)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('service-worker.js', { updateViaCache: 'none' });
