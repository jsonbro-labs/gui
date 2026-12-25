//! What is open, and what each command does to it. Touches no files but the history.

use crate::diff::{Comparison, Filter, Pane, Side, State as Decision, previews, segments};
use crate::document::{Loaded, Reading};
use crate::files;
use crate::history::{Entry, History, Kept, List};
use crate::outline::{Outline, Search, compact};
use crate::settings::Engine;
use crate::source::{Wrapped, extent};
use crate::text::{decode, fit_start, name, printable, size};
use crate::wire::*;
use jsonbro_core::{
    ClosingLines, CoreError, FormattedDocument, JsString, LineKind, LineTokenKind, NodeType,
    SearchOptions, Severity,
};
use std::ops::Range;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Most steps of a regular expression, about a second. Everything else waits for it.
const MAX_SEARCH_WORK: usize = 100_000_000;
/// Most nodes to draw as a graph. A picture of more is not one.
const GRAPH_BUDGET: usize = 3000;
/// Units of a line that are shown. A string can be as long as the document.
const MAX_LINE: usize = 5000;
/// Columns of a value in a tree and in a graph.
const TREE_VALUE: usize = 400;
const CARD_VALUE: usize = 48;
const CARD_NAME: usize = 32;
/// Units of a value that is shown on its own.
const MAX_NODE: usize = 20_000;
/// Columns of a value in the list of changes.
const CHANGE_VALUE: usize = 300;
/// Containers around a node that are named. More are cut at the start.
const MAX_CRUMBS: usize = 24;

/// How often a view changed. Drawing starts anew when these do.
#[derive(Debug, Default, Clone, Copy)]
struct Marks {
    rev: u64,
    moved: u64,
}

/// The document in the Format and Visual views.
struct Opened {
    id: u64,
    loaded: Loaded,
    text: Outline,
    tree: Outline,
    search: Option<Search>,
    repair: Option<usize>,
    wrapped: Wrapped,
    /// Whether it was folded to fit in a graph already.
    framed: bool,
}

impl Opened {
    fn new(id: u64, loaded: Loaded) -> Result<Self, CoreError> {
        Ok(Self {
            id,
            text: Outline::new(Arc::clone(&loaded.formatted), ClosingLines::Show)?,
            tree: Outline::new(Arc::clone(&loaded.formatted), ClosingLines::Hide)?,
            search: None,
            repair: None,
            wrapped: Wrapped::default(),
            framed: false,
            loaded,
        })
    }

    /// What is selected in the source: its start and its length.
    fn source(&self) -> [usize; 2] {
        if let Some(placed) = self.repair.and_then(|at| self.loaded.repairs.get(at)) {
            let left = self.loaded.source.len().saturating_sub(placed.offset);
            return [placed.offset, placed.repair.length.max(1).min(left)];
        }
        let start = self.loaded.starts[self.text.cursor] as usize;
        let rest = &self.loaded.source.units()[start.min(self.loaded.source.len())..];
        [start, extent(rest)]
    }
}

pub struct Workspace {
    pub mode: Mode,
    opened: Option<Opened>,
    /// Whether the history does not have the open document yet, because it is being typed.
    unkept: bool,
    diff: Comparison,
    /// The ids of the two sides, and their rows of source.
    side_ids: [u64; 2],
    side_rows: [Wrapped; 2],
    pub history: History,
    history_rev: u64,
    pub engine: Engine,
    marks: [Marks; 4],
    diff_rev: u64,
    /// The lines of all changes, once they were asked for.
    painted: Option<Painted>,
    seq: u64,
    /// Something to tell the user with the next answer.
    notice: Option<String>,
}

/// Lines that changed on each side, in order.
type Painted = [Vec<(Range<usize>, Filter)>; 2];
type Done = Result<(), String>;

/// A failure of the core, which leaves everything as it was.
fn failed(error: CoreError) -> String {
    format!("That did not work: {error}")
}

impl Workspace {
    pub fn new(engine: Engine, mut history: History) -> Self {
        history.limits = engine.history;
        Self {
            mode: Mode::Format,
            opened: None,
            unkept: false,
            diff: engine.comparison(),
            side_ids: [0; 2],
            side_rows: Default::default(),
            history,
            history_rev: 0,
            engine,
            marks: Default::default(),
            diff_rev: 0,
            painted: None,
            seq: 0,
            notice: None,
        }
    }

    #[cfg(target_family = "wasm")]
    pub fn count_from(&mut self, seq: u64) {
        self.seq = seq;
    }

    pub fn tell(&mut self, text: impl Into<String>) {
        self.notice = Some(text.into());
    }
    pub fn take_notice(&mut self) -> Option<String> {
        self.notice.take()
    }
    #[cfg(not(target_family = "wasm"))]
    pub fn unsaved(&self) -> bool {
        self.diff.unsaved
    }

    /// Use other settings, and show what is open accordingly.
    pub fn configure(&mut self, engine: Engine) -> Done {
        let before = std::mem::replace(&mut self.engine, engine);
        self.history.limits = engine.history;
        if before.indent != engine.indent
            && let Some(opened) = &mut self.opened
        {
            // The lines stay the same, so folds and selections do too.
            let how = Reading {
                lines: opened.loaded.records.is_some(),
                ..engine.reading()
            };
            let text = opened.loaded.source.to_utf8_lossy();
            let again = Loaded::from_bytes(&opened.loaded.name, text.as_bytes(), how);
            let again = again.map_err(failed)?;
            opened.text.document = Arc::clone(&again.formatted);
            opened.tree.document = Arc::clone(&again.formatted);
            opened.loaded.formatted = again.formatted;
            // Where matches are in a line depends on its indent.
            opened.search = None;
            self.redraw(View::Text);
            self.redraw(View::Tree);
        }
        if before.strict != engine.strict && !self.diff.is_ready() {
            self.diff.strict = engine.strict;
        }
        self.redraw(View::Original);
        self.redraw(View::Modified);
        let configured = self.diff.configure(engine.reading(), engine.align_budget);
        configured.map_err(failed)
    }

