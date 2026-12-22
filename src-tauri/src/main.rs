// 선명 AI 배경화면 업스케일러 v2 웹앱의 EXE판: 웹앱 화면 + 같이 든 AI 모델 + 구글 로그인 + 파일 저장
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod google;

use percent_encoding::percent_decode_str;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use tauri::{http, ipc, AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;

/// 고른 저장 폴더를 기억하는 파일
fn dir_file(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d.join("out_dir.txt"))
}

#[tauri::command]
fn out_dir(app: AppHandle) -> Option<String> {
    let s = std::fs::read_to_string(dir_file(&app).ok()?).ok()?;
    if Path::new(&s).is_dir() { Some(s) } else { None }
}

#[tauri::command]
async fn pick_dir(app: AppHandle) -> Result<Option<String>, String> {
    let Some(p) = app.dialog().file().set_title("저장 폴더 고르기").blocking_pick_folder() else { return Ok(None) };
    let s = p.into_path().map_err(|e| e.to_string())?.to_string_lossy().into_owned();
    std::fs::write(dir_file(&app)?, &s).map_err(|e| e.to_string())?;
    Ok(Some(s))
}

fn header(req: &ipc::Request<'_>, k: &str) -> String {
    let v = req.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("");
    percent_decode_str(v).decode_utf8_lossy().into_owned()
}

/// 같은 이름이 있으면 덮어쓰지 않고 _2, _3 … 을 붙여 새 파일을 만든다
fn create_unique(dir: &Path, name: &str) -> std::io::Result<(std::fs::File, PathBuf)> {
    let (stem, ext) = name.rsplit_once('.').unwrap_or((name, "jpg"));
    let mut i = 1;
    loop {
        let p = dir.join(if i == 1 { name.to_string() } else { format!("{stem}_{i}.{ext}") });
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&p) {
            Ok(f) => return Ok((f, p)),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => i += 1,
            Err(e) => return Err(e),
        }
    }
}

/// 결과 사진 저장 (본문 = 파일 내용). 화면 코드는 폴더를 정할 수 없고 "고른 폴더 / 다운로드" 중에서만 고른다.
#[tauri::command]
async fn save_result(app: AppHandle, request: ipc::Request<'_>) -> Result<String, String> {
    let name: String = header(&request, "x-name")
        .chars()
        .map(|c| if c.is_control() || r#"\/:*?"<>|"#.contains(c) { '_' } else { c })
        .collect();
    let low = name.to_lowercase();
    if ![".jpg", ".png"].iter().any(|e| low.ends_with(e)) {
        return Err("사진 파일만 저장할 수 있어요".into());
    }
    let ipc::InvokeBody::Raw(body) = request.body() else { return Err("파일 내용이 없어요".into()) };
    let dir = if header(&request, "x-picked") == "1" {
        PathBuf::from(out_dir(app.clone()).ok_or("저장 폴더를 찾을 수 없어요. 다시 골라 주세요")?)
    } else {
        app.path().download_dir().map_err(|e| e.to_string())?
    };
    let (mut f, p) = create_unique(&dir, &name).map_err(|e| format!("저장하지 못했어요: {e}"))?;
    if let Err(e) = f.write_all(body) {
        drop(f);
        let _ = std::fs::remove_file(&p);
        return Err(format!("저장하지 못했어요: {e}"));
    }
    Ok(p.file_name().unwrap_or_default().to_string_lossy().into_owned())
}

/// w4k 주소 → 프로그램 폴더의 offline 안에 있는 파일 (AI 엔진·모델·글꼴)
fn offline(app: &AppHandle, uri: &http::Uri) -> http::Response<Vec<u8>> {
    let rel = percent_decode_str(uri.path().trim_start_matches('/')).decode_utf8_lossy().into_owned();
    let rel = Path::new(&rel);
    let ok = rel.components().all(|c| matches!(c, Component::Normal(_)));
    let body = app.path().resource_dir().ok().filter(|_| ok).and_then(|d| std::fs::read(d.join("offline").join(rel)).ok());
    let mime = match rel.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "js" | "mjs" => "text/javascript",
        "wasm" => "application/wasm",
        "css" => "text/css",
        "json" => "application/json",
        "txt" => "text/plain; charset=utf-8",
        "ttf" => "font/ttf",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    };
    let r = http::Response::builder().header("Access-Control-Allow-Origin", "*").header("Content-Type", mime);
    match body {
        Some(b) => r.header("Content-Length", b.len()).body(b),
        None => r.status(404).body(Vec::new()),
    }
    .unwrap()
}

fn main() {
    tauri::Builder::default()
        // 두 번 실행하면 이미 떠 있는 창을 앞으로
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .register_asynchronous_uri_scheme_protocol("w4k", |ctx, req, res| {
            let app = ctx.app_handle().clone();
            std::thread::spawn(move || res.respond(offline(&app, req.uri())));
        })
        .invoke_handler(tauri::generate_handler![
            out_dir,
            pick_dir,
            save_result,
            google::google_login,
            google::google_token,
            google::google_cancel,
            google::google_logout
        ])
        .run(tauri::generate_context!())
        .expect("업스케일러를 시작하지 못했어요");
}
