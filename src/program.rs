//! Starting the server, for a program that shows the UI or leaves it to a browser.

use crate::api::App;
use crate::{Shell, server};
use std::io;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::sync::Arc;

/// A server, for as long as the program runs.
#[derive(Clone)]
pub struct Running {
    /// Where the UI is. Whoever has it can use this program.
    pub url: String,
    app: Arc<App>,
}

impl Running {
    /// Whether changes were applied to a document and not saved.
    pub fn unsaved(&self) -> bool {
        self.app.unsaved()
    }

    /// Put what was typed last into the history, before the program ends.
    pub fn finish(&self) {
        self.app.keep_typed();
    }

    /// Open files the system asks for. The UI has to look at the state after it.
    pub fn open(&self, paths: &[PathBuf]) {
        self.app.open_first(paths);
    }
}

/// Where to serve, and to whom.
pub struct Access {
    pub address: IpAddr,
    /// Any free one if it is 0.
    pub port: u16,
    /// Whether to do without the key in the address. Only for a container, which has no
    /// files but its own, and decides itself who gets to this port.
    pub open: bool,
}

impl Default for Access {
    /// For whoever started this program, on this computer.
    fn default() -> Self {
        Self {
            address: Ipv4Addr::LOCALHOST.into(),
            port: 0,
            open: false,
        }
    }
}

/// Serve the UI. Needs a runtime.
pub async fn start(
    paths: &[PathBuf],
    access: Access,
    shell: Option<Box<dyn Shell>>,
) -> io::Result<Running> {
    let app = Arc::new(App::new(shell));
    app.open_first(paths);
    let address = SocketAddr::from((access.address, access.port));
    let listener = tokio::net::TcpListener::bind(address).await?;
    let port = listener.local_addr()?.port();
    let key = new_key()?;
    let url = match access.open {
        true => format!("http://localhost:{port}/"),
        false => format!("http://127.0.0.1:{port}/?key={key}"),
    };
    let served = server::Served {
        app: Arc::clone(&app),
        port,
        key,
        open: access.open,
    };
    tokio::spawn(async move { axum::serve(listener, server::router(served)).await });
    Ok(Running { url, app })
}

fn new_key() -> io::Result<String> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}
