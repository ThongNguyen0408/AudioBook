// GIỌNG ĐỌC: công tắc "Tiết kiệm pin khi nghe".
// Khi bật (và không cắm sạc), giọng AI tạo âm thanh theo đợt rồi để máy nghỉ (PowerSaver.kt),
// không tạo trước lúc tạm dừng, và tự xuất trước chương (voice-export.js) cũng tạm ngưng.
import { app } from './core.js';
import { $ } from './ui.js';
import { isNative } from './player-native.js';

export function init() {
  const field = $('#saverField'), box = $('#saverIn');
  if (!field || !box) return;
  app.powerSaverActive = async () => {
    if (!isNative) return false;
    const s = await app.player?.powerState?.();
    return !!s?.active;
  };
  if (!isNative) return;
  const sync = async () => {
    const s = await app.player?.powerState?.();
    if (!s) return; // bản app cũ chưa có tính năng
    field.hidden = false;
    box.checked = !!s.on;
  };
  box.addEventListener('change', () => app.player?.setPowerSaver?.(box.checked));
  sync();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
}
