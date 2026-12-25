//! JSONBro in a browser, for working on the UI and for its tests:
//! `jsonbro-web [--port PORT] [FILE [OTHER]]`.

use std::path::PathBuf;
use std::process::ExitCode;

#[tokio::main]
async fn main() -> ExitCode {
    let mut arguments = std::env::args_os().skip(1);
    let mut port = 0;
    let mut paths = Vec::new();
    while let Some(argument) = arguments.next() {
        if argument != "--port" {
            paths.push(PathBuf::from(argument));
            continue;
        }
        let value = arguments
            .next()
            .and_then(|value| value.to_str()?.parse().ok());
        let Some(value) = value else {
            eprintln!("--port needs a number up to 65535");
            return ExitCode::from(2);
        };
        port = value;
    }
    match jsonbro_gui::start(&paths, port, None).await {
        Ok(running) => {
            println!("serving {}", running.url);
            let _ = tokio::signal::ctrl_c().await;
            running.finish();
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("Cannot serve on port {port}: {error}");
            ExitCode::FAILURE
        }
    }
}
