package vn.dochoi.tts;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.Permission;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;

import com.getcapacitor.WebViewListener;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import kotlin.Pair;
import kotlin.Unit;

/**
 * Cầu nối giữa JavaScript và Kotlin.
 * Mỗi hàm có @PluginMethod gọi được từ JS: Sherpa.tenHam({...}) (xem src/player-native.js).
 *
 * Lớp này viết bằng Java vì công cụ của Capacitor chỉ tự tìm thấy lớp plugin viết bằng Java.
 * Mọi xử lý thật nằm trong các file Kotlin: Player.kt, Engines.kt, VoiceManager.kt, PlaybackService.kt.
 * Từ Java, đối tượng Kotlin `object Player` được gọi qua Player.INSTANCE.
 */
@CapacitorPlugin(
    name = "SherpaTts",
    permissions = { @Permission(alias = "notifications", strings = { "android.permission.POST_NOTIFICATIONS" }) }
)
public class SherpaTtsPlugin extends Plugin {
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    /** Việc của "Tệp nghe" (gộp tệp, lưu ra máy) chạy riêng để không phải chờ tải giọng. */
    private final ExecutorService fx = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        Player.INSTANCE.init(getContext());
        Player.INSTANCE.setEmitter((event, data) -> {
            notifyListeners(event, data);
            return Unit.INSTANCE;
        });
        // App được mở bằng "Chia sẻ" từ app khác (Chrome, Zalo…): giữ lại chữ/đường link để JS lấy
        keepShared(getActivity() != null ? getActivity().getIntent() : null);
        // Xuất tệp nghe bị tắt giữa chừng lần trước: làm tiếp
        fx.execute(() -> { try { Exporter.INSTANCE.resumePending(getContext()); } catch (Exception ignored) {} });
        // Phần giao diện (WebView) bị Android tắt khi máy thiếu bộ nhớ (hay gặp khi mở Facebook, Chrome…).
        // Mặc định Capacitor để Android tắt luôn cả app, làm mất tiếng đọc. Ở đây báo "đã xử lý":
        // giọng đọc (Kotlin) vẫn chạy tiếp, giao diện được dựng lại (src/reader.js tự mở lại sách đang nghe).
        try {
            getBridge().addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    boolean crashed = Build.VERSION.SDK_INT >= 26 && detail != null && detail.didCrash();
                    exitPrefs().edit()
                        .putLong("rgAt", System.currentTimeMillis())
                        .putBoolean("rgCrash", crashed)
                        .putInt("rgCount", exitPrefs().getInt("rgCount", 0) + 1)
                        .apply();
                    rebuildUi(view);
                    return true;
                }
            });
        } catch (Exception ignored) {}
    }

    private SharedPreferences exitPrefs() {
        return getContext().getSharedPreferences("dochoi-exit", Context.MODE_PRIVATE);
    }

    /** Bỏ WebView đã chết và dựng lại màn hình (tạo WebView mới, nạp lại giao diện). */
    private void rebuildUi(WebView dead) {
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                if (dead != null) {
                    if (dead.getParent() instanceof ViewGroup) ((ViewGroup) dead.getParent()).removeView(dead);
                    dead.destroy();
                }
            } catch (Exception ignored) {}
            try {
                if (getActivity() != null && !getActivity().isFinishing()) getActivity().recreate();
            } catch (Exception e) {
                try { if (getActivity() != null) getActivity().finish(); } catch (Exception ignored) {}
            }
        });
    }

    /* ---------------- Giao diện ẩn / hiện: bớt sự kiện gửi sang WebView để tiết kiệm pin ---------------- */
    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        Player.INSTANCE.setBackground(true);
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        Player.INSTANCE.setBackground(false);
    }

    /* ---------------- Nhận "Chia sẻ" từ app khác ---------------- */
    private String sharedText = null, sharedSubject = null;

    private String widgetBook = null;

    private boolean keepShared(Intent it) {
        // Bấm nút phát trên widget "Nghe tiếp" lúc app đã tắt (NowWidget.kt)
        if (it != null && NowWidget.ACTION_PLAY.equals(it.getAction())) {
            widgetBook = it.getStringExtra(NowWidget.EXTRA_BOOK);
            it.setAction(Intent.ACTION_MAIN);
            return widgetBook != null;
        }
        if (it == null || !Intent.ACTION_SEND.equals(it.getAction())) return false;
        String t = it.getStringExtra(Intent.EXTRA_TEXT);
        if (t == null || t.trim().isEmpty()) return false;
        sharedText = t;
        sharedSubject = it.getStringExtra(Intent.EXTRA_SUBJECT);
        // Đánh dấu đã đọc để xoay màn hình / mở lại app không nhận lại lần nữa
        it.setAction(Intent.ACTION_MAIN);
        return true;
    }

    private JSObject popShared() {
        JSObject o = new JSObject();
        if (sharedText != null) {
            o.put("text", sharedText);
            o.put("subject", sharedSubject == null ? "" : sharedSubject);
        }
        if (widgetBook != null) o.put("widgetBook", widgetBook);
        sharedText = null; sharedSubject = null; widgetBook = null;
        return o;
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (keepShared(intent)) notifyListeners("shared", popShared());
    }

    /** JS gọi lúc khởi động: có nội dung được chia sẻ vào lúc mở app không. */
    @PluginMethod
    public void takeShared(PluginCall call) { call.resolve(popShared()); }

    /** Ảnh bìa vuông (JPEG base64) cho thông báo và màn hình khoá. */
    @PluginMethod
    public void setArtwork(PluginCall call) {
        String id = str(call, "bookId");
        String data = call.getString("data");
        try {
            android.graphics.Bitmap b = null;
            if (data != null && !data.isEmpty()) {
                byte[] bytes = android.util.Base64.decode(data, android.util.Base64.DEFAULT);
                b = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            }
            Player.INSTANCE.setArtwork(id, b);
            call.resolve();
        } catch (Exception e) {
            call.reject("Không đọc được ảnh bìa: " + e.getMessage());
        }
    }

    @PluginMethod
    public void loadBook(PluginCall call) {
        JSArray arr = call.getArray("chapters");
        if (arr == null) { call.reject("Thiếu danh sách chương"); return; }
        try {
            List<Chapter> list = new ArrayList<>(arr.length());
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                // Sách lớn: chỉ có tên chương, chữ được gửi dần qua fillText
                JSONArray s = o.optJSONArray("sentences");
                List<String> sents = null;
                if (s != null) {
                    sents = new ArrayList<>(s.length());
                    for (int k = 0; k < s.length(); k++) sents.add(s.getString(k));
                }
                list.add(new Chapter(o.optString("title"), sents));
            }
            Player.INSTANCE.load(
                str(call, "bookId"), str(call, "bookTitle"), str(call, "author"), list);
            call.resolve();
        } catch (Exception e) {
            call.reject("Dữ liệu sách không hợp lệ: " + e.getMessage());
        }
    }

    /** Chữ của một đoạn chương (sách lớn): { bookId, chapters: [{ ch, sentences }] }. */
    @PluginMethod
    public void fillText(PluginCall call) {
        JSArray arr = call.getArray("chapters");
        if (arr == null) { call.reject("Thiếu danh sách chương"); return; }
        try {
            java.util.Map<Integer, List<String>> part = new java.util.HashMap<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                JSONArray s = o.getJSONArray("sentences");
                List<String> sents = new ArrayList<>(s.length());
                for (int k = 0; k < s.length(); k++) sents.add(s.getString(k));
                part.put(o.getInt("ch"), sents);
            }
            Player.INSTANCE.fillText(str(call, "bookId"), part);
            call.resolve();
        } catch (Exception e) {
            call.reject("Dữ liệu sách không hợp lệ: " + e.getMessage());
        }
    }

    @PluginMethod
    public void play(PluginCall call) {
        Integer ch = call.getInt("ch");
        Integer idx = call.getInt("idx");
        Player.INSTANCE.play(ch != null ? ch : Player.INSTANCE.getCh(), idx != null ? idx : Player.INSTANCE.getIdx());
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        Player.INSTANCE.pause();
        call.resolve();
    }

    /** Tiết kiệm pin khi nghe: Sherpa.setPowerSaver({ on }). Xem PowerSaver.kt. */
    @PluginMethod
    public void setPowerSaver(PluginCall call) {
        Player.INSTANCE.setPowerSaver(Boolean.TRUE.equals(call.getBoolean("on", false)));
        call.resolve();
    }

    /** { on: công tắc đang bật, charging: đang cắm sạc, active: đang tiết kiệm thật sự }. */
    @PluginMethod
    public void powerState(PluginCall call) {
        JSObject r = new JSObject();
        r.put("on", PowerSaver.INSTANCE.getOn());
        r.put("charging", PowerSaver.INSTANCE.charging());
        r.put("active", PowerSaver.INSTANCE.active());
        call.resolve(r);
    }

    /** Chỉ xuất tệp nghe khi đang cắm sạc: Sherpa.setExportCharge({ on }). */
    @PluginMethod
    public void setExportCharge(PluginCall call) {
        Exporter.INSTANCE.setChargeOnly(getContext(), Boolean.TRUE.equals(call.getBoolean("on", true)));
        call.resolve();
    }

    /** { exportCharge, plugged, battery (%) }. */
    @PluginMethod
    public void exportPower(PluginCall call) {
        call.resolve(Exporter.INSTANCE.powerInfo(getContext()));
    }

    @PluginMethod
    public void setOptions(PluginCall call) {
        Player.INSTANCE.setOptions(call.getFloat("rate"), call.getString("voice"), call.getInt("speaker"), call.getFloat("volume"), call.getFloat("expressive"));
        call.resolve();
    }

    /**
     * Nhạc nền: Sherpa.setAmbient({ type, volume, alone }). Mọi tham số đều tuỳ chọn.
     * type: off | rain | ocean | wind | fire | night | white | pink | brown
     * volume: 0..1, alone: true = vẫn phát khi tạm dừng đọc,
     * preview: true = phát thử vài giây nếu đang dừng đọc (khi người dùng đang chỉnh).
     */
    @PluginMethod
    public void setAmbient(PluginCall call) {
        String type = call.getString("type");
        if (type != null && !Ambient.INSTANCE.isValid(type)) { call.reject("Không có nhạc nền " + type); return; }
        Player.INSTANCE.setAmbient(type, call.getFloat("volume"), call.getBoolean("alone"), call.getBoolean("preview", false));
        call.resolve();
    }

    /* ---- Nhạc nền người dùng tự thêm (AmbientFiles.kt) ---- */

    @PluginMethod
    public void ambientList(PluginCall call) {
        fx.execute(() -> {
            try { JSObject r = new JSObject(); r.put("items", AmbientFiles.INSTANCE.list(getContext())); call.resolve(r); }
            catch (Exception e) { call.reject(msg(e)); }
        });
    }

    /** Mở bảng chọn tệp âm thanh của máy rồi chép tệp vào app. Trả về { id, name, bytes } hoặc { cancelled: true }. */
    @PluginMethod
    public void ambientPick(PluginCall call) {
        Intent it = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        it.addCategory(Intent.CATEGORY_OPENABLE);
        it.setType("audio/*");
        try { startActivityForResult(call, it, "ambientPicked"); }
        catch (Exception e) { call.reject("Máy không mở được bảng chọn tệp"); }
    }

    @ActivityCallback
    private void ambientPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() != android.app.Activity.RESULT_OK || data == null || data.getData() == null) {
            JSObject r = new JSObject(); r.put("cancelled", true); call.resolve(r); return;
        }
        final android.net.Uri uri = data.getData();
        fx.execute(() -> {
            try { call.resolve(JSObject.fromJSONObject(AmbientFiles.INSTANCE.add(getContext(), uri))); }
            catch (Exception e) { call.reject(msg(e)); }
        });
    }

    @PluginMethod
    public void ambientRename(PluginCall call) {
        String id = str(call, "id"), name = str(call, "name");
        fx.execute(() -> {
            try { AmbientFiles.INSTANCE.rename(getContext(), id, name); call.resolve(); }
            catch (Exception e) { call.reject(msg(e)); }
        });
    }

    @PluginMethod
    public void ambientDelete(PluginCall call) {
        String id = str(call, "id");
        fx.execute(() -> {
            try { AmbientFiles.INSTANCE.delete(getContext(), id); call.resolve(); }
            catch (Exception e) { call.reject(msg(e)); }
        });
    }

    @PluginMethod
    public void getAmbient(PluginCall call) {
        call.resolve(Player.INSTANCE.ambientObject());
    }

    @PluginMethod
    public void setSleep(PluginCall call) {
        Player.INSTANCE.setSleep(call.getInt("minutes", 0), call.getBoolean("endOfChapter", false));
        call.resolve();
    }

    @PluginMethod
    public void getState(PluginCall call) {
        call.resolve(Player.INSTANCE.stateObject());
    }

    /**
     * Lý do app bị tắt các lần gần đây (Android 11 trở lên ghi lại), và lần cuối phần giao diện bị tắt riêng.
     * Dùng để hiện trong hộp "Giới thiệu" (nút ⓘ) giúp biết app tự lỗi hay bị Android dọn.
     */
    @PluginMethod
    public void lastExit(PluginCall call) {
        JSObject o = new JSObject();
        SharedPreferences ep = exitPrefs();
        o.put("rendererAt", ep.getLong("rgAt", 0));
        o.put("rendererCrash", ep.getBoolean("rgCrash", false));
        o.put("rendererCount", ep.getInt("rgCount", 0));
        JSArray list = new JSArray();
        if (Build.VERSION.SDK_INT >= 30) {
            try {
                ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
                List<ApplicationExitInfo> infos = am.getHistoricalProcessExitReasons(getContext().getPackageName(), 0, 5);
                for (ApplicationExitInfo x : infos) {
                    JSObject e = new JSObject();
                    e.put("at", x.getTimestamp());
                    e.put("reason", x.getReason());
                    e.put("label", exitLabel(x.getReason()));
                    e.put("fault", isFault(x.getReason()));
                    // 100 = đang mở trên màn hình, 125 = đang phát nền (có thông báo), 400 trở lên = app nền bình thường
                    e.put("importance", x.getImportance());
                    e.put("pssKb", x.getPss());
                    e.put("rssKb", x.getRss());
                    String d = x.getDescription();
                    if (d != null) e.put("desc", d.length() > 200 ? d.substring(0, 200) : d);
                    list.put(e);
                }
            } catch (Exception ignored) {}
        }
        o.put("exits", list);
        o.put("supported", Build.VERSION.SDK_INT >= 30);
        // RAM app đang dùng lúc này (đo mất chừng 0,1 giây nên chạy ở luồng riêng, không chờ việc tải giọng)
        new Thread(() -> {
            try {
                android.os.Debug.MemoryInfo mi = new android.os.Debug.MemoryInfo();
                android.os.Debug.getMemoryInfo(mi);
                o.put("nowPssKb", mi.getTotalPss());
                o.put("voice", Player.INSTANCE.getVoiceId());
            } catch (Throwable ignored) {}
            call.resolve(o);
        }, "DocHo-mem").start();
    }

    private static boolean isFault(int r) { return r == 4 || r == 5 || r == 6 || r == 7; }

    private static String exitLabel(int r) {
        switch (r) {
            case 1: return "app tự thoát";
            case 2: return "bị hệ thống dừng (tín hiệu)";
            case 3: return "máy thiếu bộ nhớ, Android dọn app";
            case 4: return "lỗi app (crash)";
            case 5: return "lỗi app (crash phần native)";
            case 6: return "app bị treo (ANR)";
            case 7: return "lỗi khi khởi động";
            case 8: return "đổi quyền của app";
            case 9: return "dùng quá nhiều tài nguyên (pin/CPU)";
            case 10: return "người dùng/hệ thống yêu cầu dừng";
            case 11: return "người dùng buộc dừng (Force stop)";
            case 12: return "tiến trình liên quan bị dừng";
            case 13: return "hệ thống dọn app (lý do khác)";
            case 14: return "app nền bị đóng băng";
            case 15: return "gói app thay đổi";
            case 16: return "cập nhật app";
            default: return "không rõ (có thể do trình tiết kiệm pin)";
        }
    }

    @PluginMethod
    public void getPosition(PluginCall call) {
        Pair<Integer, Integer> pos = Player.INSTANCE.savedPosition(str(call, "bookId"));
        JSObject o = new JSObject();
        o.put("found", pos != null);
        if (pos != null) { o.put("ch", pos.getFirst()); o.put("idx", pos.getSecond()); o.put("at", Player.INSTANCE.savedAt(str(call, "bookId"))); }
        call.resolve(o);
    }

    @PluginMethod
    public void preview(PluginCall call) {
        Player.INSTANCE.preview(call.getString("text", "Xin chào"));
        call.resolve();
    }

    @PluginMethod
    public void listVoices(PluginCall call) {
        io.execute(() -> {
            JSArray voices = new JSArray();
            JSObject sys = new JSObject();
            sys.put("id", "system");
            sys.put("name", "Giọng có sẵn của Android");
            sys.put("desc", "Dùng bộ đọc văn bản của máy (Google, Samsung…). Không cần tải, chất lượng tuỳ máy.");
            sys.put("installed", true);
            sys.put("speakers", 1);
            sys.put("sizeMb", 0);
            voices.put(sys);
            for (VoiceInfo v : VoiceManager.INSTANCE.getCATALOG()) {
                boolean installed = VoiceManager.INSTANCE.isInstalled(getContext(), v.getId());
                JSObject o = new JSObject();
                o.put("id", v.getId());
                o.put("name", v.getName());
                o.put("desc", v.getDesc());
                o.put("installed", installed);
                o.put("repairable", !installed && VoiceManager.INSTANCE.isRepairable(getContext(), v.getId()));
                o.put("speakers", v.getSpeakers());
                o.put("speakerNames", new JSONArray(v.getSpeakerNames()));
                o.put("downloadMb", v.getDownloadMb());
                o.put("kind", v.getKind());
                if (installed && ("nano".equals(v.getKind()) || "turbo".equals(v.getKind()))) o.put("speed", VoiceManager.INSTANCE.packSpeed(getContext(), v.getId()));
                o.put("sizeMb", installed ? VoiceManager.INSTANCE.sizeMb(getContext(), v.getId()) : 0);
                voices.put(o);
            }
            JSObject res = new JSObject();
            res.put("voices", voices);
            res.put("current", Player.INSTANCE.getVoiceId());
            res.put("speaker", Player.INSTANCE.getSpeaker());
            res.put("expressive", Player.INSTANCE.getTurboTemp());
            // Âm thanh giọng AI đã tạo trước (lưu trong bộ nhớ đệm của app)
            res.put("cacheMb", Math.round(PcmEngine.Companion.diskUsage(getContext()) / 1048576.0));
            call.resolve(res);
        });
    }

    @PluginMethod
    public void downloadVoice(PluginCall call) {
        String id = call.getString("id");
        if (id == null) { call.reject("Thiếu id giọng"); return; }
        io.execute(() -> {
            try {
                VoiceManager.INSTANCE.download(getContext(), id, (received, total) -> {
                    JSObject o = new JSObject();
                    o.put("id", id);
                    o.put("received", received);
                    o.put("total", total);
                    notifyListeners("downloadProgress", o);
                    return Unit.INSTANCE;
                });
                call.resolve();
            } catch (Throwable e) {
                // Throwable: bắt cả lỗi nạp thư viện native (UnsatisfiedLinkError), nếu không lời gọi sẽ treo mãi
                call.reject(e.getMessage() != null ? e.getMessage() : "Tải giọng thất bại (" + e.getClass().getSimpleName() + ")");
            }
        });
    }

    @PluginMethod
    public void deleteVoice(PluginCall call) {
        String id = call.getString("id");
        if (id == null) { call.reject("Thiếu id giọng"); return; }
        Player.INSTANCE.onVoiceDeleted(id);
        io.execute(() -> {
            VoiceManager.INSTANCE.delete(getContext(), id);
            PcmEngine.Companion.clearDisk(getContext());
            call.resolve();
        });
    }

    /** TẠM THỜI: đo tốc độ giọng Turbo với nhiều cách chạy. opts: chuỗi JSON (mảng). */
    @PluginMethod
    public void turboBench(PluginCall call) {
        String opts = str(call, "opts");
        io.execute(() -> {
            try {
                java.io.File d = VoiceManager.INSTANCE.turboDir(getContext());
                if (d == null) { call.reject("Chưa tải giọng Turbo"); return; }
                JSObject r = new JSObject();
                r.put("result", TurboEngine.Companion.bench(getContext(), d, opts.isEmpty() ? "[{}]" : opts));
                call.resolve(r);
            } catch (Throwable t) { call.reject(String.valueOf(t)); }
        });
    }

    @PluginMethod
    public void clearPrepCache(PluginCall call) {
        io.execute(() -> {
            PcmEngine.Companion.clearDisk(getContext());
            call.resolve();
        });
    }

    /* ---------------- Xuất tệp nghe (Exporter.kt) ---------------- */

    @PluginMethod
    public void exportStart(PluginCall call) {
        JSObject data = call.getData();
        fx.execute(() -> {
            try { Exporter.INSTANCE.start(getContext(), data); call.resolve(); }
            catch (Exception e) { call.reject(msg(e)); }
        });
    }

    /** Giới hạn tổng dung lượng tệp nghe: { mb } (0 = không giới hạn). */
    @PluginMethod
    public void exportSetLimit(PluginCall call) {
        Integer mb = call.getInt("mb");
        if (mb == null) { call.reject("Thiếu giới hạn"); return; }
        fx.execute(() -> {
            try { Exporter.INSTANCE.setLimitMb(getContext(), mb.longValue()); call.resolve(); }
            catch (Exception e) { call.reject(msg(e)); }
        });
    }

    @PluginMethod
    public void exportCancel(PluginCall call) {
        String id = call.getString("bookId");
        Exporter.INSTANCE.cancel(getContext(), id);
        call.resolve();
    }

    @PluginMethod
    public void exportList(PluginCall call) {
        fx.execute(() -> {
            try { call.resolve(Exporter.INSTANCE.list(getContext())); }
            catch (Exception e) { call.reject(msg(e)); }
        });
    }

    @PluginMethod
    public void exportDelete(PluginCall call) {
        String id = str(call, "bookId");
        Integer ch = call.getInt("ch");
        fx.execute(() -> {
            try { Exporter.INSTANCE.delete(getContext(), id, ch); call.resolve(); }
            catch (Exception e) { call.reject(msg(e)); }
        });
    }

    @PluginMethod
    public void exportShare(PluginCall call) {
        String id = str(call, "bookId");
        Integer ch = call.getInt("ch");
        fx.execute(() -> {
            try {
                Intent it = Exporter.INSTANCE.shareIntent(getContext(), id, ch);
                getActivity().runOnUiThread(() -> {
                    try { getActivity().startActivity(it); call.resolve(); }
                    catch (Exception e) { call.reject("Không mở được bảng chia sẻ"); }
                });
            } catch (Exception e) { call.reject(msg(e)); }
        });
    }

    @PluginMethod
    public void exportSave(PluginCall call) {
        String id = str(call, "bookId");
        Integer ch = call.getInt("ch");
        fx.execute(() -> {
            try {
                JSObject o = new JSObject();
                o.put("path", Exporter.INSTANCE.saveToMusic(getContext(), id, ch));
                call.resolve(o);
            } catch (Exception e) { call.reject(msg(e)); }
        });
    }

    private static String msg(Exception e) {
        String m = e.getMessage();
        return m != null && !m.isEmpty() ? m : e.getClass().getSimpleName();
    }

    private static String str(PluginCall call, String key) {
        String v = call.getString(key);
        return v != null ? v : "";
    }
}
