//! JSONBro in a browser: what the Docker image runs, and for working on the UI and its tests.

use jsonbro_gui::Access;
use std::ffi::OsString;
use std::path::PathBuf;
use std::process::ExitCode;

const USAGE: &str = "\
JSONBro in a browser. Opens one file, or compares two.

Usage: jsonbro-web [--port PORT] [--listen ADDRESS] [--no-key] [FILE [OTHER]]

  --port PORT       Where to serve. Any free port if it is left out
  --listen ADDRESS  127.0.0.1 if it is left out, which only this computer reaches
  --no-key          Do without the key in the address. Whoever reaches the port can then
                    use this program and the files it can read. Made for a container";

#[tokio::main]
async fn main() -> ExitCode {
    let arguments: Vec<_> = std::env::args_os().skip(1).collect();
    if arguments.iter().any(|argument| argument == "--help") {
        println!("{USAGE}");
        return ExitCode::SUCCESS;
    }
    if arguments.iter().any(|argument| argument == "--version") {
        println!("jsonbro-web {}", env!("CARGO_PKG_VERSION"));
        return ExitCode::SUCCESS;
    }
    let (access, paths) = match read(arguments) {
        Ok(read) => read,
        Err(error) => {
            eprintln!("{error}\n\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    let place = (access.address, access.port);
    match jsonbro_gui::start(&paths, access, None).await {
        Ok(running) => {
            println!("serving {}", running.url);
            asked_to_end().await;
            running.finish();
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("Cannot serve on {}, port {}: {error}", place.0, place.1);
            ExitCode::FAILURE
        }
    }
}

fn read(arguments: Vec<OsString>) -> Result<(Access, Vec<PathBuf>), String> {
    let (mut access, mut paths) = (Access::default(), Vec::new());
    let mut arguments = arguments.into_iter();
    while let Some(argument) = arguments.next() {
        let mut value = || arguments.next()?.into_string().ok();
        match argument.to_str() {
            Some("--port") => {
                let port = value().and_then(|port| port.parse().ok());
                access.port = port.ok_or("--port needs a number up to 65535")?;
            }
            Some("--listen") => {
                let address = value().and_then(|address| address.parse().ok());
                access.address = address.ok_or("--listen needs an address such as 127.0.0.1")?;
            }
            Some("--no-key") => access.open = true,
            Some(option) if option.starts_with("--") => {
                return Err(format!("There is no option {option}"));
            }
            _ => paths.push(argument.into()),
        }
    }
    Ok((access, paths))
}

/// Wait for Ctrl+C, or for the signal that `docker stop` sends.
async fn asked_to_end() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut end) = signal(SignalKind::terminate()) {
            tokio::select! {
                _ = tokio::signal::ctrl_c() => {}
                _ = end.recv() => {}
            }
            return;
        }
    }
    let _ = tokio::signal::ctrl_c().await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn options_and_files_are_told_apart() {
        let read = |line: &str| read(line.split(' ').map(OsString::from).collect());
        let (access, paths) = read("--port 80 a.json --listen 0.0.0.0 --no-key b.json").unwrap();
        assert_eq!((access.port, access.open), (80, true));
        assert!(access.address.is_unspecified());
        assert_eq!(paths, ["a.json", "b.json"].map(PathBuf::from));
        let (access, _) = read("a.json").unwrap();
        assert!(access.address.is_loopback() && !access.open);
        for wrong in ["--port", "--port x", "--listen here", "--keyless"] {
            assert!(read(wrong).is_err(), "{wrong}");
        }
    }
}
