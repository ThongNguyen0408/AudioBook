package vn.dochoi.sync;

import android.app.Activity;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;

import java.util.Collections;

/**
 * Đăng nhập Google để đồng bộ vị trí đọc qua Google Drive.
 * Chỉ xin quyền "drive.appdata": một thư mục ẩn riêng của AudioBook trên Drive của người dùng,
 * app không thấy và không đụng được tới tệp khác trên Drive.
 *
 * JS (src/books-sync.js):
 *   GoogleSync.authorize({ interactive }) -> { token }   // token dùng gọi Drive REST, hết hạn sau ~1 giờ
 *   GoogleSync.clearToken({ token })                     // bỏ token cũ khỏi bộ nhớ đệm (khi Drive trả 401)
 */
@CapacitorPlugin(name = "GoogleSync")
public class GoogleSyncPlugin extends Plugin {
    static final String SCOPE = "https://www.googleapis.com/auth/drive.appdata";
    static final String CANCELED_MSG = "Google từ chối hoặc đã huỷ đăng nhập. Nếu bạn đã chọn tài khoản mà vẫn thấy lỗi này: "
        + "kiểm tra Android client (vn.dochoi.app + SHA-1), email đã có trong Test users (nếu app chưa Publish), "
        + "và đợi vài phút sau khi tạo client.";
    private ActivityResultLauncher<IntentSenderRequest> launcher;
    private PluginCall pending;

    @Override
    public void load() {
        try {
            launcher = getActivity().registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(), res -> {
                    PluginCall c = pending; pending = null;
                    if (c == null) return;
                    // Kể cả khi bị "huỷ", Google thường gửi kèm mã lỗi thật trong Intent: đọc ra để báo đúng nguyên nhân.
                    if (res.getData() == null) {
                        c.reject(res.getResultCode() == Activity.RESULT_OK ? "Google không trả kết quả." : CANCELED_MSG, "CANCELED");
                        return;
                    }
                    try {
                        AuthorizationResult r = Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(res.getData());
                        done(c, r);
                    } catch (ApiException e) {
                        if (e.getStatusCode() == 16 || e.getStatusCode() == 12501) c.reject(CANCELED_MSG + " (mã " + e.getStatusCode() + ")", "CANCELED");
                        else fail(c, e);
                    } catch (Exception e) { c.reject(CANCELED_MSG, "CANCELED"); }
                });
        } catch (Exception e) { launcher = null; }
    }

    @PluginMethod
    public void authorize(PluginCall call) {
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", false));
        AuthorizationRequest req = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(new Scope(SCOPE)))
            .build();
        Identity.getAuthorizationClient(getActivity()).authorize(req)
            .addOnSuccessListener(r -> {
                if (!r.hasResolution()) { done(call, r); return; }
                if (!interactive || launcher == null || r.getPendingIntent() == null) { call.reject("Cần đăng nhập Google lại.", "NEED_SIGNIN"); return; }
                if (pending != null) pending.reject("Đã có yêu cầu đăng nhập khác.", "BUSY");
                pending = call;
                try {
                    launcher.launch(new IntentSenderRequest.Builder(r.getPendingIntent().getIntentSender()).build());
                } catch (Exception e) { pending = null; call.reject("Không mở được màn hình đăng nhập Google: " + e.getMessage(), "LAUNCH"); }
            })
            .addOnFailureListener(e -> fail(call, e));
    }

    @PluginMethod
    public void clearToken(PluginCall call) {
        String token = call.getString("token");
        if (token == null || token.isEmpty()) { call.resolve(); return; }
        new Thread(() -> {
            try { GoogleAuthUtil.clearToken(getContext(), token); } catch (Exception ignored) { }
            call.resolve();
        }).start();
    }

    private void done(PluginCall c, AuthorizationResult r) {
        String t = r.getAccessToken();
        if (t == null) { c.reject("Google không trả về quyền truy cập Drive.", "NO_TOKEN"); return; }
        JSObject o = new JSObject();
        o.put("token", t);
        c.resolve(o);
    }

    private void fail(PluginCall c, Exception e) {
        int code = e instanceof ApiException ? ((ApiException) e).getStatusCode() : -1;
        String msg = code == 10
            ? "App chưa được đăng ký với Google Cloud (mã gói vn.dochoi.app + SHA-1). Xem hướng dẫn trong README."
            : code == 7 ? "Không có mạng."
            : code == 8 ? "Lỗi nội bộ của Google Play Services, thử lại sau ít phút." : "Đăng nhập Google lỗi (" + code + "): " + e.getMessage();
        c.reject(msg, String.valueOf(code));
    }
}
