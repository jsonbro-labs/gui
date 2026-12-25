//! Comparing two documents and applying chosen changes to the first.

use crate::clock::Instant;
use crate::document::{Loaded, Reading};
use crate::outline::Outline;
use crate::text::{fit_start, printable, width};
use jsonbro_core::{
    Change, ClosingLines, CoreError, DiffOperation, DiffOptions, JsString, NodeKind, ParseOptions,
    PathSegment, Scalar, Value, ValueRef, apply, compare, format, format_number, format_path,
    parse_utf16, project_value,
};
use serde::{Deserialize, Serialize};
use std::ops::Range;
use std::sync::Arc;
use std::time::Duration;

/// Most changes to look for when painting all of them.
const MAX_PAINTED: usize = 1000;
const MAX_PAINTING: Duration = Duration::from_millis(150);

/// One of the two documents.
pub struct Side {
    pub loaded: Loaded,
    value: Value,
    /// What is on view. It has each property once, unlike the text it was read from.
    pub outline: Outline,
    /// Whether `value` holds changes from an earlier comparison.
    is_merged: bool,
}
impl Side {
    fn new(loaded: Loaded, how: Reading) -> Result<Self, CoreError> {
        // Formatted text needs no repairs and holds the records of all lines.
        let text = loaded.formatted.text().units();
        let value = project_value(&parse_utf16(text, &ParseOptions::default())?)?;
        Ok(Self {
            outline: outline(&value, how)?,
            loaded,
            value,
            is_merged: false,
        })
    }
}

fn outline(value: &Value, how: Reading) -> Result<Outline, CoreError> {
    let formatted = format(&value.to_document()?, &how.format())?;
    Outline::new(Arc::new(formatted), ClosingLines::Show)
}

/// What was decided about a change.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Pending,
    Applied,
    Rejected,
}

/// Which changes are listed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Filter {
    All,
    Added,
    Removed,
    Modified,
}
impl Filter {
    /// The one that lists only changes like this.
    pub fn of(change: &Change) -> Self {
        match change {
            Change::Added { .. } => Self::Added,
            Change::Removed { .. } => Self::Removed,
            Change::Modified { .. } => Self::Modified,
        }
    }
    fn takes(self, change: &Change) -> bool {
        self == Self::All || self == Self::of(change)
    }
}

/// Which of the two documents.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pane {
    Original,
    Modified,
}

/// Lines of a document, and the kind of change they belong to.
pub type Painted = Vec<(Range<usize>, Filter)>;

pub struct Comparison {
    pub original: Option<Side>,
    pub modified: Option<Side>,
    pub changes: Vec<DiffOperation>,
    pub states: Vec<State>,
    pub filter: Filter,
    /// Positions of the listed changes.
    pub listed: Vec<usize>,
    /// Position in `listed`.
    pub selected: usize,
    pub strict: bool,
    align_budget: usize,
    how: Reading,
    /// The original with the applied changes in it, if there are any.
    merged: Option<Value>,
    /// Whether changes were applied and not saved since.
    pub unsaved: bool,
    /// Lines of the selected change, in the original and in the modified document.
    pub marks: [Option<Range<usize>>; 2],
}

impl Comparison {
    pub fn new(strict: bool, align_budget: usize, how: Reading) -> Self {
        Self {
            original: None,
            modified: None,
            changes: Vec::new(),
            states: Vec::new(),
            filter: Filter::All,
            listed: Vec::new(),
            selected: 0,
            strict,
            align_budget,
            how,
            merged: None,
            unsaved: false,
            marks: [None, None],
        }
    }

    pub fn is_ready(&self) -> bool {
        self.original.is_some() && self.modified.is_some()
    }

    /// Put a document on one side, and compare if there is one on both.
    pub fn set(&mut self, pane: Pane, loaded: Loaded) -> Result<(), CoreError> {
        let side = Some(Side::new(loaded, self.how)?);
        match pane {
            Pane::Modified => self.modified = side,
            _ => {
                self.original = side;
                self.merged = None;
                self.unsaved = false;
            }
        }
        self.compare()
    }

