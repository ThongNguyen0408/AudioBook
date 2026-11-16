//! JNI cho lớp Kotlin `vn.dochoi.tts.SeaG2p`:
//!   open(dictPath) -> handle (0 nếu lỗi), phonemize(handle, text) -> chuỗi âm vị, close(handle).
//! Mọi panic của Rust được chặn lại ở đây, đổi thành ngoại lệ Java.

use std::panic::{catch_unwind, AssertUnwindSafe};

use jni::objects::{JClass, JString};
use jni::sys::{jboolean, jlong, jstring};
use jni::JNIEnv;

use sea_g2p_rs::g2p::G2PEngine;
use sea_g2p_rs::lang::vi::Normalizer;

struct Handle {
    normalizer: Normalizer,
    engine: G2PEngine,
}

fn throw(env: &mut JNIEnv, msg: &str) {
    let _ = env.throw_new("java/lang/IllegalStateException", msg);
}

#[no_mangle]
pub extern "system" fn Java_vn_dochoi_tts_SeaG2p_nativeOpen<'l>(
    mut env: JNIEnv<'l>,
    _class: JClass<'l>,
    dict_path: JString<'l>,
) -> jlong {
    let path: String = match env.get_string(&dict_path) {
        Ok(s) => s.into(),
        Err(_) => {
            throw(&mut env, "sea-g2p: đường dẫn từ điển không hợp lệ");
            return 0;
        }
    };
    let built = catch_unwind(AssertUnwindSafe(|| {
        let engine = G2PEngine::new(&path)?;
        Ok::<_, std::io::Error>(Handle { normalizer: Normalizer::new("vi", Some(&path)), engine })
    }));
    match built {
        Ok(Ok(h)) => Box::into_raw(Box::new(h)) as jlong,
        Ok(Err(e)) => {
            throw(&mut env, &format!("sea-g2p: không mở được từ điển: {e}"));
            0
        }
        Err(_) => {
            throw(&mut env, "sea-g2p: lỗi khi nạp từ điển");
            0
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_vn_dochoi_tts_SeaG2p_nativePhonemize<'l>(
    mut env: JNIEnv<'l>,
    _class: JClass<'l>,
    handle: jlong,
    text: JString<'l>,
    punc_norm: jboolean,
) -> jstring {
    if handle == 0 {
        throw(&mut env, "sea-g2p: chưa nạp từ điển");
        return std::ptr::null_mut();
    }
    let input: String = match env.get_string(&text) {
        Ok(s) => s.into(),
        Err(_) => {
            throw(&mut env, "sea-g2p: câu không hợp lệ");
            return std::ptr::null_mut();
        }
    };
    let h = unsafe { &*(handle as *const Handle) };
    let out = catch_unwind(AssertUnwindSafe(|| {
        if input.trim().is_empty() {
            return String::new();
        }
        // punc_norm: câu kết thúc bằng dấu câu hợp lệ, đúng như lúc huấn luyện mô hình.
        // Tắt khi phiên âm từng mảnh giữa các dấu cảm xúc ([cười]…), rồi chốt dấu câu cho cả câu sau.
        let normalized = h.normalizer.normalize(&input, punc_norm != 0);
        h.engine.phonemize(&normalized)
    }));
    match out {
        Ok(s) => match env.new_string(s) {
            Ok(js) => js.into_raw(),
            Err(_) => std::ptr::null_mut(),
        },
        Err(_) => {
            throw(&mut env, "sea-g2p: lỗi khi phiên âm câu");
            std::ptr::null_mut()
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_vn_dochoi_tts_SeaG2p_nativeClose<'l>(
    _env: JNIEnv<'l>,
    _class: JClass<'l>,
    handle: jlong,
) {
    if handle != 0 {
        drop(unsafe { Box::from_raw(handle as *mut Handle) });
    }
}

/// Chốt dấu câu cuối cho cả câu (quy tắc punc_norm của sea-g2p), không cần từ điển.
#[no_mangle]
pub extern "system" fn Java_vn_dochoi_tts_SeaG2p_nativePuncNorm<'l>(
    mut env: JNIEnv<'l>,
    _class: JClass<'l>,
    text: JString<'l>,
) -> jstring {
    let input: String = match env.get_string(&text) {
        Ok(s) => s.into(),
        Err(_) => return std::ptr::null_mut(),
    };
    let out = catch_unwind(AssertUnwindSafe(|| sea_g2p_rs::punc::apply_punc_norm(&input))).unwrap_or(input);
    match env.new_string(out) {
        Ok(js) => js.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}
