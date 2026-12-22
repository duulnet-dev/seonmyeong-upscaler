// 프로그램 안에서 하는 구글 로그인 (데스크톱 앱 방식)
// - 처음 한 번: 기본 브라우저에서 구글 로그인 → 이 컴퓨터의 127.0.0.1 로 돌아온 코드를 받아 토큰으로 바꿈
// - 받은 갱신 토큰(refresh token)은 이 컴퓨터의 프로그램 폴더(google.json)에만 보관
// - 그다음부터는 갱신 토큰으로 접근 토큰을 조용히 새로 받아서, 다시 로그인할 일이 없음
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_opener::OpenerExt;

const SCOPE: &str = "https://www.googleapis.com/auth/drive.file";
const AUTH: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";

/// exe 를 만들 때 넣은 데스크톱 클라이언트 정보 (build.rs)
#[derive(Deserialize)]
struct Client {
    client_id: String,
    client_secret: String,
}

fn client() -> Result<Client, String> {
    serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/client.json"))).map_err(|e| e.to_string())
}

/// 로그인을 새로 시작하거나 취소하면 늘어난다: 먼저 기다리던 로그인은 스스로 멈춤
static TURN: AtomicU64 = AtomicU64::new(0);

#[derive(Serialize, Deserialize, Default)]
struct Saved {
    refresh_token: String,
}

#[derive(Serialize)]
pub struct Token {
    access_token: String,
    expires_in: u64,
}

#[derive(Deserialize)]
struct TokenRes {
    access_token: String,
    expires_in: Option<u64>,
    refresh_token: Option<String>,
}

fn file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("google.json"))
}

fn load(app: &AppHandle) -> Option<Saved> {
    let p = file(app).ok()?;
    let s = std::fs::read_to_string(p).ok()?;
    let v: Saved = serde_json::from_str(&s).ok()?;
    if v.refresh_token.is_empty() { None } else { Some(v) }
}

fn agent() -> Result<ureq::Agent, String> {
    let tls = native_tls::TlsConnector::new().map_err(|e| e.to_string())?;
    Ok(ureq::AgentBuilder::new()
        .tls_connector(Arc::new(tls))
        .timeout(Duration::from_secs(20))
        .build())
}

fn random(n: usize) -> String {
    use rand::Rng;
    const CH: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
    let mut r = rand::thread_rng();
    (0..n).map(|_| CH[r.gen_range(0..CH.len())] as char).collect()
}

fn post_token(form: &[(&str, &str)]) -> Result<TokenRes, String> {
    match agent()?.post(TOKEN).send_form(form) {
        Ok(res) => res.into_json::<TokenRes>().map_err(|e| e.to_string()),
        Err(ureq::Error::Status(_, res)) => {
            let body = res.into_string().unwrap_or_default();
            if body.contains("invalid_grant") {
                Err("login".into())
            } else if body.contains("invalid_client") {
                Err("클라이언트 ID 또는 보안 비밀번호가 맞지 않아요. 구글 클라우드에서 「데스크톱 앱」으로 만든 값인지 확인해 주세요.".into())
            } else {
                Err(format!("구글 응답 오류: {body}"))
            }
        }
        Err(e) => Err(format!("인터넷 연결을 확인해 주세요. ({e})")),
    }
}

const DONE_PAGE: &str = "<!doctype html><html lang=ko><meta charset=utf-8><title>선명 AI 업스케일러</title><body style=\"font-family:sans-serif;display:grid;place-items:center;height:90vh;margin:0;background:#f4f2ff;color:#2a2550\"><div style=\"text-align:center\"><h2>업스케일러와 구글 드라이브를 연결했어요</h2><p>이 창은 닫고 업스케일러로 돌아가세요.</p></div></body></html>";
const FAIL_PAGE: &str = "<!doctype html><html lang=ko><meta charset=utf-8><title>선명 AI 업스케일러</title><body style=\"font-family:sans-serif;display:grid;place-items:center;height:90vh;margin:0\"><div style=\"text-align:center\"><h2>연결하지 못했어요</h2><p>업스케일러로 돌아가 다시 시도해 주세요.</p></div></body></html>";

fn reply(stream: &mut std::net::TcpStream, html: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        html.len(),
        html
    );
    let _ = stream.flush();
}

