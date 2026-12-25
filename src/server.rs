//! The UI and its commands over HTTP, for this user on this computer only.
//!
//! The server reads files on request. So it answers only to the names of this computer (a web
//! page elsewhere cannot drive it, even through DNS rebinding), and takes commands only with
//! a key that is new for each start (other users of the computer cannot drive it either).
//!
//! In a container the key would only be in the way, and the port is another one outside. The
//! files are the container's own there, and `Served::open` goes without both.

use crate::api::App;
use crate::wire::Command;
use axum::{
    Json, Router,
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, Request, State},
    http::{HeaderMap, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::post,
};
use rust_embed::RustEmbed;
use std::sync::Arc;

/// Most bytes of a command. Files are read here, so only dropped and pasted text is long.
const MAX_BODY: usize = 256 * 1024 * 1024;

/// Nothing is loaded from elsewhere. CodeMirror puts its styles into the page.
const POLICY: &str = "default-src 'self'; style-src 'self' 'unsafe-inline'; \
    img-src 'self' data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; \
    form-action 'none'; frame-ancestors 'none'";

#[derive(RustEmbed)]
#[folder = "ui/dist/"]
struct Assets;

#[derive(Clone)]
pub struct Served {
    pub app: Arc<App>,
    /// Where this server is found.
    pub port: u16,
    pub key: String,
    /// Whether to do without the key, and to be found at any port.
    pub open: bool,
}

pub fn router(served: Served) -> Router {
    Router::new()
        .route("/api", post(api))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .fallback(asset)
        .layer(middleware::from_fn_with_state(served.clone(), guard))
        .with_state(served)
}

/// Turn away what did not mean this server, or comes from a page of another one.
async fn guard(State(served): State<Served>, request: Request, next: Next) -> Response {
    if is_meant(request.headers(), (!served.open).then_some(served.port)) {
        return next.run(request).await;
    }
    let why = "JSONBro only answers at localhost, and only to its own page";
    (StatusCode::FORBIDDEN, why).into_response()
}

/// Whether this is for this computer, at this port if there is one, and not from the page of
/// another server.
fn is_meant(headers: &HeaderMap, port: Option<u16>) -> bool {
    let named = |name| {
        headers
            .get(name)
            .map(|value| value.to_str().unwrap_or_default())
    };
    let Some(host) = named(header::HOST) else {
        return false;
    };
    // Browsers leave out port 80.
    let (name, at) = host.rsplit_once(':').unwrap_or((host, "80"));
    let is_ours = matches!(name, "localhost" | "127.0.0.1")
        && at
            .parse()
            .is_ok_and(|at: u16| port.is_none_or(|port| port == at));
    let is_own = |origin: &str| origin.strip_prefix("http://") == Some(host);
    is_ours && named(header::ORIGIN).is_none_or(is_own)
}

async fn api(State(served): State<Served>, headers: HeaderMap, body: Bytes) -> Response {
    // Without a key the header still has to be there: the page of another server cannot send
    // one unless this server agrees, which it never does.
    let key = headers.get("x-jsonbro-key");
    if key.is_none_or(|key| !served.open && key.as_bytes() != served.key.as_bytes()) {
        return (StatusCode::FORBIDDEN, "Open JSONBro again").into_response();
    }
    // Reading a large document takes a while, and a dialog as long as the user does.
    let answer = tokio::task::spawn_blocking(move || {
        serde_json::from_slice::<Command>(&body)
            .map(|command| served.app.answer(command))
            .map_err(|error| error.to_string())
    });
    match answer.await {
        Ok(Ok(reply)) => Json(reply).into_response(),
        Ok(Err(error)) => (StatusCode::BAD_REQUEST, error).into_response(),
        Err(_) => (StatusCode::INTERNAL_SERVER_ERROR, "That went wrong").into_response(),
    }
}

async fn asset(uri: Uri) -> Response {
    let path = match uri.path().trim_start_matches('/') {
        "" => "index.html",
        path => path,
    };
    let Some(file) = Assets::get(path) else {
        let why = match path {
            "index.html" => "The UI is not built. Run `pnpm build` and build this again.",
            _ => "Not found",
        };
        return (StatusCode::NOT_FOUND, why).into_response();
    };
    // Vite names bundles by their content.
    let cache = match path.starts_with("assets/") {
        true => "public, max-age=31536000, immutable",
        false => "no-cache",
    };
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let headers = [
        (header::CONTENT_TYPE, mime.as_ref()),
        (header::CACHE_CONTROL, cache),
        (header::CONTENT_SECURITY_POLICY, POLICY),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        // The key is in the address.
        (header::REFERRER_POLICY, "no-referrer"),
    ];
    (headers, Body::from(file.data)).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn headers(host: &str, origin: Option<&str>) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, host.parse().unwrap());
        if let Some(origin) = origin {
            headers.insert(header::ORIGIN, origin.parse().unwrap());
        }
        headers
    }

    #[test]
    fn only_this_server_is_answered_for() {
        let is_meant = |host, origin| is_meant(&headers(host, origin), Some(81));
        assert!(is_meant("127.0.0.1:81", None));
        assert!(is_meant("localhost:81", Some("http://localhost:81")));
        for host in [
            "evil.example",
            "evil.example:81",
            "localhost",
            "127.0.0.1:82",
        ] {
            assert!(!is_meant(host, None), "{host}");
        }
        for origin in ["http://evil.example", "http://127.0.0.1:82", "null"] {
            assert!(!is_meant("127.0.0.1:81", Some(origin)), "{origin}");
        }
        assert!(!super::is_meant(&HeaderMap::new(), Some(81)));
    }

    #[test]
    fn an_open_server_is_found_at_any_port_of_this_computer() {
        let is_meant = |host, origin| is_meant(&headers(host, origin), None);
        assert!(is_meant("localhost", Some("http://localhost")));
        assert!(is_meant("localhost:9000", Some("http://localhost:9000")));
        assert!(!is_meant("localhost:9000", Some("http://localhost:3000")));
        for host in [
            "evil.example:7878",
            "192.168.1.5:7878",
            "localhost.evil.example",
        ] {
            assert!(!is_meant(host, None), "{host}");
        }
    }

    #[tokio::test]
    async fn commands_need_the_key() {
        let mut served = Served {
            app: Arc::new(App::new(None)),
            port: 0,
            key: "secret".into(),
            open: false,
        };
        let send = |served: &Served, key: Option<&str>, body: &'static str| {
            let mut headers = HeaderMap::new();
            if let Some(key) = key {
                headers.insert("x-jsonbro-key", key.parse().unwrap());
            }
            api(
                State(served.clone()),
                headers,
                Bytes::from_static(body.as_bytes()),
            )
        };
        let command = r#"{"command": "state"}"#;
        for (key, status) in [
            (None, StatusCode::FORBIDDEN),
            (Some("secre"), StatusCode::FORBIDDEN),
            (Some("secret"), StatusCode::OK),
        ] {
            assert_eq!(send(&served, key, command).await.status(), status);
        }
        let status = send(&served, Some("secret"), "{}").await.status();
        assert_eq!(status, StatusCode::BAD_REQUEST);

        served.open = true;
        let status = send(&served, None, command).await.status();
        assert_eq!(status, StatusCode::FORBIDDEN);
        assert_eq!(
            send(&served, Some(""), command).await.status(),
            StatusCode::OK
        );
    }
}
