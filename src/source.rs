//! The text a document was read from, wrapped to the width there is.

use crate::text::{columns, decode};
use serde::Serialize;

/// The rows of one text at one width.
#[derive(Default)]
pub struct Wrapped {
    /// Start of each row and its line number.
    rows: Vec<(u32, u32)>,
    /// The width they were made for.
    width: usize,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct SourceRow {
    /// The number of the line, on the first of its rows.
    pub line: Option<u32>,
    /// Position of its first UTF-16 unit in the text.
    pub start: usize,
    pub text: String,
}

impl Wrapped {
    /// Break the text into rows, unless that was done for this width already.
    pub fn wrap(&mut self, text: &[u16], width: usize) {
        let width = width.max(2);
        if self.width == width {
            return;
        }
        self.width = width;
        self.rows = vec![(0, 1)];
        let (mut at, mut column, mut line) = (0, 0, 1);
        for character in decode(text) {
            let glyph_width = columns(character);
            if character != '\n' && column + glyph_width > width {
                self.rows.push((at, line));
                column = 0;
            }
            at += character.len_utf16() as u32;
            column += glyph_width;
            if character == '\n' {
                line += 1;
                self.rows.push((at, line));
                column = 0;
            }
        }
    }

    pub fn count(&self) -> usize {
        self.rows.len()
    }

    /// The row a position is on.
    pub fn row_of(&self, offset: usize) -> usize {
        let after = self.rows.partition_point(|row| row.0 as usize <= offset);
        after.saturating_sub(1)
    }

    pub fn rows(&self, text: &[u16], start: usize, end: usize) -> Vec<SourceRow> {
        (start..end.min(self.rows.len()))
            .map(|at| {
                let (start, line) = self.rows[at];
                let next = self.rows.get(at + 1);
                let end = next.map_or(text.len(), |next| next.0 as usize);
                let is_first = at == 0 || self.rows[at - 1].1 != line;
                let start = start as usize;
                SourceRow {
                    line: is_first.then_some(line),
                    start,
                    text: decode(&text[start..end]).filter(|c| *c != '\n').collect(),
                }
            })
            .collect()
    }
}

/// How long the word, string or sign at the start of a text is.
pub fn extent(text: &[u16]) -> usize {
    let is_word = |unit: &u16| {
        char::from_u32((*unit).into()).is_none_or(|c| c.is_alphanumeric() || "+-._$".contains(c))
    };
    match text.first() {
        None => 0,
        Some(&quote @ (0x22 | 0x27)) => {
            let mut escaped = false;
            let end = text[1..].iter().position(|&unit| {
                let is_end = !escaped && unit == quote || unit == 10;
                escaped = !escaped && unit == 0x5c;
                is_end
            });
            end.map_or(text.len(), |end| end + 2)
        }
        Some(_) => text.iter().take_while(|unit| is_word(unit)).count().max(1),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn units(text: &str) -> Vec<u16> {
        text.encode_utf16().collect()
    }

    #[test]
    fn text_is_wrapped_and_lines_keep_their_numbers() {
        let mut wrapped = Wrapped::default();
        let text = units("abcdef\n日本語\n");
        wrapped.wrap(&text, 4);
        let rows = wrapped.rows(&text, 0, 99);
        let shown: Vec<_> = rows
            .iter()
            .map(|row| (row.line, row.start, row.text.as_str()))
            .collect();
        assert_eq!(
            shown,
            [
                (Some(1), 0, "abcd"),
                (None, 4, "ef"),
                (Some(2), 7, "日本"),
                (None, 9, "語"),
                (Some(3), 11, "")
            ]
        );
        assert_eq!((wrapped.row_of(0), wrapped.row_of(9)), (0, 3));
        assert_eq!(wrapped.row_of(999), 4);
    }

    #[test]
    fn what_starts_somewhere_is_lit_as_a_whole() {
        let at = |text: &str| extent(&units(text));
        assert_eq!(at(r#""a\"b": 1"#), 6);
        assert_eq!(at("'it"), 3);
        assert_eq!(at("-1.5e+3, 2"), 7);
        assert_eq!(at("True}"), 4);
        assert_eq!((at("{}"), at("")), (1, 0));
    }
}
