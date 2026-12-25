//! The UI (`ui/dist`, made by `pnpm build`) is compiled into the program. Without it the
//! folder is empty, and the server says how to build it.
fn main() {
    let dist = std::path::Path::new("ui/dist");
    if !dist.exists() {
        let _ = std::fs::create_dir_all(dist);
    }
    println!("cargo:rerun-if-changed=ui/dist");
    #[cfg(feature = "desktop")]
    tauri_build::build();
}
