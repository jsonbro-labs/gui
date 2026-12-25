//! The UI and its commands over HTTP, for this user on this computer only.
//!
//! The server reads files on request. So it listens on the loopback address, answers only to
//! that name (a web page elsewhere cannot drive it, even through DNS rebinding), and takes
//! commands only with a key that is new for each start (other users of the computer cannot
//! drive it either).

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
    /// What this server is called, such as `127.0.0.1:7878`.
    pub hosts: Vec<String>,
    pub key: String,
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
    if is_meant(request.headers(), &served.hosts) {
        return next.run(request).await;
    }
    (StatusCode::FORBIDDEN, "Not from here").into_response()
}

fn is_meant(headers: &HeaderMap, hosts: &[String]) -> bool {
    let is_ours = |host: &str| hosts.iter().any(|ours| ours == host);
    let named = |name| {
        headers
            .get(name)
            .map(|value| value.to_str().unwrap_or_default())
    };
    let page = |origin: &str| origin.strip_prefix("http://").is_some_and(is_ours);
    named(header::HOST).is_some_and(is_ours) && named(header::ORIGIN).is_none_or(page)
}

async fn api(State(served): State<Served>, headers: HeaderMap, body: Bytes) -> Response {
    let key = headers.get("x-jsonbro-key");
    if key.is_none_or(|key| key.as_bytes() != served.key.as_bytes()) {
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
        let hosts = ["127.0.0.1:80".to_owned()];
        let is_meant = |host, origin| is_meant(&headers(host, origin), &hosts);
        assert!(is_meant("127.0.0.1:80", None));
        assert!(is_meant("127.0.0.1:80", Some("http://127.0.0.1:80")));
        assert!(!is_meant("evil.example", None));
        for origin in ["http://evil.example", "http://127.0.0.1:81", "null"] {
            assert!(!is_meant("127.0.0.1:80", Some(origin)), "{origin}");
        }
        assert!(!super::is_meant(&HeaderMap::new(), &hosts));
    }

    #[tokio::test]
    async fn commands_need_the_key() {
        let served = Served {
            app: Arc::new(App::new(None)),
            hosts: Vec::new(),
            key: "secret".into(),
        };
        let send = |key: Option<&str>, body: &'static str| {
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
        assert_eq!(send(None, command).await.status(), StatusCode::FORBIDDEN);
        assert_eq!(
            send(Some("secre"), command).await.status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(send(Some("secret"), command).await.status(), StatusCode::OK);
        assert_eq!(
            send(Some("secret"), "{}").await.status(),
            StatusCode::BAD_REQUEST
        );
    }
}
