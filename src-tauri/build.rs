// 구글 로그인용 데스크톱 클라이언트 정보는 git 에 올리지 않는 client.json 에서 읽어 exe 안에 넣는다
fn main() {
    println!("cargo:rerun-if-changed=client.json");
    println!("cargo:rerun-if-env-changed=W4K_WWW_STAMP");
    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("client.json");
    let s = std::fs::read_to_string("client.json").expect("src-tauri/client.json 이 없어요 (README 참고)");
    std::fs::write(out, s).unwrap();
    tauri_build::build()
}
