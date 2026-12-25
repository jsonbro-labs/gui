//! What the UI can ask for, and what it gets. Its twin is `ui/src/protocol.ts`.
//!
//! Lines, rows and positions count from zero, and positions are UTF-16 units, as in
//! JavaScript.

use crate::diff::{Filter, State as Decision};
use crate::history::List;
use crate::source::SourceRow;
use jsonbro_core::SearchScope;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// Where a document goes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Target {
    /// The Format and Visual views.
    Document,
    Original,
    Modified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Format,
    Visual,
    Diff,
}

/// A document as rows that fold.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum View {
    Text,
    /// Also the graph, which is the same rows drawn as cards.
    Tree,
    Original,
    Modified,
}

/// A way to move in a document, or to fold it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", tag = "to", content = "by")]
pub enum Go {
    /// Over so many rows, up if negative.
    Rows(isize),
    /// To a row, counting only those on view.
    Row(usize),
    /// To a line, opening what hides it.
    Line(usize),
    /// Open a container, or step into it.
    Enter,
    /// Close a container, or step out of it.
    Leave,
    /// To the container around.
    Out,
    /// Fold or unfold the container a line opens or closes, and go there.
    Toggle(usize),
    /// Close everything so many levels down.
    Depth(usize),
    ExpandAll,
    Deeper,
    Shallower,
}