    /// Use another indent and another budget. The budget counts from the next comparison.
    pub fn configure(&mut self, how: Reading, align_budget: usize) -> Result<(), CoreError> {
        self.align_budget = align_budget;
        if self.how.indent == how.indent {
            return Ok(());
        }
        self.how = how;
        if let Some(side) = &mut self.original {
            let value = self.merged.as_ref().unwrap_or(&side.value);
            side.outline.document = outline(value, how)?.document;
        }
        if let Some(side) = &mut self.modified {
            side.outline.document = outline(&side.value, how)?.document;
        }
        Ok(())
    }

    /// Have the two documents change places, as they were read. Drops applied changes.
    pub fn swap(&mut self) -> Result<(), CoreError> {
        let again = |side: Option<Side>, how| side.map(|side| Side::new(side.loaded, how));
        let original = again(self.original.take(), self.how).transpose()?;
        let modified = again(self.modified.take(), self.how).transpose()?;
        (self.original, self.modified) = (modified, original);
        self.merged = None;
        self.unsaved = false;
        self.compare()
    }

    /// Take the document off one side. The other one stays.
    pub fn remove(&mut self, pane: Pane) -> Result<(), CoreError> {
        match pane {
            Pane::Modified => self.modified = None,
            _ => {
                self.original = None;
                self.merged = None;
                self.unsaved = false;
            }
        }
        self.marks = [None, None];
        self.compare()
    }

    /// Compare again. Changes that were applied are part of the original from then on.
    pub fn compare(&mut self) -> Result<(), CoreError> {
        self.changes.clear();
        if let (Some(original), Some(modified)) = (&mut self.original, &self.modified) {
            if let Some(merged) = self.merged.take() {
                original.value = merged;
                original.is_merged = true;
            }
            let options = DiffOptions {
                strict: self.strict,
                array_align_budget: self.align_budget,
                ..DiffOptions::default()
            };
            self.changes = compare(&original.value, &modified.value, &options)?;
        }
        self.states = vec![State::Pending; self.changes.len()];
        self.list(self.filter)
    }

    /// Choose which changes to list.
    pub fn list(&mut self, filter: Filter) -> Result<(), CoreError> {
        let current = self.listed.get(self.selected).copied().unwrap_or(0);
        self.filter = filter;
        let all = self.changes.iter().enumerate();
        self.listed = all
            .filter(|(_, operation)| filter.takes(&operation.change))
            .map(|(at, _)| at)
            .collect();
        let next = self.listed.partition_point(|&at| at < current);
        self.select(next)
    }

    /// How many changes a filter lists.
    pub fn count(&self, filter: Filter) -> usize {
        let all = self.changes.iter();
        all.filter(|operation| filter.takes(&operation.change))
            .count()
    }

    pub fn applied(&self) -> usize {
        let applied = |state: &&State| **state == State::Applied;
        self.states.iter().filter(applied).count()
    }

    /// The selected change.
    pub fn current(&self) -> Option<&DiffOperation> {
        self.changes.get(*self.listed.get(self.selected)?)
    }

    /// Select a listed change, or the last one, and show it on both sides.
    pub fn select(&mut self, position: usize) -> Result<(), CoreError> {
        self.selected = position.min(self.listed.len().saturating_sub(1));
        self.marks = [None, None];
        let Some(&at) = self.listed.get(self.selected) else {
            return Ok(());
        };
        let paths = [self.path_in_original(at), self.path_in_modified(at)];
        let sides = [&mut self.original, &mut self.modified];
        for ((path, side), mark) in paths.into_iter().zip(sides).zip(&mut self.marks) {
            let Some(side) = side else { continue };
            let outline = &mut side.outline;
            for depth in (0..=path.len()).rev() {
                if let Some(line) = outline.document.line_for_path(&path[..depth])? {
                    outline.go_to(line)?;
                    // Mark the value itself, not the container it is missing from.
                    *mark = (depth == path.len())
                        .then(|| outline.lines_of(line))
                        .transpose()?;
                    break;
                }
            }
        }
        let is_there = self.is_there(at);
        for (mark, is_there) in self.marks.iter_mut().zip(is_there) {
            *mark = mark.take().filter(|_| is_there);
        }
        Ok(())
    }