    // ----------------------------------------------------------------- opening

    /// Show a document, and remember it unless it comes from the history.
    pub fn show(&mut self, loaded: Loaded, target: Target, remember: bool) -> Done {
        let remember = remember && self.engine.keep_history;
        let most = self.engine.history.entry_size;
        let kept = remember.then(|| keep(&loaded, most));
        let path = loaded.path.clone().filter(|_| remember);
        self.seq += 1;
        let id = self.seq;
        match target {
            Target::Document => {
                let opened = Opened::new(id, loaded).map_err(failed)?;
                self.keep_typed();
                self.opened = Some(opened);
                self.redraw(View::Text);
                self.redraw(View::Tree);
                if self.mode == Mode::Diff {
                    self.mode = Mode::Format;
                }
                if let Some(kept) = kept {
                    self.remember(|history| history.add(vec![kept]));
                }
            }
            Target::Original | Target::Modified => {
                if loaded.bytes > self.engine.compare_limit {
                    return Err(format!(
                        "{} is {}, and documents over {} are not compared. The limit is in Settings, under Compare.",
                        loaded.name,
                        size(loaded.bytes),
                        size(self.engine.compare_limit),
                    ));
                }
                let (pane, at) = side_of(target);
                self.diff.set(pane, loaded).map_err(failed)?;
                self.side_ids[at] = id;
                self.side_rows[at] = Wrapped::default();
                self.mode = Mode::Diff;
                self.redraw_diff();
                if remember && self.diff.is_ready() {
                    let sides = [&self.diff.original, &self.diff.modified].into_iter();
                    let kept = sides.flatten().map(|side| keep(&side.loaded, most));
                    let kept = kept.collect();
                    self.remember(|history| history.add(kept));
                }
            }
        }
        if let Some(path) = path {
            self.remember(|history| history.add_file(&path));
        }
        Ok(())
    }

    fn loaded(&self, target: Target) -> Option<&Loaded> {
        match target {
            Target::Document => self.opened.as_ref().map(|opened| &opened.loaded),
            Target::Original => self.diff.original.as_ref().map(|side| &side.loaded),
            Target::Modified => self.diff.modified.as_ref().map(|side| &side.loaded),
        }
    }

    /// What a changed text is called, whether it holds lines, and the file it came from.
    pub fn edited(&self, target: Target) -> (String, bool, Option<PathBuf>) {
        let Some(before) = self.loaded(target) else {
            return ("Untitled".into(), false, None);
        };
        let name = before.name.trim_end_matches(crate::document::EDITED);
        let name = match before.path.is_some() || before.name != name {
            true => format!("{name}{}", crate::document::EDITED),
            // It has no file it could differ from.
            false => name.into(),
        };
        (name, before.records.is_some(), before.path.clone())
    }

    /// Show a text the user changed, and return its id. Changes applied before are part of it.
    pub fn show_edited(
        &mut self,
        mut loaded: Loaded,
        target: Target,
        remember: bool,
    ) -> Result<u64, String> {
        let path = self.loaded(target).and_then(|before| before.path.clone());
        let unsaved = self.diff.unsaved;
        let mode = self.mode;
        // It is no longer what the file holds, so the file was not opened again.
        loaded.path = None;
        let unkept = std::mem::take(&mut self.unkept);
        if let Err(error) = self.show(loaded, target, remember) {
            self.unkept = unkept;
            return Err(error);
        }
        if target == Target::Document {
            self.unkept = !remember;
            if mode != Mode::Diff {
                self.mode = mode;
            }
        } else {
            self.unkept = unkept;
        }
        let loaded = match target {
            Target::Document => self.opened.as_mut().map(|opened| &mut opened.loaded),
            Target::Original => self.diff.original.as_mut().map(|side| &mut side.loaded),
            Target::Modified => self.diff.modified.as_mut().map(|side| &mut side.loaded),
        };
        if let Some(loaded) = loaded {
            loaded.path = path;
        }
        self.diff.unsaved = unsaved;
        // Given by `show` just now.
        Ok(self.seq)
    }

    /// Keep what was typed before something else takes its place, or the program ends.
    pub fn keep_typed(&mut self) {
        if self.unkept {
            self.remember_document();
        }
    }

    /// Keep the open document as it is now.
    pub fn remember_document(&mut self) {
        self.unkept = false;
        let most = self.engine.history.entry_size;
        let kept = self
            .loaded(Target::Document)
            .map(|loaded| keep(loaded, most));
        if let Some(kept) = kept.filter(|_| self.engine.keep_history) {
            self.remember(|history| history.add(vec![kept]));
        }
    }

    /// Keep this document and close it. Another one may have been opened since it was asked for.
    pub fn clear(&mut self, id: u64) -> Done {
        if self.opened.as_ref().is_none_or(|opened| opened.id != id) {
            return Ok(());
        }
        self.remember_document();
        self.close(Target::Document)
    }