/// What to put on the clipboard.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Copy {
    Path,
    Value,
    /// The name with the value.
    Subtree,
    /// What a string says, without quotes. Of anything else it is the value.
    Text,
    Document,
    Minified,
    ChangePath,
    ChangeValues,
    /// One line for each listed change.
    Changes,
    Original,
    Modified,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Save {
    Formatted,
    Minified,
    /// The original of a comparison, with the applied changes in it.
    Merged,
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "command",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Command {
    /// Everything the UI needs to start.
    Boot,
    State,
    Settings {
        settings: serde_json::Value,
    },
    Mode {
        mode: Mode,
    },

    /// Read files: one goes to the target, two are compared.
    Open {
        paths: Vec<PathBuf>,
        target: Target,
    },
    /// The same, with files the user picks in the system's dialog.
    Pick {
        target: Target,
    },
    /// Read what is on the system's clipboard.
    Paste {
        target: Target,
    },
    OpenText {
        name: String,
        text: String,
        target: Target,
    },
    /// Read the text of a document again after the user changed it.
    Edit {
        text: String,
        target: Target,
        /// Whether it belongs in the history. It does not while typing.
        remember: bool,
    },
    /// Add the document to the history as it is now.
    Remember,
    /// Add this document to the history and close it, unless another one is open by now.
    Clear {
        id: u64,
    },
    Close {
        target: Target,
    },
    /// Read the open document again as one document per line, or as one document.
    Lines {
        lines: bool,
    },
    /// Put the open document on one side of the comparison.
    ToDiff {
        target: Target,
    },
    Swap,

    /// The text a document was read from.
    Source {
        target: Target,
    },
    /// The same as rows of so many columns.
    SourceRows {
        target: Target,
        columns: usize,
        start: usize,
        end: usize,
        /// Also find the row of this position.
        find: Option<usize>,
    },
    /// Go to what stands at a position of the source.
    SourceAt {
        offset: usize,
    },

    Rows {
        view: View,
        start: usize,
        end: usize,
    },
    Go {
        view: View,
        #[serde(flatten)]
        go: Go,
    },
    Graph,
    /// Everything about the selected node.
    Node {
        view: View,
    },

    Repairs {
        start: usize,
        end: usize,
    },
    /// Go to a repair, or stop looking at one.
    Repair {
        index: Option<usize>,
    },

    Search {
        term: String,
        match_case: bool,
        regex: bool,
        scope: SearchScope,
    },
    SearchStep {
        forward: bool,
    },

    Changes {
        start: usize,
        end: usize,
    },
    Change {
        position: usize,
    },
    Filter {
        filter: Filter,
    },
    /// Decide about one listed change, or about all that are listed.
    Decide {
        decision: Decision,
        position: Option<usize>,
    },
    Strict {
        strict: bool,
    },

    Copy {
        what: Copy,
        view: View,
    },
    Save {
        what: Save,
    },

    History,
    HistoryOpen {
        list: List,
        id: String,
    },
    HistoryRemove {
        list: List,
        ids: Vec<String>,
    },
    HistoryPin {
        list: List,
        id: String,
    },
    HistoryRename {
        list: List,
        id: String,
        title: String,
    },

    Zoom {
        scale: f64,
    },
    Fullscreen,
}

/// What everything on view depends on. Sent after each command.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    /// Grows with every answer, so that a late one can be told apart.
    pub seq: u64,
    pub mode: Mode,
    pub document: Option<DocumentState>,
    pub diff: DiffState,
    /// Grows when the history changes.
    pub history: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentState {
    /// Another one for every document that is read.
    pub id: u64,
    pub name: String,
    pub path: Option<String>,
    pub bytes: u64,
    /// UTF-16 units of the source.
    pub units: usize,
    pub nodes: usize,
    /// How many records it has, if it is one document per line.
    pub records: Option<usize>,
    /// Whether the source was JSON as it is.
    pub valid: bool,
    pub repairs: usize,
    /// Repairs that may have changed what the document means.
    pub problems: usize,
    /// What is wrong with the source although no repair says so.
    pub unlisted: Option<String>,
    pub repair: Option<usize>,
    pub text: ViewState,
    pub tree: ViewState,
    /// Where the selected line, or the selected repair, is in the source.
    pub source: [usize; 2],
    pub search: Option<SearchState>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewState {
    /// Grows when other rows are on view.
    pub rev: u64,
    /// Grows when the selection is to be shown.
    pub moved: u64,
    /// Rows on view, and lines including folded ones.
    pub rows: usize,
    pub lines: usize,
    pub row: usize,
    pub line: usize,
    pub path: String,
    pub crumbs: Vec<Crumb>,
}

/// A container around the selected node, or the node itself.
#[derive(Debug, Serialize)]
pub struct Crumb {
    pub label: String,
    pub line: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchState {
    pub count: usize,
    pub current: usize,
    pub truncated: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffState {
    /// Grows when the changes, or what was decided about them, are others.
    pub rev: u64,
    pub original: Option<SideState>,
    pub modified: Option<SideState>,
    pub strict: bool,
    pub filter: Filter,
    /// All, added, removed and modified ones.
    pub counts: [usize; 4],
    pub listed: usize,
    pub selected: usize,
    pub applied: usize,
    pub rejected: usize,
    pub unsaved: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SideState {
    pub id: u64,
    pub name: String,
    pub path: Option<String>,
    pub bytes: u64,
    pub units: usize,
    pub repairs: usize,
    pub view: ViewState,
    /// The lines of the selected change, without the last one.
    pub mark: Option<[usize; 2]>,
}

/// Whether a row can fold: not at all, open or closed.
pub type Fold = u8;
/// Whether a search found something: no, yes, or the current match.
pub type Hit = u8;

#[derive(Debug, Serialize)]
pub struct TextRow {
    pub line: usize,
    pub text: String,
    /// Kind, start and end of each part. Kinds are in the order of `LineTokenKind`.
    pub tokens: Vec<[usize; 3]>,
    /// Start, end, and whether it is the current one.
    pub marks: Vec<[usize; 3]>,
    pub fold: Fold,
    pub count: usize,
    /// Units that were left out of a very long line.
    pub cut: usize,
    /// What changed there, in a comparison.
    pub change: Option<Filter>,
}

#[derive(Debug, Serialize)]
pub struct TreeRow {
    pub line: usize,
    pub depth: usize,
    pub kind: &'static str,
    pub key: Option<String>,
    pub index: Option<usize>,
    pub value: Option<String>,
    pub count: usize,
    pub fold: Fold,
    /// For the name and for the value.
    pub hits: [Hit; 2],
}

#[derive(Debug, Serialize)]
pub struct RowsReply {
    /// The `rev` of the view they are from.
    pub rev: u64,
    pub rows: Rows,
}

#[derive(Debug, Serialize)]
pub struct NodeReply {
    pub path: String,
    pub kind: &'static str,
    pub key: Option<String>,
    pub index: Option<usize>,
    /// Values directly in it.
    pub count: usize,
    pub depth: usize,
    /// UTF-16 units of its text.
    pub units: usize,
    /// The start of its text. A string comes without quotes and escapes.
    pub text: String,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Rows {
    Text(Vec<TextRow>),
    Tree(Vec<TreeRow>),
}

#[derive(Debug, Serialize)]
pub struct Card {
    pub line: usize,
    pub depth: usize,
    pub kind: &'static str,
    pub title: String,
    pub rows: Vec<TreeRow>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphReply {
    pub cards: Vec<Card>,
    pub nodes: usize,
    /// Whether some of what is open was too much to draw.
    pub truncated: bool,
}

#[derive(Debug, Serialize)]
pub struct RepairRow {
    /// Line and column in the source, from one.
    pub at: [usize; 2],
    pub severity: jsonbro_core::Severity,
    pub message: String,
    pub offset: usize,
    pub length: usize,
}

#[derive(Debug, Serialize)]
pub struct ChangeRow {
    pub kind: Filter,
    pub path: Vec<String>,
    pub old: Option<String>,
    pub new: Option<String>,
    pub decision: Decision,
}

#[derive(Debug, Serialize)]
pub struct SourceReply {
    pub count: usize,
    pub rows: Vec<SourceRow>,
    pub found: Option<usize>,
}

/// What a command is answered with. A failure can still have changed something, so the
/// state comes with it.
#[derive(Debug, Default, Serialize)]
pub struct Reply {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub state: Option<State>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct HistoryReply {
    pub files: Vec<FileItem>,
    pub documents: Vec<EntryItem>,
    pub comparisons: Vec<EntryItem>,
    /// Bytes of all documents together.
    pub bytes: usize,
    /// Seconds since 1970, by the clock the times were taken with.
    pub now: u64,
}

#[derive(Debug, Serialize)]
pub struct FileItem {
    /// Also its id.
    pub path: String,
    pub name: String,
    pub folder: String,
    pub time: u64,
}

#[derive(Debug, Serialize)]
pub struct EntryItem {
    pub id: String,
    pub title: Option<String>,
    pub names: Vec<String>,
    /// The start of the first document.
    pub preview: String,
    pub bytes: u64,
    /// Whether only a part of it was kept.
    pub cut: bool,
    pub time: u64,
    pub pinned: bool,
}