    /// Whether a change can be seen on each side. A missing value cannot.
    fn is_there(&self, at: usize) -> [bool; 2] {
        match (&self.changes[at].change, self.states[at]) {
            (Change::Added { .. }, State::Pending | State::Rejected) => [false, true],
            (Change::Removed { .. }, State::Applied) => [false, false],
            (Change::Removed { .. }, _) => [true, false],
            _ => [true, true],
        }
    }

    /// The lines of the listed changes on each side, in order. Only of as many as can be
    /// found without making the user wait, because every one is looked for from the root.
    pub fn paint(&self) -> Result<[Painted; 2], CoreError> {
        let mut painted = [Vec::new(), Vec::new()];
        let began = Instant::now();
        for &at in self.listed.iter().take(MAX_PAINTED) {
            if began.elapsed() > MAX_PAINTING {
                break;
            }
            let paths = [self.path_in_original(at), self.path_in_modified(at)];
            let sides = [&self.original, &self.modified].into_iter().zip(paths);
            for (((side, path), is_there), out) in sides.zip(self.is_there(at)).zip(&mut painted) {
                let Some(side) = side.as_ref().filter(|_| is_there) else {
                    continue;
                };
                if let Some(line) = side.outline.document.line_for_path(&path)? {
                    let kind = Filter::of(&self.changes[at].change);
                    out.push((side.outline.lines_of(line)?, kind));
                }
            }
        }
        for painted in &mut painted {
            painted.sort_by_key(|(lines, _)| lines.start);
        }
        Ok(painted)
    }

    /// Decide about the selected change and go to the next one that is undecided.
    pub fn decide(&mut self, state: State) -> Result<(), CoreError> {
        let Some(&at) = self.listed.get(self.selected) else {
            return Ok(());
        };
        let before = std::mem::replace(&mut self.states[at], state);
        if before != state
            && (before == State::Applied || state == State::Applied)
            && let Err(error) = self.rebuild()
        {
            self.states[at] = before;
            return Err(error);
        }
        let next = (self.selected + 1..self.listed.len())
            .find(|&next| self.states[self.listed[next]] == State::Pending);
        match next {
            Some(next) if state != State::Pending => self.select(next),
            _ => self.select(self.selected),
        }
    }

    /// Decide about every listed change.
    pub fn decide_all(&mut self, state: State) -> Result<(), CoreError> {
        let before = self.states.clone();
        for &at in &self.listed {
            self.states[at] = state;
        }
        if let Err(error) = self.rebuild() {
            self.states = before;
            return Err(error);
        }
        self.select(self.selected)
    }

    /// Show the original with the applied changes in it.
    fn rebuild(&mut self) -> Result<(), CoreError> {
        let Some(original) = &mut self.original else {
            return Ok(());
        };
        let all = self.changes.iter().zip(&self.states);
        let applied = all.filter(|(_, state)| **state == State::Applied);
        let merged = apply(&original.value, applied.map(|(change, _)| change))?;
        original.outline = outline(&merged, self.how)?;
        self.merged = self.states.contains(&State::Applied).then_some(merged);
        self.unsaved = self.merged.is_some() || original.is_merged;
        Ok(())
    }

    /// The original as text to edit: as it was read, unless changes were applied to it.
    pub fn original_text(&self) -> Option<&JsString> {
        let side = self.original.as_ref()?;
        Some(match self.merged.is_some() || side.is_merged {
            true => side.outline.document.text(),
            false => &side.loaded.source,
        })
    }