    pub fn close(&mut self, target: Target) -> Done {
        if target == Target::Document {
            self.keep_typed();
            self.opened = None;
            return Ok(());
        }
        self.diff.remove(side_of(target).0).map_err(failed)?;
        self.redraw_diff();
        Ok(())
    }

    /// The open document again, read as lines or not, or else as it was.
    pub fn read_again(&self, lines: Option<bool>) -> Result<Loaded, String> {
        let before = self.loaded(Target::Document).ok_or("No document is open")?;
        let how = Reading {
            lines: lines.unwrap_or(before.records.is_some()),
            ..self.engine.reading()
        };
        let text = before.source.to_utf8_lossy();
        let mut loaded = Loaded::from_bytes(&before.name, text.as_bytes(), how).map_err(failed)?;
        loaded.path = before.path.clone();
        Ok(loaded)
    }

    pub fn swap(&mut self) -> Done {
        self.diff.swap().map_err(failed)?;
        self.side_ids.swap(0, 1);
        self.side_rows.swap(0, 1);
        self.redraw_diff();
        Ok(())
    }

    // ----------------------------------------------------------------- history

    /// Change the history. Failing to does not get in the way of anything else.
    pub fn remember(&mut self, change: impl FnOnce(&mut History) -> std::io::Result<()>) {
        if let Err(error) = change(&mut self.history) {
            self.tell(format!("The history was not saved: {error}"));
        }
        self.history_rev += 1;
    }

    /// The documents of an entry, and where they go.
    pub fn recall(&mut self, list: List, id: &str) -> Result<Vec<(Kept, Target)>, String> {
        let found = self.history.find(list, &[id.to_owned()]);
        let found = found.map_err(|error| format!("The history cannot be read: {error}"))?;
        let entry = found
            .first()
            .and_then(|&at| self.history.lists.entries(list).get(at));
        let documents = entry
            .ok_or("That is no longer in the history")?
            .documents
            .clone();
        let targets = match documents.len() {
            1 => vec![Target::Document],
            _ => vec![Target::Original, Target::Modified],
        };
        Ok(documents.into_iter().zip(targets).collect())
    }

    pub fn listed_history(&mut self) -> HistoryReply {
        if let Err(error) = self.history.refresh() {
            self.tell(format!("The history cannot be read: {error}"));
        }
        let lists = &self.history.lists;
        let entries = |entries: &[Entry]| entries.iter().map(entry_item).collect();
        HistoryReply {
            files: (lists.files.iter())
                .map(|file| FileItem {
                    path: file.path.to_string_lossy().into(),
                    name: printable(&file.path.file_name().unwrap_or_default().to_string_lossy()),
                    folder: file.path.parent().map(files::short).unwrap_or_default(),
                    time: file.time,
                })
                .collect(),
            documents: entries(&lists.documents),
            comparisons: entries(&lists.comparisons),
            bytes: lists.bytes(),
            now: crate::history::now(),
        }
    }

    // ------------------------------------------------------------------- views

    fn redraw(&mut self, view: View) {
        self.marks[view as usize].rev += 1;
        self.marks[view as usize].moved += 1;
    }
    fn redraw_diff(&mut self) {
        self.redraw(View::Original);
        self.redraw(View::Modified);
        self.diff_rev += 1;
        self.painted = None;
    }

    fn outline(&self, view: View) -> Option<&Outline> {
        match view {
            View::Text => self.opened.as_ref().map(|opened| &opened.text),
            View::Tree => self.opened.as_ref().map(|opened| &opened.tree),
            View::Original => self.diff.original.as_ref().map(|side| &side.outline),
            View::Modified => self.diff.modified.as_ref().map(|side| &side.outline),
        }
    }
    fn outline_mut(&mut self, view: View) -> Option<&mut Outline> {
        match view {
            View::Text => self.opened.as_mut().map(|opened| &mut opened.text),
            View::Tree => self.opened.as_mut().map(|opened| &mut opened.tree),
            View::Original => self.diff.original.as_mut().map(|side| &mut side.outline),
            View::Modified => self.diff.modified.as_mut().map(|side| &mut side.outline),
        }
    }

    /// Change a view, and note that it did.
    fn change(
        &mut self,
        view: View,
        change: impl FnOnce(&mut Outline) -> Result<(), CoreError>,
    ) -> Done {
        let Some(outline) = self.outline_mut(view) else {
            return Ok(());
        };
        let before = outline.folds.visible_count();
        let result = change(outline);
        let folded = outline.folds.visible_count() != before;
        let marks = &mut self.marks[view as usize];
        marks.moved += 1;
        marks.rev += u64::from(folded);
        result.map_err(failed)
    }

    pub fn go(&mut self, view: View, go: Go) -> Done {
        if view == View::Text
            && let Some(opened) = &mut self.opened
        {
            opened.repair = None;
        }
        self.change(view, |outline| match go {
            Go::Rows(by) => {
                outline.move_rows(by);
                Ok(())
            }
            Go::Row(row) => {
                outline.select_row(row);
                Ok(())
            }
            Go::Line(line) => outline.go_to(line),
            Go::Enter => outline.enter(),
            Go::Leave => outline.leave(),
            Go::Out => outline.step_out(),
            Go::Toggle(line) => {
                outline.go_to(line)?;
                outline.toggle()
            }
            // The first level stays open, or there would be nothing left to look at.
            Go::Depth(depth) => outline.open_to(depth.max(1)),
            Go::ExpandAll => outline.open_all(),
            Go::Deeper => outline.open_level(true).map(|_| ()),
            Go::Shallower => outline.open_level(false).map(|_| ()),
        })?;
        if matches!(go, Go::Depth(_) | Go::Deeper | Go::Shallower) {
            // As many rows as before can still be others.
            self.marks[view as usize].rev += 1;
        }
        self.sync(view)
    }