/// 브라우저에서 돌아온 주소(?code=…&state=…)를 기다림 (최대 5분)
fn wait_code(listener: TcpListener, state: &str, turn: u64) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let until = Instant::now() + Duration::from_secs(300);
    while Instant::now() < until {
        if TURN.load(Ordering::SeqCst) != turn {
            return Err("로그인을 취소했어요.".into());
        }
        match listener.accept() {
            Ok((mut stream, _)) => {
                let _ = stream.set_nonblocking(false);
                let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
                let mut line = String::new();
                let _ = BufReader::new(&stream).read_line(&mut line);
                let path = line.split_whitespace().nth(1).unwrap_or("/").to_string();
                let url = match Url::parse(&format!("http://127.0.0.1{path}")) {
                    Ok(u) => u,
                    Err(_) => continue,
                };
                let get = |k: &str| url.query_pairs().find(|(a, _)| a == k).map(|(_, b)| b.into_owned());
                // 우리가 연 로그인에서 돌아온 것이 아니면 무시
                if get("state").as_deref() != Some(state) {
                    reply(&mut stream, "");
                    continue;
                }
                if let Some(err) = get("error") {
                    reply(&mut stream, FAIL_PAGE);
                    return Err(if err == "access_denied" { "구글 연결을 취소했어요.".into() } else { format!("구글 로그인 오류: {err}") });
                }
                if let Some(code) = get("code") {
                    reply(&mut stream, DONE_PAGE);
                    return Ok(code);
                }
                // favicon 같은 다른 요청은 무시
                reply(&mut stream, "");
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(120)),
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("5분 안에 로그인을 마치지 않아 멈췄어요. 다시 눌러 주세요.".into())
}

fn login_blocking(app: AppHandle) -> Result<Token, String> {
    let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
    let Client { client_id, client_secret } = client()?;
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect = format!("http://127.0.0.1:{port}");
    let verifier = random(64);
    let challenge = {
        use base64::Engine;
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
    };
    let state = random(24);
    let url = Url::parse_with_params(
        AUTH,
        &[
            ("client_id", client_id.as_str()),
            ("redirect_uri", redirect.as_str()),
            ("response_type", "code"),
            ("scope", SCOPE),
            ("code_challenge", challenge.as_str()),
            ("code_challenge_method", "S256"),
            ("state", state.as_str()),
            ("access_type", "offline"),
            ("prompt", "consent"),
        ],
    )
    .map_err(|e| e.to_string())?;
    app.opener().open_url(url.as_str(), None::<&str>).map_err(|e| format!("브라우저를 열지 못했어요: {e}"))?;

    let code = wait_code(listener, &state, turn)?;
    let t = post_token(&[
        ("code", code.as_str()),
        ("client_id", client_id.as_str()),
        ("client_secret", client_secret.as_str()),
        ("redirect_uri", redirect.as_str()),
        ("grant_type", "authorization_code"),
        ("code_verifier", verifier.as_str()),
    ])?;
    let refresh = t.refresh_token.clone().unwrap_or_default();
    if refresh.is_empty() {
        return Err("구글이 로그인 유지 값을 주지 않았어요. 다시 연결해 주세요.".into());
    }
    let saved = Saved { refresh_token: refresh };
    std::fs::write(file(&app)?, serde_json::to_string(&saved).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    Ok(Token { access_token: t.access_token, expires_in: t.expires_in.unwrap_or(3600) })
}

fn token_blocking(app: AppHandle) -> Result<Token, String> {
    let s = load(&app).ok_or_else(|| String::from("login"))?;
    let c = client()?;
    let t = post_token(&[
        ("client_id", c.client_id.as_str()),
        ("client_secret", c.client_secret.as_str()),
        ("refresh_token", s.refresh_token.as_str()),
        ("grant_type", "refresh_token"),
    ])?;
    Ok(Token { access_token: t.access_token, expires_in: t.expires_in.unwrap_or(3600) })
}

#[tauri::command]
pub async fn google_login(app: AppHandle) -> Result<Token, String> {
    tauri::async_runtime::spawn_blocking(move || login_blocking(app))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn google_token(app: AppHandle) -> Result<Token, String> {
    tauri::async_runtime::spawn_blocking(move || token_blocking(app)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn google_has_login(app: AppHandle) -> bool {
    load(&app).is_some()
}

#[tauri::command]
pub fn google_cancel() {
    TURN.fetch_add(1, Ordering::SeqCst);
}

/// 이 프로그램에서만 끊는다. 같은 구글 연결을 쓰는 다른 앱까지 끊기므로 revoke 는 하지 않는다.
#[tauri::command]
pub fn google_logout(app: AppHandle) -> Result<(), String> {
    TURN.fetch_add(1, Ordering::SeqCst);
    match std::fs::remove_file(file(&app)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}