    /// Changes of the elements of one array, which share all of the path but its end.
    fn inside<'a>(
        &'a self,
        array: &'a [PathSegment],
    ) -> impl Iterator<Item = (usize, &'a DiffOperation, usize)> + 'a {
        let all = self.changes.iter().enumerate();
        all.filter_map(move |(at, operation)| {
            let (last, rest) = operation.path.split_last()?;
            match last {
                PathSegment::Index(index) if rest == array => Some((at, operation, *index)),
                _ => None,
            }
        })
    }

    /// Where a change is in the original as it is on view.
    ///
    /// Its path counts positions as they were before any change was applied.
    fn path_in_original(&self, at: usize) -> Vec<JsString> {
        let path = &self.changes[at].path;
        let mut out = Vec::with_capacity(path.len());
        for (depth, segment) in path.iter().enumerate() {
            let PathSegment::Index(index) = segment else {
                out.push(segment.to_js_string());
                continue;
            };
            // An added element goes before the one at its anchor, after others that do.
            let added = match self.changes[at].change {
                Change::Added { anchor, .. } if depth + 1 == path.len() => Some(anchor),
                _ => None,
            };
            let index = added.map_or(*index, |anchor| anchor.unwrap_or(usize::MAX / 2));
            let mut position = index;
            for (other, operation, removed) in self.inside(&path[..depth]) {
                if self.states[other] != State::Applied {
                    continue;
                }
                match operation.change {
                    Change::Removed { .. } if removed < index => position -= 1,
                    Change::Added { anchor, .. } => {
                        let anchor = anchor.unwrap_or(usize::MAX / 2);
                        let before = match added {
                            Some(_) => anchor < index || (anchor == index && other < at),
                            None => anchor <= index,
                        };
                        position += usize::from(before);
                    }
                    _ => {}
                }
            }
            out.push(JsString::from(position.to_string()));
        }
        out
    }

    /// Where a change is in the modified document.
    ///
    /// Only the last position of an added element counts in the new array. The others
    /// are found by identity where elements have one, as the comparison does, and
    /// otherwise by counting what was added and removed before them.
    fn path_in_modified(&self, at: usize) -> Vec<JsString> {
        let DiffOperation { path, change } = &self.changes[at];
        let mut old = self.original.as_ref().map(|side| side.value.root());
        let mut new = self.modified.as_ref().map(|side| side.value.root());
        let mut out = Vec::with_capacity(path.len());
        for (depth, segment) in path.iter().enumerate() {
            let is_last = depth + 1 == path.len();
            match segment {
                PathSegment::Key(name) => {
                    old = old.and_then(|old| property(old, name));
                    new = new.and_then(|new| property(new, name));
                    out.push(segment.to_js_string());
                }
                PathSegment::Index(index) => {
                    let is_new = is_last && matches!(change, Change::Added { .. });
                    let element = old.and_then(|old| old.children().nth(*index));
                    let position = if is_new {
                        *index
                    } else {
                        let by_identity = element
                            .zip(new)
                            .and_then(|((_, element), new)| position_of(element, new));
                        by_identity.unwrap_or_else(|| self.count_up(&path[..depth], *index))
                    };
                    old = element.map(|(_, element)| element);
                    let found = new.and_then(|new| new.children().nth(position));
                    new = found.map(|(_, element)| element);
                    out.push(JsString::from(position.to_string()));
                }
            }
        }
        out
    }

    /// The new position of an old element, if none changed places.
    fn count_up(&self, array: &[PathSegment], index: usize) -> usize {
        let mut position = index;
        let mut added = Vec::new();
        for (_, operation, at) in self.inside(array) {
            match operation.change {
                Change::Removed { .. } if at < index => position -= 1,
                Change::Added { .. } => added.push(at),
                _ => {}
            }
        }
        added.sort_unstable();
        for at in added {
            position += usize::from(at <= position);
        }
        position
    }

    /// The listed changes as text, one per line.
    pub fn report(&self) -> String {
        let mut out = String::new();
        for &at in &self.listed {
            let operation = &self.changes[at];
            let sign = match operation.change {
                Change::Added { .. } => '+',
                Change::Removed { .. } => '-',
                Change::Modified { .. } => '~',
            };
            let (path, what) = (path_of(operation), summary(&operation.change, 200));
            out.push_str(&format!("{sign} {path}: {what}\n"));
        }
        out
    }
}

fn property<'a>(object: ValueRef<'a>, name: &JsString) -> Option<ValueRef<'a>> {
    let mut children = object.children();
    children.find_map(|(key, child)| (key == Some(name)).then_some(child))
}