    /// Have the text and the picture beside it show the same node.
    fn sync(&mut self, from: View) -> Done {
        let Some(opened) = &self.opened else {
            return Ok(());
        };
        let (text, tree) = (opened.text.node(), opened.tree.cursor);
        if self.mode != Mode::Visual || text == Ok(tree) {
            return Ok(());
        }
        match from {
            View::Tree => self.change(View::Text, |outline| outline.go_to(tree)),
            View::Text => {
                let line = text.map_err(failed)?;
                self.change(View::Tree, |outline| outline.go_to(line))
            }
            _ => Ok(()),
        }
    }

    pub fn go_to_mode(&mut self, mode: Mode) -> Done {
        self.mode = mode;
        self.sync(View::Text)
    }

    pub fn source_at(&mut self, offset: usize) -> Done {
        let Some(opened) = &self.opened else {
            return Ok(());
        };
        // The last line that starts there or before it. A line starts at its value, so the
        // name before that belongs to the next one.
        let Loaded { starts, source, .. } = &opened.loaded;
        let after = starts.partition_point(|&start| start as usize <= offset);
        let name = starts
            .get(after)
            .and_then(|&start| name_before(source.units(), start as usize));
        let line = match name {
            Some(name) if name <= offset => after,
            _ => after.saturating_sub(1),
        };
        self.go(View::Text, Go::Line(line))
    }

    pub fn select_repair(&mut self, index: Option<usize>) -> Done {
        let Some(opened) = &mut self.opened else {
            return Ok(());
        };
        let placed = index.and_then(|index| opened.loaded.repairs.get(index));
        let line = placed.map(|placed| placed.line);
        opened.repair = index.filter(|_| line.is_some());
        match line {
            Some(line) => self.change(View::Text, |outline| outline.go_to(line)),
            None => Ok(()),
        }
    }

    // ------------------------------------------------------------------ search

    pub fn search(&mut self, term: &str, options: SearchOptions) -> Done {
        let view = self.searched();
        let Some(opened) = &mut self.opened else {
            return Ok(());
        };
        let options = SearchOptions {
            max_work: MAX_SEARCH_WORK,
            ..options
        };
        let from = match view {
            View::Tree => opened.tree.cursor,
            _ => opened.text.cursor,
        };
        let found = Search::run(&opened.loaded.formatted, term, &options, from);
        opened.search = found.map_err(|error| match error {
            CoreError::Limit(_) => "Takes too long, try a simpler one".into(),
            CoreError::InvalidPattern(why) => why,
            error => error.to_string(),
        })?;
        self.show_match()
    }

    fn searched(&self) -> View {
        match self.mode {
            Mode::Visual => View::Tree,
            _ => View::Text,
        }
    }

    pub fn step(&mut self, forward: bool) -> Done {
        if let Some(search) = self
            .opened
            .as_mut()
            .and_then(|opened| opened.search.as_mut())
        {
            search.step(forward);
        }
        self.show_match()
    }

    fn show_match(&mut self) -> Done {
        for view in [View::Text, View::Tree] {
            self.marks[view as usize].rev += 1;
        }
        let search = self
            .opened
            .as_ref()
            .and_then(|opened| opened.search.as_ref());
        let Some(line) = search.map(|search| search.matches[search.current].line) else {
            return Ok(());
        };
        self.go(self.searched(), Go::Line(line))
    }

    // -------------------------------------------------------------- comparison

    pub fn change_at(&mut self, position: usize) -> Done {
        self.diff.select(position).map_err(failed)?;
        self.redraw(View::Original);
        self.redraw(View::Modified);
        Ok(())
    }

    pub fn filter(&mut self, filter: Filter) -> Done {
        self.diff.list(filter).map_err(failed)?;
        self.redraw_diff();
        Ok(())
    }

    pub fn strict(&mut self, strict: bool) -> Done {
        self.diff.strict = strict;
        self.diff.compare().map_err(failed)?;
        self.redraw_diff();
        Ok(())
    }

    pub fn decide(&mut self, decision: Decision, position: Option<usize>) -> Done {
        let result = match position {
            Some(position) => {
                let selected = self.diff.select(position);
                selected.and_then(|()| self.diff.decide(decision))
            }
            None => self.diff.decide_all(decision),
        };
        self.redraw_diff();
        result.map_err(failed)
    }

    // ---------------------------------------------------------- text to go out

    pub fn copy(&self, what: Copy, view: View) -> Result<String, String> {
        let nothing = "There is nothing to copy";
        let whole = |view| {
            let outline = self.outline(view).ok_or(nothing)?;
            outline.document.text().to_utf8().map_err(failed)
        };
        let outline = || self.outline(view).ok_or(nothing);
        let text = match what {
            Copy::Path => return Ok(outline()?.path()),
            Copy::Text => {
                let outline = outline()?;
                let line = outline.node().map_err(failed)?;
                let text = outline.document.value_text(line).map_err(failed)?;
                return Ok(said(&text).unwrap_or_else(|| text.to_utf8_lossy()));
            }
            Copy::Value | Copy::Subtree => {
                let outline = outline()?;
                let line = outline.node().map_err(failed)?;
                let text = match what {
                    Copy::Value => outline.document.value_text(line),
                    _ => outline.document.subtree_text(line),
                };
                text.and_then(|text| text.to_utf8())
            }
            Copy::Document => return whole(View::Text),
            Copy::Original => return whole(View::Original),
            Copy::Modified => return whole(View::Modified),
            Copy::Minified => minified(&self.outline(View::Text).ok_or(nothing)?.document),
            Copy::ChangePath => {
                return Ok(crate::diff::path_of(self.diff.current().ok_or(nothing)?));
            }
            Copy::ChangeValues => {
                let change = &self.diff.current().ok_or(nothing)?.change;
                return Ok(crate::diff::summary(change, usize::MAX / 4));
            }
            Copy::Changes => return Ok(self.diff.report()),
        };
        text.map_err(failed)
    }

