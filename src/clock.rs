//! The time. A page has no clock of its own, and asks the browser.

use std::time::Duration;

#[cfg(not(target_family = "wasm"))]
pub use std::time::Instant;

/// `std::time::Instant` as far as it is needed here. The real one panics in a page.
#[cfg(target_family = "wasm")]
pub struct Instant(Duration);
#[cfg(target_family = "wasm")]
impl Instant {
    pub fn now() -> Self {
        Self(since_1970())
    }
    pub fn elapsed(&self) -> Duration {
        since_1970().saturating_sub(self.0)
    }
}

pub fn since_1970() -> Duration {
    #[cfg(target_family = "wasm")]
    return Duration::from_millis(crate::page::now() as u64);
    #[cfg(not(target_family = "wasm"))]
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
}