/// Find a record in an array by the names the core knows records by.
fn position_of(element: ValueRef<'_>, array: ValueRef<'_>) -> Option<usize> {
    let field = |object, name: &str| match property(object, &name.into())?.kind() {
        NodeKind::Scalar(scalar) => Some(scalar.clone()),
        _ => None,
    };
    ["id", "_id", "uuid", "key", "name"]
        .into_iter()
        .find_map(|name| {
            let wanted = field(element, name)?;
            let elements = array.children().enumerate();
            let mut same = elements
                .filter(|(_, (_, other))| field(*other, name).as_ref() == Some(&wanted))
                .map(|(at, _)| at);
            // An identity that is not unique is none.
            same.next().filter(|_| same.next().is_none())
        })
}

/// The path of a change, for display.
pub fn path_of(operation: &DiffOperation) -> String {
    let path: Vec<_> = operation
        .path
        .iter()
        .map(PathSegment::to_js_string)
        .collect();
    printable(&format_path(&path).to_utf8_lossy())
}

/// The names on the way to a change.
pub fn segments(operation: &DiffOperation) -> Vec<String> {
    let path = operation.path.iter();
    path.map(|segment| match segment {
        PathSegment::Index(index) => format!("[{index}]"),
        PathSegment::Key(key) => crate::text::name(key),
    })
    .collect()
}

/// What kind of change it is, with the start of its old and its new value.
pub fn previews(change: &Change, room: usize) -> (Filter, Option<String>, Option<String>) {
    match change {
        Change::Added { value, .. } => (Filter::Added, None, Some(preview(value, room))),
        Change::Removed { old } => (Filter::Removed, Some(preview(old, room)), None),
        Change::Modified { old, new } => {
            let both = (Some(preview(old, room)), Some(preview(new, room)));
            (Filter::Modified, both.0, both.1)
        }
    }
}

/// The values of a change on one line.
pub fn summary(change: &Change, room: usize) -> String {
    match change {
        Change::Added { value, .. } => preview(value, room),
        Change::Removed { old } => preview(old, room),
        Change::Modified { old, new } => {
            let room = room.saturating_sub(3);
            if let (Some(old), Some(new)) = (number(old), number(new))
                && old.len() + new.len() > room
            {
                // Long ids often differ only at the end, which would be cut off.
                let digits = old.bytes().zip(new.bytes());
                let same = digits.take_while(|(old, new)| old == new).count();
                let from = same.saturating_sub(3);
                let part = |text: &str| {
                    let start = if from > 0 { "…" } else { "" };
                    fit_start(start.chars().chain(text[from..].chars()), room / 2)
                };
                return format!("{} → {}", part(&old), part(&new));
            }
            // Each gets half, and what the other one does not need.
            let needed = width(&preview(new, room));
            let old = preview(old, room.saturating_sub(needed).max(room / 2));
            let new = preview(new, room.saturating_sub(width(&old)));
            format!("{old} → {new}")
        }
    }
}

/// The digits of a value that is a number.
fn number(value: &Value) -> Option<String> {
    match value.root().kind() {
        NodeKind::Scalar(Scalar::Number(value)) => Some(format_number(*value)),
        NodeKind::Scalar(Scalar::LongNumber(value)) => Some(value.as_str().into()),
        _ => None,
    }
}

/// The start of a value on one line. Looks at no more of it than fits.
fn preview(value: &Value, room: usize) -> String {
    let mut out = String::new();
    write_preview(value.root(), room, &mut out);
    fit_start(out.chars(), room)
}