    fn saved(&self, what: Save) -> Result<(&Loaded, &FormattedDocument), String> {
        let nothing = "There is nothing to save";
        Ok(match what {
            Save::Merged => {
                let side = self.diff.original.as_ref().ok_or(nothing)?;
                (&side.loaded, &*side.outline.document)
            }
            _ => {
                let opened = self.opened.as_ref().ok_or(nothing)?;
                (&opened.loaded, &*opened.loaded.formatted)
            }
        })
    }

    /// The folder to save in, and a name that is not the file's own.
    pub fn save_as(&self, what: Save) -> Result<(Option<PathBuf>, String), String> {
        let (loaded, _) = self.saved(what)?;
        let (word, end) = match (what, loaded.records) {
            (Save::Minified, _) => ("min", "json"),
            (Save::Merged, None) => ("merged", "json"),
            (Save::Merged, Some(_)) => ("merged", "ndjson"),
            (_, None) => ("formatted", "json"),
            (_, Some(_)) => ("formatted", "ndjson"),
        };
        let folder = loaded.path.as_deref().and_then(Path::parent);
        let name = format!("{}.{word}.{end}", loaded.stem());
        Ok((folder.map(Path::to_owned), name))
    }

    /// The text to save under a name.
    pub fn text_to_save(&self, what: Save, path: &Path) -> Result<String, String> {
        let (loaded, document) = self.saved(what)?;
        // Records were joined to an array to show them. In a file for lines they are lines.
        if loaded.records.is_some() && crate::document::is_line_delimited(path) {
            return lines(document).map_err(failed);
        }
        let text = match what {
            Save::Minified => minified(document),
            _ => document.text().to_utf8(),
        };
        Ok(text.map_err(failed)? + "\n")
    }

    pub fn was_saved(&mut self, what: Save) {
        self.diff.unsaved &= what != Save::Merged;
    }

    // ----------------------------------------------------------------- answers

    pub fn state(&mut self) -> State {
        self.seq += 1;
        State {
            seq: self.seq,
            mode: self.mode,
            document: self.opened.as_ref().map(|opened| DocumentState {
                id: opened.id,
                name: opened.loaded.name.clone(),
                path: opened.loaded.path.as_deref().map(files::short),
                bytes: opened.loaded.bytes,
                units: opened.loaded.source.len(),
                nodes: opened.loaded.nodes,
                records: opened.loaded.records,
                valid: opened.loaded.is_valid(),
                repairs: opened.loaded.repairs.len(),
                problems: (opened.loaded.repairs.iter())
                    .filter(|placed| placed.repair.severity != Severity::Info)
                    .count(),
                unlisted: opened.loaded.unlisted.clone(),
                repair: opened.repair,
                text: self.view_state(View::Text, &opened.text),
                tree: self.view_state(View::Tree, &opened.tree),
                source: opened.source(),
                search: opened.search.as_ref().map(|search| SearchState {
                    count: search.matches.len(),
                    current: search.current,
                    truncated: search.truncated,
                }),
            }),
            diff: self.diff_state(),
            history: self.history_rev,
        }
    }

    fn view_state(&self, view: View, outline: &Outline) -> ViewState {
        let marks = self.marks[view as usize];
        ViewState {
            rev: marks.rev,
            moved: marks.moved,
            rows: outline.folds.visible_count(),
            lines: outline.document.line_count(),
            row: outline.row(),
            line: outline.cursor,
            path: outline.path(),
            crumbs: crumbs(outline).unwrap_or_default(),
        }
    }

    fn diff_state(&self) -> DiffState {
        let diff = &self.diff;
        let side = |side: &Option<Side>, view, at: usize| {
            side.as_ref().map(|side| SideState {
                id: self.side_ids[at],
                name: side.loaded.name.clone(),
                path: side.loaded.path.as_deref().map(files::short),
                bytes: side.loaded.bytes,
                units: side.loaded.source.len(),
                repairs: side.loaded.repairs.len(),
                view: self.view_state(view, &side.outline),
                mark: diff.marks[at].clone().map(|mark| [mark.start, mark.end]),
            })
        };
        let filters = [
            Filter::All,
            Filter::Added,
            Filter::Removed,
            Filter::Modified,
        ];
        let rejected = |state: &&Decision| **state == Decision::Rejected;
        DiffState {
            rev: self.diff_rev,
            original: side(&diff.original, View::Original, 0),
            modified: side(&diff.modified, View::Modified, 1),
            strict: diff.strict,
            filter: diff.filter,
            counts: filters.map(|filter| diff.count(filter)),
            listed: diff.listed.len(),
            selected: diff.selected,
            applied: diff.applied(),
            rejected: diff.states.iter().filter(rejected).count(),
            unsaved: diff.unsaved,
        }
    }

