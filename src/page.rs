//! JSONBro inside a web page, without a program behind it: what `server.rs` is to the others,
//! as WebAssembly. `ui/src/page/worker.ts` is the other side.
//!
//! Texts go in and out through one place. The page asks for `room` and writes there what the
//! next call takes. A call that has a text to give returns how many bytes it has, and
//! `given` says where they are.
//!
//! After a panic the instance must be thrown away: there is no other thread to survive it.

use crate::api::App;
use crate::files;
use crate::history::History;
use crate::settings;
use crate::wire::Reply;
use std::cell::{OnceCell, RefCell};
use std::path::PathBuf;

mod browser {
    #[link(wasm_import_module = "page")]
    unsafe extern "C" {
        /// Milliseconds since 1970.
        pub safe fn now() -> f64;
        /// Say in the console what went wrong. Takes UTF-8.
        pub fn report(text: *const u8, bytes: usize);
    }
}
pub use browser::now;

thread_local! {
    static APP: OnceCell<App> = const { OnceCell::new() };
    static TEXT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Make room for a text, and say where.
#[unsafe(no_mangle)]
extern "C" fn room(bytes: usize) -> *mut u8 {
    TEXT.with_borrow_mut(|text| {
        *text = vec![0; bytes];
        text.as_mut_ptr()
    })
}

/// Where the text is that the last call has given.
#[unsafe(no_mangle)]
extern "C" fn given() -> *const u8 {
    TEXT.with_borrow(|text| text.as_ptr())
}

fn give(text: Vec<u8>) -> usize {
    let bytes = text.len();
    TEXT.set(text);
    bytes
}

/// What the browser keeps, by the numbers that `worker.ts` has for them.
fn file(number: u32) -> Option<PathBuf> {
    match number {
        0 => settings::default_file(),
        _ => History::default_file(),
    }
}

/// Take a file as the browser has it: before the start, and when another tab changed it.
#[unsafe(no_mangle)]
extern "C" fn load(number: u32) {
    let text = String::from_utf8_lossy(&TEXT.take()).into_owned();
    if let Some(file) = file(number) {
        files::load(file, text);
    }
}

/// Give a file that changed. Zero if it did not.
#[unsafe(no_mangle)]
extern "C" fn changed(number: u32) -> usize {
    let text = file(number).and_then(|file| files::take_new(&file));
    text.map_or(0, |text| give(text.into_bytes()))
}

/// Start, with answers that count on from `after`. The page ignores those that seem older
/// than what it has, and may have had another instance before.
#[unsafe(no_mangle)]
extern "C" fn start(after: f64) {
    std::panic::set_hook(Box::new(|panic| {
        let text = panic.to_string();
        // SAFETY: the page only reads the text, and does it before this returns.
        unsafe { browser::report(text.as_ptr(), text.len()) };
    }));
    APP.with(|app| app.get_or_init(|| App::new(None)).count_from(after as u64));
}

/// Do the command that was written, and give the reply.
#[unsafe(no_mangle)]
extern "C" fn answer() -> usize {
    let command = serde_json::from_slice(&TEXT.take());
    let reply = match command {
        Ok(command) => APP.with(|app| app.get().expect("started").answer(command)),
        Err(error) => Reply {
            error: Some(error.to_string()),
            ..Reply::default()
        },
    };
    give(serde_json::to_vec(&reply).expect("a reply is JSON"))
}

/// Put what was typed last into the history. The page may be about to go.
#[unsafe(no_mangle)]
extern "C" fn finish() {
    APP.with(|app| {
        if let Some(app) = app.get() {
            app.keep_typed();
        }
    });
}