fn write_preview(value: ValueRef<'_>, room: usize, out: &mut String) {
    // Every level adds a bracket first, so this also bounds the recursion.
    if out.len() > room {
        return;
    }
    let text = |text: &JsString| {
        let start = text.units().iter().take(room + 1).copied().collect();
        printable(&JsString::from_units(start).to_json())
    };
    let brackets = match value.kind() {
        NodeKind::Object => ('{', '}'),
        NodeKind::Array => ('[', ']'),
        NodeKind::Scalar(scalar) => {
            out.push_str(&match scalar {
                Scalar::Null => "null".into(),
                Scalar::Boolean(value) => value.to_string(),
                Scalar::Number(value) => format_number(*value),
                Scalar::LongNumber(value) => value.as_str().chars().take(room + 1).collect(),
                Scalar::String(value) => text(value),
            });
            return;
        }
    };
    out.push(brackets.0);
    for (at, (key, child)) in value.children().enumerate() {
        if out.len() > room {
            return;
        }
        if at > 0 {
            out.push_str(", ");
        }
        if let Some(key) = key {
            out.push_str(&text(key));
            out.push_str(": ");
        }
        write_preview(child, room, out);
    }
    out.push(brackets.1);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn loaded(text: &str) -> Loaded {
        Loaded::from_bytes("test", text.as_bytes(), Default::default()).unwrap()
    }
    fn comparison(old: &str, new: &str) -> Comparison {
        let mut comparison = Comparison::new(false, 1_000_000, Reading::default());
        comparison.set(Pane::Original, loaded(old)).unwrap();
        comparison.set(Pane::Modified, loaded(new)).unwrap();
        comparison
    }
    /// What a side marks for the selected change, without spaces.
    fn marked(comparison: &Comparison, side: usize) -> Option<String> {
        let sides = [&comparison.original, &comparison.modified];
        let document = &sides[side].as_ref().unwrap().outline.document;
        let lines = comparison.marks[side].clone()?;
        let text = crate::outline::compact(document, lines).unwrap();
        Some(String::from_utf16(&text).unwrap())
    }
    fn original(comparison: &Comparison) -> String {
        let document = &comparison.original.as_ref().unwrap().outline.document;
        let all = crate::outline::compact(document, 0..document.line_count()).unwrap();
        String::from_utf16(&all).unwrap()
    }
    /// Check that whatever is marked for each change is its old and its new value.
    fn check_marks(comparison: &mut Comparison) {
        for position in 0..comparison.listed.len() {
            comparison.select(position).unwrap();
            let at = comparison.listed[position];
            let (old, new) = match &comparison.changes[at].change {
                Change::Added { value, .. } => (None, Some(value)),
                Change::Removed { old } => (Some(old), None),
                Change::Modified { old, new } => (Some(old), Some(new)),
            };
            let left = match comparison.states[at] {
                State::Applied => new,
                _ => old,
            };
            let right = if comparison.states[at] == State::Applied || old.is_none() || new.is_some()
            {
                new
            } else {
                None
            };
            for (side, value) in [left, right].into_iter().enumerate() {
                let found = marked(comparison, side);
                assert_eq!(found.is_some(), value.is_some(), "change {at}, side {side}");
                if let (Some(found), Some(value)) = (found, value) {
                    let text = jsonbro_core::minify(&value.to_document().unwrap(), 9999).unwrap();
                    let text = text.to_utf8().unwrap();
                    assert!(found.ends_with(&text), "{found} is not {text}");
                }
            }
        }
    }

    const OLD: &str = r#"{"n": 1, "gone": true, "list": [10, 20, 30, 40], "same": {}}"#;
    const NEW: &str = r#"{"n": 2, "list": [5, 10, 30, 35, 40, 50], "same": {}, "more": [1]}"#;

    #[test]
    fn changes_are_applied_one_by_one_and_taken_back() {
        let mut comparison = comparison(OLD, NEW);
        let before = original(&comparison);
        assert_eq!(comparison.count(Filter::All), comparison.changes.len());
        comparison.decide(State::Applied).unwrap();
        assert!(original(&comparison).contains(r#""n":2"#));
        assert!(comparison.unsaved);
        assert_eq!((comparison.selected, comparison.applied()), (1, 1));
        comparison.select(0).unwrap();
        comparison.decide(State::Pending).unwrap();
        assert_eq!(original(&comparison), before);
        assert!(!comparison.unsaved);
    }

    #[test]
    fn applying_everything_gives_the_modified_document() {
        let mut comparison = comparison(OLD, NEW);
        comparison.decide_all(State::Applied).unwrap();
        assert_eq!(original(&comparison), NEW.replace(' ', ""));
        comparison.decide_all(State::Rejected).unwrap();
        assert_eq!(original(&comparison), OLD.replace(' ', ""));
    }

    #[test]
    fn every_change_is_found_on_both_sides_whatever_was_applied() {
        let mut comparison = comparison(OLD, NEW);
        let count = comparison.changes.len();
        assert!(count >= 6);
        for chosen in 0..1 << count {
            for at in 0..count {
                let applied = chosen & (1 << at) != 0;
                comparison.states[at] = [State::Pending, State::Applied][usize::from(applied)];
            }
            comparison.rebuild().unwrap();
            check_marks(&mut comparison);
        }
    }

    #[test]
    fn a_record_that_moved_is_found_by_its_identity() {
        let mut comparison = comparison(
            r#"[{"id": 1, "v": 1}, {"id": 2, "v": 2}, {"id": 3, "v": 3}]"#,
            r#"[{"id": 3, "v": 30}, {"id": 4, "v": 4}, {"id": 1, "v": 10}]"#,
        );
        assert!(comparison.changes.len() >= 4);
        check_marks(&mut comparison);
        comparison.decide_all(State::Applied).unwrap();
        check_marks(&mut comparison);
    }

    #[test]
    fn every_change_is_painted_where_it_can_be_seen() {
        let mut comparison = comparison(OLD, NEW);
        for state in [State::Pending, State::Applied, State::Rejected] {
            comparison.decide_all(state).unwrap();
            let painted = comparison.paint().unwrap();
            for position in 0..comparison.listed.len() {
                comparison.select(position).unwrap();
                for (mark, painted) in comparison.marks.iter().zip(&painted) {
                    let Some(mark) = mark else { continue };
                    assert!(painted.iter().any(|(lines, _)| lines == mark), "{mark:?}");
                }
            }
        }
    }

    #[test]
    fn documents_change_places_without_what_was_applied() {
        let mut comparison = comparison(OLD, NEW);
        comparison.decide_all(State::Applied).unwrap();
        comparison.swap().unwrap();
        assert_eq!(original(&comparison), NEW.replace(' ', ""));
        assert!(!comparison.unsaved && !comparison.changes.is_empty());
        check_marks(&mut comparison);
    }

    #[test]
    fn another_indent_keeps_folds_and_applied_changes() {
        let mut comparison = comparison(OLD, NEW);
        comparison.decide_all(State::Applied).unwrap();
        let before = original(&comparison);
        let side = &mut comparison.original.as_mut().unwrap().outline;
        side.folds.collapse_all().unwrap();
        let count = side.folds.visible_count();
        let how = Reading {
            indent: 4,
            ..Reading::default()
        };
        comparison.configure(how, 1_000_000).unwrap();
        let side = &comparison.original.as_ref().unwrap().outline;
        assert_eq!(side.folds.visible_count(), count);
        assert!(
            side.document
                .text()
                .to_utf8()
                .unwrap()
                .contains("\n    \"n\": 2")
        );
        assert_eq!(original(&comparison), before);
    }

    #[test]
    fn a_filter_lists_one_kind_and_acting_on_all_means_those() {
        let mut comparison = comparison(OLD, NEW);
        comparison.list(Filter::Removed).unwrap();
        assert_eq!(comparison.listed.len(), comparison.count(Filter::Removed));
        comparison.decide_all(State::Applied).unwrap();
        assert_eq!(
            original(&comparison),
            r#"{"n":1,"list":[10,30,40],"same":{}}"#
        );
    }

    #[test]
    fn strict_mode_leaves_additions_out() {
        let mut comparison = comparison(OLD, NEW);
        comparison.strict = true;
        comparison.compare().unwrap();
        assert_eq!(comparison.count(Filter::Added), 0);
        assert!(comparison.count(Filter::All) > 0);
    }

    #[test]
    fn applied_changes_survive_another_comparison() {
        let mut comparison = comparison(OLD, NEW);
        assert_eq!(comparison.original_text().unwrap(), &OLD.into());
        comparison.decide(State::Applied).unwrap();
        let (merged, before) = (original(&comparison), comparison.changes.len());
        comparison.strict = true;
        comparison.compare().unwrap();
        comparison.strict = false;
        comparison.set(Pane::Modified, loaded(NEW)).unwrap();
        assert_eq!(original(&comparison), merged);
        assert_eq!(comparison.changes.len(), before - 1);
        assert!(comparison.unsaved);
        assert_ne!(comparison.original_text().unwrap(), &OLD.into());
        // Taking back what is applied now does not take back what was before.
        comparison.decide(State::Applied).unwrap();
        comparison.decide_all(State::Pending).unwrap();
        assert_eq!(original(&comparison), merged);
        assert!(comparison.unsaved);
        comparison.set(Pane::Original, loaded(OLD)).unwrap();
        assert!(!comparison.unsaved);
    }

    #[test]
    fn a_short_value_leaves_its_room_to_the_other() {
        let comparison = comparison(
            r#"{"a": false, "b": "long text"}"#,
            r#"{"a": true, "b": 1}"#,
        );
        let values = |at: usize, room| summary(&comparison.changes[at].change, room);
        assert_eq!(values(0, 12), "false → true");
        assert_eq!(values(1, 15), "\"long text\" → 1");
        assert_eq!(values(1, 12), "\"long t… → 1");
        assert_eq!(values(0, 9), "fa… → tr…");
    }

    #[test]
    fn equal_documents_have_nothing_to_select() {
        let mut comparison = comparison(r#"{"a": 1, "b": 2}"#, r#"{"b": 2, "a": 1}"#);
        assert!(comparison.is_ready() && comparison.changes.is_empty());
        comparison.select(3).unwrap();
        comparison.decide(State::Applied).unwrap();
        comparison.decide_all(State::Applied).unwrap();
        assert!(comparison.current().is_none() && !comparison.unsaved);
    }

    #[test]
    fn the_whole_document_can_be_replaced() {
        let mut comparison = comparison("[1]", r#"{"a": 1}"#);
        check_marks(&mut comparison);
        comparison.decide(State::Applied).unwrap();
        assert_eq!(original(&comparison), r#"{"a":1}"#);
    }

    #[test]
    fn long_numbers_are_cut_where_they_are_the_same() {
        let shown = |old: &str, new: &str, room| {
            let comparison = comparison(&format!("[{old}]"), &format!("[{new}]"));
            let shown = summary(&comparison.changes[0].change, room);
            assert!(width(&shown) <= room, "{shown}");
            shown
        };
        let (old, new) = ("9007199254740992", "9007199254740993");
        assert_eq!(shown(old, new, 35), format!("{old} → {new}"));
        assert_eq!(shown(old, new, 34), "…0992 → …0993");
        assert_eq!(shown("1", new, 15), "1 → 90071…");
        assert_eq!(shown("9007199254740", new, 24), "…740 → …740993");
        assert_eq!(shown(&"1".repeat(40), &"2".repeat(40), 13), "1111… → 2222…");
    }

    #[test]
    fn a_preview_reads_only_what_fits() {
        let value = |text: &str| Side::new(loaded(text), Reading::default()).unwrap().value;
        assert_eq!(
            preview(&value(r#"{"a": [1, null], "b\n": "x"}"#), 40),
            r#"{"a": [1, null], "b\n": "x"}"#
        );
        assert_eq!(preview(&value("[1, 2, 3, 4, 5]"), 8), "[1, 2, …");
        let deep = "[".repeat(3_000);
        assert_eq!(preview(&value(&deep), 5), "[[[[…");
        let long = "7".repeat(3_000);
        assert_eq!(preview(&value(&long), 5), "7777…");
    }

    #[test]
    fn a_report_has_one_line_for_each_change() {
        let mut comparison = comparison(r#"{"a": 1, "b": 2}"#, r#"{"a": 3, "c": 4}"#);
        comparison.list(Filter::All).unwrap();
        assert_eq!(comparison.report(), "~ $.a: 1 → 3\n- $.b: 2\n+ $.c: 4\n");
    }
}