    pub fn rows(&mut self, view: View, start: usize, end: usize) -> Result<RowsReply, String> {
        if self.painted.is_none() && matches!(view, View::Original | View::Modified) {
            self.painted = Some(self.diff.paint().map_err(failed)?);
        }
        let rev = self.marks[view as usize].rev;
        let rows = self.rows_of(view, start, end).map_err(failed)?;
        Ok(RowsReply { rev, rows })
    }

    fn rows_of(&self, view: View, start: usize, end: usize) -> Result<Rows, CoreError> {
        let search = match view {
            View::Text | View::Tree => self.opened.as_ref().and_then(|o| o.search.as_ref()),
            _ => None,
        };
        let painted = self
            .painted
            .as_ref()
            .and_then(|[original, modified]| match view {
                View::Original => Some(original),
                View::Modified => Some(modified),
                _ => None,
            });
        let change = |line| {
            let painted = painted?;
            let after = painted.partition_point(|(lines, _)| lines.start <= line);
            let (lines, kind) = painted.get(after.checked_sub(1)?)?;
            lines.contains(&line).then_some(*kind)
        };
        let outline = self.outline(view);
        let lines = outline.map(|outline| {
            let end = end.min(outline.folds.visible_count());
            let lines = outline.folds.lines_at(start.min(end)..end);
            lines.map(move |line| (outline, line))
        });
        let lines = lines.into_iter().flatten();
        if view == View::Tree {
            let rows = lines
                .map(|(outline, line)| tree_row(outline, line, search, usize::MAX, TREE_VALUE));
            return rows.collect::<Result<_, _>>().map(Rows::Tree);
        }
        let rows = lines.map(|(outline, line)| {
            let row = text_row(outline, line, search)?;
            Ok(TextRow {
                change: change(line),
                ..row
            })
        });
        rows.collect::<Result<_, _>>().map(Rows::Text)
    }

    pub fn node(&self, view: View) -> Result<Option<NodeReply>, String> {
        let Some(outline) = self.outline(view) else {
            return Ok(None);
        };
        let read = || {
            let line = outline.node()?;
            let node = outline.document.tree_node(line)?;
            let text = outline.document.value_text(line)?;
            // A string is easier to read as what it says.
            let shown = said(&text).unwrap_or_else(|| {
                let units = text.units();
                decode(&units[..units.len().min(MAX_NODE)]).collect()
            });
            Ok(NodeReply {
                path: outline.path(),
                kind: type_of(node.node_type),
                key: node.key.as_ref().map(name),
                index: node.index,
                count: node.child_count,
                depth: node.depth,
                units: text.len(),
                text: shown.chars().take(MAX_NODE).collect(),
            })
        };
        read().map(Some).map_err(failed)
    }

    pub fn graph(&mut self) -> Result<GraphReply, String> {
        let nothing = GraphReply {
            cards: Vec::new(),
            nodes: 0,
            truncated: false,
        };
        let Some(opened) = &mut self.opened else {
            return Ok(nothing);
        };
        if !std::mem::replace(&mut opened.framed, true) {
            // Fold what would not fit in a picture, the first time there is one.
            let graph = opened.tree.folds.graph(GRAPH_BUDGET).map_err(failed)?;
            if graph.truncated {
                let depth = opened.tree.document.depth_that_fits(GRAPH_BUDGET);
                let depth = depth.map_err(failed)?;
                self.go(View::Tree, Go::Depth(depth))?;
            }
        }
        let Some(opened) = &mut self.opened else {
            return Ok(nothing);
        };
        let reply = graph(&opened.tree, opened.search.as_ref()).map_err(failed)?;
        // A search can lead to a node past the budget. The nearest one drawn is around it.
        let is_drawn = |line| {
            let cards = &reply.cards;
            line == 0
                || cards
                    .iter()
                    .any(|card| card.rows.iter().any(|row| row.line == line))
        };
        while !is_drawn(opened.tree.cursor) {
            opened.tree.step_out().map_err(failed)?;
        }
        Ok(reply)
    }

    pub fn repairs(&self, start: usize, end: usize) -> Vec<RepairRow> {
        let all = self
            .loaded(Target::Document)
            .map_or(&[][..], |loaded| &loaded.repairs);
        let listed = all.iter().skip(start).take(end.saturating_sub(start));
        listed
            .map(|placed| RepairRow {
                at: [placed.repair.position.line, placed.repair.position.column],
                severity: placed.repair.severity,
                message: printable(&placed.repair.message.to_utf8_lossy()),
                offset: placed.offset,
                length: placed.repair.length,
            })
            .collect()
    }

    pub fn changes(&self, start: usize, end: usize) -> Vec<ChangeRow> {
        let listed = self.diff.listed.iter().skip(start);
        listed
            .take(end.saturating_sub(start))
            .map(|&at| {
                let operation = &self.diff.changes[at];
                let (kind, old, new) = previews(&operation.change, CHANGE_VALUE);
                ChangeRow {
                    kind,
                    path: segments(operation),
                    old,
                    new,
                    decision: self.diff.states[at],
                }
            })
            .collect()
    }

    /// The text of a document as it can be edited: with the changes that were applied.
    fn source(&self, target: Target) -> Option<&JsString> {
        match target {
            Target::Original => self.diff.original_text(),
            _ => self.loaded(target).map(|loaded| &loaded.source),
        }
    }

    pub fn source_text(&self, target: Target) -> String {
        self.source(target)
            .map(JsString::to_utf8_lossy)
            .unwrap_or_default()
    }

