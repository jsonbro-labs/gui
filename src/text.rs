//! Text as it is shown: safe to print, and cut to size.

use jsonbro_core::JsString;
use unicode_width::UnicodeWidthChar;

/// Text without characters that have no picture.
pub fn printable(text: &str) -> String {
    text.replace(char::is_control, "\u{fffd}")
}

/// A character as it can be shown, and the columns it takes.
fn shown(character: char) -> (char, usize) {
    match character.width() {
        Some(width) => (character, width),
        None if character == '\t' => (' ', 1),
        None => (char::REPLACEMENT_CHARACTER, 1),
    }
}

/// Decode UTF-16 for display.
pub fn decode(text: &[u16]) -> impl Iterator<Item = char> + '_ {
    char::decode_utf16(text.iter().copied()).map(|unit| unit.unwrap_or(char::REPLACEMENT_CHARACTER))
}

/// Columns a character takes in a font of one width.
pub fn columns(character: char) -> usize {
    shown(character).1
}

/// Columns a string takes.
pub fn width(text: &str) -> usize {
    text.chars().map(columns).sum()
}

/// The start of a text, with a mark if something is missing. Reads no further than needed.
pub fn fit_start(text: impl Iterator<Item = char>, room: usize) -> String {
    let mut out = String::new();
    let mut used = 0;
    // Where to cut to leave a column for the mark.
    let mut cut = 0;
    for character in text {
        let (glyph, glyph_width) = shown(character);
        if used + glyph_width > room {
            out.truncate(cut);
            if room > 0 {
                out.push('…');
            }
            return out;
        }
        out.push(glyph);
        used += glyph_width;
        if used < room {
            cut = out.len();
        }
    }
    out
}

/// A property name with JSON's escapes, and without its quotes unless it is empty.
pub fn name(key: &JsString) -> String {
    let json = key.to_json();
    if json.len() == 2 {
        return json;
    }
    printable(&json[1..json.len() - 1])
}

/// A size in bytes, rounded for reading.
pub fn size(bytes: u64) -> String {
    match bytes {
        0..1024 => format!("{bytes} B"),
        1024..1_048_576 => format!("{} KB", bytes / 1024),
        _ => format!("{:.1} MB", bytes as f64 / 1_048_576.0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_is_cut_to_columns() {
        assert_eq!(fit_start("abc".chars(), 3), "abc");
        assert_eq!(fit_start("abcd".chars(), 3), "ab…");
        assert_eq!(fit_start("日本語".chars(), 4), "日…");
        assert_eq!(fit_start("a\u{1b}\tb".chars(), 9), "a\u{fffd} b");
    }

    #[test]
    fn names_lose_their_quotes_unless_empty() {
        assert_eq!(name(&"a\"b".into()), "a\\\"b");
        assert_eq!(name(&"".into()), "\"\"");
    }
}