    /// The source as it was read, in rows.
    pub fn source_rows(
        &mut self,
        target: Target,
        columns: usize,
        range: [usize; 2],
        find: Option<usize>,
    ) -> SourceReply {
        let (loaded, wrapped) = match target {
            Target::Document => match &mut self.opened {
                Some(opened) => (Some(&opened.loaded), &mut opened.wrapped),
                None => (None, &mut self.side_rows[0]),
            },
            _ => {
                let (side, at) = match target {
                    Target::Modified => (&self.diff.modified, 1),
                    _ => (&self.diff.original, 0),
                };
                (side.as_ref().map(|s| &s.loaded), &mut self.side_rows[at])
            }
        };
        let Some(loaded) = loaded else {
            return SourceReply {
                count: 0,
                rows: Vec::new(),
                found: None,
            };
        };
        let text = loaded.source.units();
        wrapped.wrap(text, columns);
        SourceReply {
            count: wrapped.count(),
            rows: wrapped.rows(text, range[0], range[1]),
            found: find.map(|offset| wrapped.row_of(offset)),
        }
    }
}

fn side_of(target: Target) -> (Pane, usize) {
    match target {
        Target::Modified => (Pane::Modified, 1),
        _ => (Pane::Original, 0),
    }
}

fn keep(loaded: &Loaded, most: usize) -> Kept {
    let text = loaded.source.to_utf8_lossy();
    Kept::new(&loaded.name, &text, loaded.records.is_some(), most)
}

fn entry_item(entry: &Entry) -> EntryItem {
    let start = entry.documents.first().map_or("", |kept| &kept.text);
    let words = start
        .split_whitespace()
        .take(60)
        .collect::<Vec<_>>()
        .join(" ");
    EntryItem {
        id: entry.id(),
        title: entry.title.clone(),
        names: entry
            .documents
            .iter()
            .map(|kept| kept.name.clone())
            .collect(),
        preview: fit_start(words.chars(), 160),
        bytes: entry.documents.iter().map(|kept| kept.size).sum(),
        cut: entry.documents.iter().any(Kept::is_cut),
        time: entry.time,
        pinned: entry.pinned,
    }
}

fn minified(document: &FormattedDocument) -> Result<String, CoreError> {
    let units = compact(document, 0..document.line_count())?;
    JsString::from_units(units).to_utf8()
}

/// The items of an array, one per line.
fn lines(document: &FormattedDocument) -> Result<String, CoreError> {
    let mut out = String::new();
    let mut line = 1;
    while line < document.line_count().saturating_sub(1) {
        let end = document.line(line)?.fold_end.unwrap_or(line) + 1;
        out += &JsString::from_units(compact(document, line..end)?).to_utf8()?;
        out.push('\n');
        line = end;
    }
    Ok(out)
}

/// The containers around the selected node and the node itself, from the outside in.
fn crumbs(outline: &Outline) -> Result<Vec<Crumb>, CoreError> {
    let mut crumbs = Vec::new();
    let mut at = Some(outline.node()?);
    while let Some(line) = at.filter(|_| crumbs.len() < MAX_CRUMBS) {
        let node = outline.document.tree_node(line)?;
        let label = match (&node.key, node.index) {
            (Some(key), _) => fit_start(name(key).chars(), CARD_NAME),
            (None, Some(index)) => format!("[{index}]"),
            (None, None) => "$".into(),
        };
        crumbs.push(Crumb { label, line });
        at = outline.document.line(line)?.parent;
    }
    crumbs.reverse();
    Ok(crumbs)
}

fn fold_of(outline: &Outline, line: usize) -> Result<Fold, CoreError> {
    let entry = outline.document.line(line)?;
    Ok(match entry.fold_end {
        None => 0,
        Some(_) if outline.folds.is_collapsed(line) => 2,
        Some(_) => 1,
    })
}

fn text_row(outline: &Outline, line: usize, search: Option<&Search>) -> Result<TextRow, CoreError> {
    let text = outline.document.line_text(line)?;
    let shown = text.len().min(MAX_LINE);
    let entry = outline.document.line(line)?;
    let tokens = outline.document.line_tokens(line)?;
    let tokens = tokens.take_while(|token| token.range.start < shown);
    let (matches, current) = search.map_or((&[][..], None), |search| search.on(line));
    let clip = |at: usize| at.min(shown);
    Ok(TextRow {
        line,
        text: decode(&text[..shown]).collect(),
        tokens: tokens
            .map(|token| {
                [
                    kind_of(token.kind),
                    token.range.start,
                    clip(token.range.end),
                ]
            })
            .collect(),
        marks: (matches.iter().enumerate())
            .filter(|(_, found)| found.range.start < shown)
            .map(|(at, found)| {
                let is_current = usize::from(current == Some(at));
                [found.range.start, clip(found.range.end), is_current]
            })
            .collect(),
        fold: match entry.kind {
            LineKind::Closer => 0,
            _ => fold_of(outline, line)?,
        },
        count: entry.child_count,
        cut: text.len() - shown,
        change: None,
    })
}

fn kind_of(kind: LineTokenKind) -> usize {
    match kind {
        LineTokenKind::Key => 0,
        LineTokenKind::String => 1,
        LineTokenKind::Number => 2,
        LineTokenKind::Boolean => 3,
        LineTokenKind::Null => 4,
        LineTokenKind::Brace => 5,
        LineTokenKind::Bracket => 6,
        LineTokenKind::Colon => 7,
        LineTokenKind::Comma => 8,
    }
}

fn type_of(kind: NodeType) -> &'static str {
    match kind {
        NodeType::Object => "object",
        NodeType::Array => "array",
        NodeType::String => "string",
        NodeType::Number => "number",
        NodeType::Boolean => "boolean",
        NodeType::Null => "null",
    }
}

fn tree_row(
    outline: &Outline,
    line: usize,
    search: Option<&Search>,
    name_room: usize,
    value_room: usize,
) -> Result<TreeRow, CoreError> {
    let node = outline.document.tree_node(line)?;
    Ok(TreeRow {
        line,
        depth: node.depth,
        kind: type_of(node.node_type),
        key: (node.key.as_ref()).map(|key| fit_start(name(key).chars(), name_room)),
        index: node.index,
        value: node.value.map(|value| fit_start(decode(value), value_room)),
        count: node.child_count,
        fold: fold_of(outline, line)?,
        hits: search.map_or(Ok([0; 2]), |search| hits(outline, line, search))?,
    })
}

/// Whether the name and the value of a node have a match.
fn hits(outline: &Outline, line: usize, search: &Search) -> Result<[Hit; 2], CoreError> {
    let (matches, current) = search.on(line);
    let mut hits = [0; 2];
    if matches.is_empty() {
        return Ok(hits);
    }
    let first = outline.document.line_tokens(line)?.next();
    let name = first.filter(|token| token.kind == LineTokenKind::Key);
    let name_end = name.map_or(0, |token| token.range.end);
    for (at, found) in matches.iter().enumerate() {
        let hit = &mut hits[usize::from(found.range.start >= name_end)];
        *hit = (*hit).max(1 + Hit::from(current == Some(at)));
    }
    Ok(hits)
}

/// A card for every open container, with a row for each value in it.
fn graph(outline: &Outline, search: Option<&Search>) -> Result<GraphReply, CoreError> {
    let graph = outline.folds.graph(GRAPH_BUDGET)?;
    let mut cards = Vec::new();
    let mut card_of = std::collections::HashMap::new();
    for node in &graph.nodes {
        if node.line == 0 || (node.expandable && !node.collapsed) {
            card_of.insert(node.line, cards.len());
            let row = tree_row(outline, node.line, None, CARD_NAME, CARD_VALUE)?;
            let title = match (row.key, row.index) {
                (Some(key), _) => key,
                (None, Some(index)) => {
                    // `items[2]` says more than `2`.
                    let parent = outline.document.line(node.line)?.parent.unwrap_or(0);
                    let parent = outline.document.tree_node(parent)?.key;
                    let parent = parent.as_ref().map_or("$".into(), name);
                    format!("{}[{index}]", fit_start(parent.chars(), CARD_NAME))
                }
                (None, None) => "$".into(),
            };
            cards.push(Card {
                line: node.line,
                depth: node.depth,
                kind: row.kind,
                title,
                rows: Vec::new(),
            });
        }
    }
    for edge in &graph.edges {
        let row = tree_row(outline, edge.to, search, CARD_NAME, CARD_VALUE)?;
        cards[card_of[&edge.from]].rows.push(row);
    }
    if cards.first().is_some_and(|card| card.rows.is_empty()) {
        // A document of one value, or a folded one.
        cards[0]
            .rows
            .push(tree_row(outline, 0, search, CARD_NAME, CARD_VALUE)?);
    }
    Ok(GraphReply {
        nodes: graph.nodes.len(),
        truncated: graph.truncated,
        cards,
    })
}

/// What a string of JSON says. `None` for any other value.
fn said(text: &JsString) -> Option<String> {
    serde_json::from_str(&text.to_utf8_lossy()).ok()
}

/// Where the name of a property starts whose value starts at `value`. It can be quoted in
/// any way, or not at all, because the source may have been repaired.
fn name_before(source: &[u16], value: usize) -> Option<usize> {
    let is_one_of = |unit: u16, signs: &[u8]| signs.iter().any(|&sign| u16::from(sign) == unit);
    let trim = |end: usize| {
        let before = source.get(..end)?;
        before
            .iter()
            .rposition(|&unit| !is_one_of(unit, b" \t\r\n"))
    };
    let colon = trim(value).filter(|&at| is_one_of(source[at], b":"))?;
    let last = trim(colon)?;
    let quote = source[last];
    if is_one_of(quote, b"\"'") {
        return (0..last).rev().find(|&at| {
            let before = source[..at].iter().rev();
            let slashes = before.take_while(|&&unit| is_one_of(unit, b"\\"));
            source[at] == quote && slashes.count() % 2 == 0
        });
    }
    let mut before = source[..last].iter();
    let end = before.rposition(|&unit| is_one_of(unit, b" \t\r\n{}[],:\"'"));
    Some(end.map_or(0, |at| at + 1))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_name_of_a_value_is_found_however_it_is_written() {
        let name = |text: &str, value: &str| {
            let units: Vec<u16> = text.encode_utf16().collect();
            let start = text.find(value).unwrap();
            let name = name_before(&units, start)?;
            Some(String::from_utf16(&units[name..start]).unwrap())
        };
        assert_eq!(name(r#"{"a": 1}"#, "1").unwrap(), r#""a": "#);
        assert_eq!(name(r#"{"a\"b" : 1}"#, "1").unwrap(), r#""a\"b" : "#);
        assert_eq!(name("{x: 0, 'it' :\n1}", "1").unwrap(), "'it' :\n");
        assert_eq!(name("{x: 0,abc:1}", "1").unwrap(), "abc:");
        assert_eq!(name("abc:1", "1").unwrap(), "abc:");
        assert_eq!(name("[0, 1]", "1"), None);
        assert_eq!(name(":1", "1"), None);
        assert_eq!(name("1", "1"), None);
    }
}
