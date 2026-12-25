//! What each command does: reads files and texts, asks the system, and changes the
//! workspace.

use crate::Shell;
use crate::document::{self, Loaded, Reading};
use crate::files;
use crate::history::{History, List};
use crate::settings::{self, Engine};
use crate::wire::*;
use crate::workspace::Workspace;
use jsonbro_core::SearchOptions;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

pub struct App {
    workspace: Mutex<Workspace>,
    /// The desktop around the UI. A browser does those things itself.
    shell: Option<Box<dyn Shell>>,
    settings_file: Option<PathBuf>,
}

type Outcome = Result<Option<Value>, String>;

/// Read a text as a document. Its name says whether it has one per line.
fn read(name: &str, text: &str, lines: bool, how: Reading) -> Result<Loaded, String> {
    let lines = lines || document::is_line_delimited(Path::new(name));
    let read = Loaded::from_bytes(name, text.as_bytes(), Reading { lines, ..how });
    read.map_err(|error| format!("Cannot open {name}: {error}"))
}

impl App {
    /// Read the settings and the history. What cannot be read is left as it is, and said.
    pub fn new(shell: Option<Box<dyn Shell>>) -> Self {
        let settings_file = settings::default_file();
        let mut problems = Vec::new();
        let engine = match settings_file.as_deref().map(settings::load) {
            Some(Err(error)) => {
                problems.push(format!("The settings cannot be read: {error}"));
                Engine::default()
            }
            Some(Ok(settings)) => Engine::read(&settings),
            None => Engine::default(),
        };
        let history = History::default_file().map(History::open);
        let history = history.unwrap_or_else(|| Ok(History::default()));
        let history = history.unwrap_or_else(|error| {
            // Without a file, or it would replace the one that was not understood.
            problems.push(format!("The history cannot be read: {error}"));
            History::default()
        });
        let mut workspace = Workspace::new(engine, history);
        if !problems.is_empty() {
            workspace.tell(problems.join(". "));
        }
        Self {
            workspace: Mutex::new(workspace),
            shell,
            settings_file,
        }
    }

    fn workspace(&self) -> MutexGuard<'_, Workspace> {
        // A command that panicked is over, and the others go on.
        self.workspace
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    #[cfg(not(target_family = "wasm"))]
    pub fn unsaved(&self) -> bool {
        self.workspace().unsaved()
    }

    /// Before the program ends.
    pub fn keep_typed(&self) {
        self.workspace().keep_typed();
    }

    /// Go on counting answers from here, for a page that had an instance before this one.
    #[cfg(target_family = "wasm")]
    pub fn count_from(&self, seq: u64) {
        self.workspace().count_from(seq);
    }

    /// Do what a command says, and tell what became of it.
    pub fn answer(&self, command: Command) -> Reply {
        let only_reads = matches!(
            command,
            Command::Rows { .. }
                | Command::Source { .. }
                | Command::SourceRows { .. }
                | Command::Node { .. }
                | Command::Repairs { .. }
                | Command::Changes { .. }
                | Command::History
                | Command::Settings { .. }
                | Command::Zoom { .. }
                | Command::Fullscreen
        );
        // New settings change what is on view only if the engine needs them.
        let engine = self.workspace().engine;
        let outcome = self.run(command);
        let mut workspace = self.workspace();
        let with_state = !only_reads || engine != workspace.engine;
        let mut reply = Reply {
            state: with_state.then(|| workspace.state()),
            notice: workspace.take_notice(),
            ..Reply::default()
        };
        match outcome {
            Ok(data) => reply.data = data,
            Err(error) => reply.error = Some(error),
        }
        reply
    }

    fn run(&self, command: Command) -> Outcome {
        let how = self.workspace().engine.reading();
        match command {
            Command::Boot => return self.boot(),
            Command::State => {}
            Command::Settings { settings } => self.configure(&settings)?,
            Command::Mode { mode } => self.workspace().go_to_mode(mode)?,

            Command::Open { paths, target } => self.open(&paths, target, how)?,
            Command::Pick { target } => {
                if let Some(shell) = &self.shell {
                    let title = match target {
                        Target::Document => "Open one document, or two to compare",
                        Target::Original => "Open the original document",
                        Target::Modified => "Open the modified document",
                    };
                    let paths = shell.open_files(title, target == Target::Document);
                    self.open(&paths, target, how)?;
                }
            }
            Command::Paste { target } => {
                let shell = self.shell.as_ref().ok_or("There is no clipboard here")?;
                let text = shell.paste()?;
                if text.trim().is_empty() {
                    return Err("The clipboard has no text".into());
                }
                let loaded = read("Clipboard", &text, false, how)?;
                self.workspace().show(loaded, target, true)?;
            }
            Command::OpenText { name, text, target } => {
                let loaded = read(&name, &text, false, how)?;
                self.workspace().show(loaded, target, true)?;
            }
            Command::Edit {
                text,
                target,
                remember,
            } => {
                let (name, lines, _) = self.workspace().edited(target);
                let loaded = read(&name, &text, lines, how)?;
                let id = self.workspace().show_edited(loaded, target, remember)?;
                return Ok(Some(json!({ "id": id })));
            }
            Command::Remember => self.workspace().remember_document(),
            Command::Clear { id } => self.workspace().clear(id)?,
            Command::Close { target } => self.workspace().close(target)?,
            Command::Lines { lines } => {
                let mut workspace = self.workspace();
                let loaded = workspace.read_again(Some(lines))?;
                workspace.show(loaded, Target::Document, false)?;
            }
            Command::ToDiff { target } => {
                let mut workspace = self.workspace();
                let loaded = workspace.read_again(None)?;
                workspace.show(loaded, target, true)?;
            }
            Command::Swap => self.workspace().swap()?,

            Command::Source { target } => {
                return Ok(Some(json!(self.workspace().source_text(target))));
            }
            Command::SourceRows {
                target,
                columns,
                start,
                end,
                find,
            } => {
                let mut workspace = self.workspace();
                let reply = workspace.source_rows(target, columns, [start, end], find);
                return Ok(Some(json!(reply)));
            }
            Command::SourceAt { offset } => self.workspace().source_at(offset)?,

            Command::Rows { view, start, end } => {
                return Ok(Some(json!(self.workspace().rows(view, start, end)?)));
            }
            Command::Go { view, go } => self.workspace().go(view, go)?,
            Command::Graph => return Ok(Some(json!(self.workspace().graph()?))),
            Command::Node { view } => return Ok(Some(json!(self.workspace().node(view)?))),
            Command::Repairs { start, end } => {
                return Ok(Some(json!(self.workspace().repairs(start, end))));
            }
            Command::Repair { index } => self.workspace().select_repair(index)?,

            Command::Search {
                term,
                match_case,
                regex,
                scope,
            } => {
                let options = SearchOptions {
                    match_case,
                    regex,
                    scope,
                    ..SearchOptions::default()
                };
                self.workspace().search(&term, options)?;
            }
            Command::SearchStep { forward } => self.workspace().step(forward)?,

            Command::Changes { start, end } => {
                return Ok(Some(json!(self.workspace().changes(start, end))));
            }
            Command::Change { position } => self.workspace().change_at(position)?,
            Command::Filter { filter } => self.workspace().filter(filter)?,
            Command::Decide { decision, position } => {
                self.workspace().decide(decision, position)?;
            }
            Command::Strict { strict } => self.workspace().strict(strict)?,

            Command::Copy { what, view } => {
                let text = self.workspace().copy(what, view)?;
                return match &self.shell {
                    Some(shell) => shell.copy(text).map(|()| None),
                    None => Ok(Some(json!({ "text": text }))),
                };
            }
            Command::Save { what } => return self.save(what),

            Command::History => return Ok(Some(json!(self.workspace().listed_history()))),
            Command::HistoryOpen { list, id } => match list {
                List::Files => self.open(&[id.into()], Target::Document, how)?,
                _ => {
                    let documents = self.workspace().recall(list, &id)?;
                    for (kept, target) in documents {
                        let loaded = read(&kept.name, &kept.text, kept.lines, how)?;
                        self.workspace().show(loaded, target, false)?;
                    }
                }
            },
            Command::HistoryRemove { list, ids } => {
                self.in_history(list, &ids, |history, found| history.remove(list, found));
            }
            Command::HistoryPin { list, id } => {
                let mut is_pinned = true;
                self.in_history(list, &[id], |history, found| {
                    if let Some(&position) = found.first() {
                        is_pinned = history.pin(list, position)?;
                    }
                    Ok(())
                });
                if !is_pinned {
                    return Err("No more than 10 can be pinned".into());
                }
            }
            Command::HistoryRename { list, id, title } => {
                self.in_history(list, &[id], |history, found| {
                    let first = found.first();
                    first.map_or(Ok(()), |&position| history.rename(list, position, &title))
                });
            }

            Command::Zoom { scale } => {
                if !(0.5..=3.0).contains(&scale) {
                    return Err(format!("{scale} is not a zoom from 0.5 to 3"));
                }
                if let Some(shell) = &self.shell {
                    shell.zoom(scale)?;
                }
            }
            Command::Fullscreen => {
                if let Some(shell) = &self.shell {
                    shell.fullscreen()?;
                }
            }
        }
        Ok(None)
    }

    fn boot(&self) -> Outcome {
        let settings = self.settings_file.as_deref().map(settings::load);
        // One that cannot be read must not be replaced by the defaults either.
        let writable = matches!(settings, Some(Ok(_)));
        let settings = settings.and_then(Result::ok).unwrap_or_default();
        Ok(Some(json!({
            "version": env!("CARGO_PKG_VERSION"),
            "platform": std::env::consts::OS,
            "native": self.shell.is_some(),
            "page": cfg!(target_family = "wasm"),
            "settings": settings,
            "settingsFile": self.settings_file.as_deref().map(files::short),
            "historyFile": History::default_file().as_deref().map(files::short),
            "writable": writable,
        })))
    }

    fn configure(&self, settings: &Value) -> Result<(), String> {
        let engine = Engine::read(settings);
        let changed = engine != self.workspace().engine;
        if changed {
            self.workspace().configure(engine)?;
        }
        let Some(file) = &self.settings_file else {
            return Ok(());
        };
        // A file that was not understood is the user's to look at.
        let saved = settings::load(file).and_then(|_| settings::save(file, settings));
        saved.map_err(|error| format!("The settings were not saved: {error}"))
    }

    /// Open files: one goes where it is wanted, and two are compared.
    pub fn open(&self, paths: &[PathBuf], target: Target, how: Reading) -> Result<(), String> {
        let targets = match paths.len() {
            0 => return Ok(()),
            1 => vec![target],
            2 => vec![Target::Original, Target::Modified],
            count => {
                return Err(format!(
                    "{count} files are too many. Open one, or two to compare"
                ));
            }
        };
        // Both are read before either replaces what is on view.
        let loaded = paths.iter().map(|path| document::open(path, how));
        let loaded = loaded.collect::<Result<Vec<_>, _>>()?;
        let mut workspace = self.workspace();
        for (loaded, target) in loaded.into_iter().zip(targets) {
            workspace.show(loaded, target, true)?;
        }
        Ok(())
    }

    /// Open the files the program was started with.
    #[cfg(not(target_family = "wasm"))]
    pub fn open_first(&self, paths: &[PathBuf]) {
        let how = self.workspace().engine.reading();
        if let Err(error) = self.open(paths, Target::Document, how) {
            self.workspace().tell(error);
        }
    }

    fn save(&self, what: Save) -> Outcome {
        let (folder, name) = self.workspace().save_as(what)?;
        let Some(shell) = &self.shell else {
            let mut workspace = self.workspace();
            let text = workspace.text_to_save(what, Path::new(&name))?;
            workspace.was_saved(what);
            return Ok(Some(json!({ "name": name, "text": text })));
        };
        let Some(path) = shell.save_file(folder.as_deref(), &name) else {
            return Ok(None);
        };
        let text = self.workspace().text_to_save(what, &path)?;
        files::write(&path, &text)
            .map_err(|error| format!("Cannot save {}: {error}", files::short(&path)))?;
        let mut workspace = self.workspace();
        workspace.was_saved(what);
        workspace.tell(format!("Saved to {}", files::short(&path)));
        Ok(None)
    }

    /// Change entries of the history, found again by their ids.
    fn in_history(
        &self,
        list: List,
        ids: &[String],
        change: impl FnOnce(&mut History, &[usize]) -> std::io::Result<()>,
    ) {
        self.workspace().remember(|history| {
            let found = history.find(list, ids)?;
            change(history, &found)
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    /// A desktop whose dialogs were answered before.
    #[derive(Default, Clone)]
    struct Fake {
        picked: Arc<Mutex<Vec<PathBuf>>>,
        saved: Arc<Mutex<Option<PathBuf>>>,
        clipboard: Arc<Mutex<String>>,
    }
    impl Shell for Fake {
        fn open_files(&self, _: &str, _: bool) -> Vec<PathBuf> {
            self.picked.lock().unwrap().clone()
        }
        fn save_file(&self, _: Option<&Path>, _: &str) -> Option<PathBuf> {
            self.saved.lock().unwrap().clone()
        }
        fn copy(&self, text: String) -> Result<(), String> {
            *self.clipboard.lock().unwrap() = text;
            Ok(())
        }
        fn paste(&self) -> Result<String, String> {
            Ok(self.clipboard.lock().unwrap().clone())
        }
        fn zoom(&self, _: f64) -> Result<(), String> {
            Ok(())
        }
        fn fullscreen(&self) -> Result<(), String> {
            Ok(())
        }
    }

    /// Nothing of the user's is read or written here.
    fn app(shell: Option<Fake>, settings_file: Option<PathBuf>) -> App {
        App {
            workspace: Mutex::new(Workspace::new(Engine::default(), History::default())),
            shell: shell.map(|shell| Box::new(shell) as Box<dyn Shell>),
            settings_file,
        }
    }

    /// Send a command as the UI does.
    fn send(app: &App, command: Value) -> Value {
        let command = serde_json::from_value(command.clone())
            .unwrap_or_else(|error| panic!("{command}: {error}"));
        json!(app.answer(command))
    }
    fn done(app: &App, command: Value) -> Value {
        let reply = send(app, command.clone());
        assert_eq!(reply["error"], Value::Null, "{command}");
        reply
    }
    fn text(app: &App, target: &str, text: &str) -> Value {
        let name = "a.json";
        done(
            app,
            json!({ "command": "openText", "name": name, "text": text, "target": target }),
        )
    }
    fn go(app: &App, view: &str, to: &str, by: impl Into<Value>) -> Value {
        let by: Value = by.into();
        done(
            app,
            json!({ "command": "go", "view": view, "to": to, "by": by }),
        )["state"]
            .take()
    }
    fn rows(app: &App, view: &str) -> Vec<Value> {
        let rows = json!({ "command": "rows", "view": view, "start": 0, "end": 99 });
        done(app, rows)["data"]["rows"].as_array().unwrap().clone()
    }
    fn copied(app: &App, what: &str, view: &str) -> String {
        let reply = done(
            app,
            json!({ "command": "copy", "what": what, "view": view }),
        );
        reply["data"]["text"].as_str().unwrap().to_owned()
    }

    const BROKEN: &str = "{'a': [1, 2,], b: {c: True}}";

    #[test]
    fn a_broken_document_is_repaired_and_its_repairs_lead_to_their_lines() {
        let app = app(None, None);
        let document = text(&app, "document", BROKEN)["state"]["document"].take();
        assert_eq!(document["valid"], false);
        let repairs = document["repairs"].as_u64().unwrap();
        assert!(repairs > 0 && document["problems"].as_u64().unwrap() <= repairs);
        let list = done(&app, json!({ "command": "repairs", "start": 0, "end": 99 }));
        let list = list["data"].as_array().unwrap();
        assert_eq!(list.len() as u64, repairs);
        let last = list.len() - 1;
        let state = done(&app, json!({ "command": "repair", "index": last }));
        let document = &state["state"]["document"];
        assert_eq!(document["repair"], last);
        assert_eq!(document["source"][0], list[last]["offset"]);
        // Moving on leaves the repair.
        let state = go(&app, "text", "rows", 1);
        assert_eq!(state["document"]["repair"], Value::Null);
    }

    #[test]
    fn rows_carry_colors_and_folds() {
        let app = app(None, None);
        text(&app, "document", BROKEN);
        let shown = rows(&app, "text");
        assert_eq!(shown[1]["text"], "  \"a\": [");
        assert_eq!(shown[1]["tokens"][0], json!([0, 2, 5]));
        assert_eq!(
            (&shown[1]["fold"], &shown[1]["count"]),
            (&json!(1), &json!(2))
        );
        let before = go(&app, "text", "line", 0)["document"]["text"].clone();
        let after = go(&app, "text", "toggle", 1)["document"]["text"].clone();
        assert_eq!(after["rows"], before["rows"].as_u64().unwrap() - 3);
        assert_ne!(after["rev"], before["rev"]);
        assert_eq!(rows(&app, "text")[1]["fold"], 2);
        let tree = rows(&app, "tree");
        assert_eq!(tree[1]["key"], "a");
        assert_eq!(
            (&tree[2]["index"], &tree[2]["value"]),
            (&json!(0), &json!("1"))
        );
    }

    #[test]
    fn the_picture_and_the_text_beside_it_select_the_same() {
        let app = app(None, None);
        text(&app, "document", BROKEN);
        done(&app, json!({ "command": "mode", "mode": "visual" }));
        let state = go(&app, "tree", "row", 5);
        assert_eq!(state["document"]["tree"]["path"], "$.b.c");
        assert_eq!(state["document"]["text"]["path"], "$.b.c");
        let state = go(&app, "text", "line", 2);
        assert_eq!(state["document"]["tree"]["path"], "$.a[0]");
        let crumbs = state["document"]["tree"]["crumbs"].as_array().unwrap();
        let labels: Vec<_> = crumbs.iter().map(|crumb| &crumb["label"]).collect();
        assert_eq!(labels, ["$", "a", "[0]"]);
        // Where the caret is in the source.
        let at = BROKEN.find("True").unwrap();
        let state = done(&app, json!({ "command": "sourceAt", "offset": at }));
        assert_eq!(state["state"]["document"]["tree"]["path"], "$.b.c");
    }

    #[test]
    fn a_graph_has_a_card_for_each_open_container() {
        let app = app(None, None);
        text(&app, "document", BROKEN);
        let graph = done(&app, json!({ "command": "graph" }))["data"].take();
        let titles: Vec<_> = graph["cards"].as_array().unwrap().iter().collect();
        assert_eq!(titles.len(), 3);
        assert_eq!(titles[1]["title"], "a");
        assert_eq!(titles[1]["rows"].as_array().unwrap().len(), 2);
        go(&app, "tree", "toggle", 0);
        let graph = done(&app, json!({ "command": "graph" }))["data"].take();
        assert_eq!(graph["cards"][0]["rows"][0]["fold"], 2);
    }

    #[test]
    fn a_large_graph_is_folded_until_it_fits() {
        let app = app(None, None);
        let items: Vec<_> = (0..2000).map(|n| json!({ "n": n, "x": [n] })).collect();
        text(&app, "document", &json!({ "items": items }).to_string());
        let graph = done(&app, json!({ "command": "graph" }));
        assert_eq!(graph["data"]["truncated"], false);
        let cards = graph["data"]["cards"].as_array().unwrap();
        assert!(cards.len() < 5, "{}", cards.len());
    }

    #[test]
    fn a_search_says_what_it_found_and_goes_there() {
        let app = app(None, None);
        text(&app, "document", BROKEN);
        go(&app, "text", "toggle", 1);
        let search = |term: &str, regex: bool| {
            json!({
                "command": "search", "term": term, "matchCase": false, "regex": regex,
                "scope": "all",
            })
        };
        let state = done(&app, search("[12]", true));
        let document = &state["state"]["document"];
        let found = json!({ "count": 2, "current": 0, "truncated": false });
        assert_eq!(document["search"], found);
        assert_eq!(document["text"]["path"], "$.a[0]");
        let state = done(&app, json!({ "command": "searchStep", "forward": false }));
        assert_eq!(state["state"]["document"]["text"]["path"], "$.a[1]");
        assert_eq!(rows(&app, "text")[3]["marks"][0], json!([4, 5, 1]));
        assert!(send(&app, search("[", true))["error"].is_string());
        let state = done(&app, search("", false));
        assert_eq!(state["state"]["document"]["search"], Value::Null);
    }

    #[test]
    fn changes_are_listed_applied_and_saved() {
        let folder = tempfile::tempdir().unwrap();
        let shell = Fake::default();
        let app = app(Some(shell.clone()), None);
        text(&app, "original", r#"{"a": 1, "b": 2}"#);
        let state = text(&app, "modified", r#"{"a": 1, "b": 3, "c": 4}"#);
        assert_eq!(state["state"]["diff"]["counts"], json!([2, 1, 0, 1]));
        assert_eq!(state["state"]["mode"], "diff");
        let changes = done(&app, json!({ "command": "changes", "start": 0, "end": 9 }));
        let changes = changes["data"].as_array().unwrap();
        assert!(changes.iter().any(|change| change["path"] == json!(["b"])
            && change["old"] == "2"
            && change["new"] == "3"));
        done(
            &app,
            json!({ "command": "decide", "decision": "applied", "position": null }),
        );
        assert!(app.unsaved());

        // Cancelled, which keeps them unsaved.
        done(&app, json!({ "command": "save", "what": "merged" }));
        assert!(app.unsaved());
        let path = folder.path().join("merged.json");
        *shell.saved.lock().unwrap() = Some(path.clone());
        let reply = done(&app, json!({ "command": "save", "what": "merged" }));
        assert!(reply["notice"].as_str().unwrap().starts_with("Saved to"));
        assert!(!app.unsaved());
        let merged: Value = serde_json::from_slice(&std::fs::read(path).unwrap()).unwrap();
        assert_eq!(merged, json!({ "a": 1, "b": 3, "c": 4 }));
    }

    #[test]
    fn clearing_leaves_a_newer_document_open() {
        let app = app(None, None);
        let id = |reply: Value| reply["state"]["document"]["id"].clone();
        let first = id(text(&app, "document", "[1]"));
        let second = id(text(&app, "document", "[2]"));
        let clear =
            |document: &Value| id(done(&app, json!({ "command": "clear", "id": document })));
        assert_eq!(clear(&first), second);
        assert_eq!(clear(&second), Value::Null);
        assert_eq!(app.workspace().history.lists.documents.len(), 2);
    }

    #[test]
    fn what_was_typed_is_kept_when_something_takes_its_place() {
        let app = app(None, None);
        let kept = || app.workspace().history.lists.documents.len();
        let edit = |text: &str| {
            let edit =
                json!({ "command": "edit", "text": text, "target": "document", "remember": false });
            done(&app, edit);
        };
        edit("[1");
        edit("[1, 2]");
        assert_eq!(kept(), 0);
        text(&app, "document", "{}");
        assert_eq!(kept(), 2);
        edit("[3]");
        done(&app, json!({ "command": "close", "target": "document" }));
        assert_eq!(kept(), 3);
        edit("[4]");
        app.keep_typed();
        app.keep_typed();
        assert_eq!(kept(), 4);
    }

    #[test]
    fn records_are_saved_as_lines_if_the_name_says_so() {
        let app = app(None, None);
        let lines = "{\"a\": 1}\n{\"a\": [2, 3]}\n";
        let state = text(&app, "document", lines);
        assert_eq!(state["state"]["document"]["records"], 2);
        let saved = done(&app, json!({ "command": "save", "what": "formatted" }));
        assert_eq!(saved["data"]["name"], "a.formatted.ndjson");
        assert_eq!(saved["data"]["text"], "{\"a\":1}\n{\"a\":[2,3]}\n");
        let saved = done(&app, json!({ "command": "save", "what": "minified" }));
        assert_eq!(saved["data"]["text"], "[{\"a\":1},{\"a\":[2,3]}]\n");
    }

    #[test]
    fn one_file_is_opened_and_two_are_compared() {
        let folder = tempfile::tempdir().unwrap();
        let file = |name: &str| {
            let path = folder.path().join(name);
            std::fs::write(&path, format!("[\"{name}\"]")).unwrap();
            path
        };
        let shell = Fake::default();
        let app = app(Some(shell.clone()), None);
        let pick = json!({ "command": "pick", "target": "document" });
        *shell.picked.lock().unwrap() = vec![file("a.json")];
        let state = done(&app, pick.clone())["state"].take();
        assert_eq!(state["document"]["name"], "a.json");
        *shell.picked.lock().unwrap() = vec![file("b.json"), file("c.json")];
        let state = done(&app, pick.clone())["state"].take();
        assert_eq!(state["diff"]["modified"]["name"], "c.json");
        assert_eq!(state["mode"], "diff");
        // Neither side changes when one cannot be read.
        *shell.picked.lock().unwrap() = vec![file("d.json"), "no such file".into()];
        let reply = send(&app, pick);
        assert!(reply["error"].as_str().unwrap().contains("no such file"));
        assert_eq!(reply["state"]["diff"]["original"]["name"], "b.json");
        let history = done(&app, json!({ "command": "history" }))["data"].take();
        let names: Vec<_> = history["files"].as_array().unwrap().iter().collect();
        assert_eq!(names.len(), 3);
        assert_eq!(
            history["comparisons"][0]["names"],
            json!(["b.json", "c.json"])
        );
    }

    #[test]
    fn the_history_gives_back_what_was_open() {
        let app = app(None, None);
        text(&app, "document", "[1]");
        text(&app, "document", "[2]");
        let list = |app: &App| {
            let history = done(app, json!({ "command": "history" }));
            history["data"]["documents"].as_array().unwrap().clone()
        };
        let old = list(&app)[1]["id"].clone();
        let entry = |command: &str| json!({ "command": command, "list": "documents", "id": old });
        done(&app, entry("historyOpen"));
        assert_eq!(copied(&app, "minified", "text"), "[1]");
        done(&app, entry("historyPin"));
        let mut rename = entry("historyRename");
        rename["title"] = json!("Mine");
        done(&app, rename);
        assert_eq!(
            (&list(&app)[1]["pinned"], &list(&app)[1]["title"]),
            (&json!(true), &json!("Mine"))
        );
        let remove = json!({ "command": "historyRemove", "list": "documents", "ids": [old] });
        done(&app, remove);
        assert_eq!(list(&app).len(), 1);
        assert!(send(&app, entry("historyOpen"))["error"].is_string());
    }

    #[test]
    fn an_edited_document_keeps_its_name_and_its_view() {
        let app = app(None, None);
        text(&app, "document", "[1]");
        done(&app, json!({ "command": "mode", "mode": "visual" }));
        let edit = json!({
            "command": "edit", "text": "[1, 2]", "target": "document", "remember": false,
        });
        let state = done(&app, edit)["state"].take();
        assert_eq!(state["mode"], "visual");
        assert_eq!(state["document"]["name"], "a.json");
        let history = done(&app, json!({ "command": "history" }));
        assert_eq!(history["data"]["documents"].as_array().unwrap().len(), 1);
    }

    #[test]
    fn copies_are_what_they_say() {
        let app = app(None, None);
        text(&app, "document", BROKEN);
        go(&app, "text", "line", 1);
        assert_eq!(copied(&app, "path", "text"), "$.a");
        assert_eq!(
            copied(&app, "value", "text")
                .split_whitespace()
                .collect::<String>(),
            "[1,2]"
        );
        assert!(copied(&app, "subtree", "text").starts_with("\"a\": ["));
        assert_eq!(
            copied(&app, "minified", "text"),
            r#"{"a":[1,2],"b":{"c":true}}"#
        );
        assert!(
            send(
                &app,
                json!({ "command": "copy", "what": "original", "view": "text" })
            )["error"]
                .is_string()
        );
    }

    #[test]
    fn a_node_is_shown_as_what_it_says() {
        let app = app(None, None);
        text(&app, "document", r#"{"a": ["x\n\"y\""]}"#);
        go(&app, "text", "line", 2);
        let node = done(&app, json!({ "command": "node", "view": "text" }))["data"].take();
        assert_eq!(
            (&node["path"], &node["kind"]),
            (&json!("$.a[0]"), &json!("string"))
        );
        assert_eq!(node["text"], "x\n\"y\"");
        go(&app, "text", "line", 1);
        let node = done(&app, json!({ "command": "node", "view": "text" }))["data"].take();
        assert_eq!(
            (&node["kind"], &node["count"]),
            (&json!("array"), &json!(1))
        );
    }

    #[test]
    fn another_indent_shows_at_once_and_is_kept() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("gui-settings.json");
        let app = app(None, Some(file.clone()));
        text(&app, "document", BROKEN);
        go(&app, "text", "line", 2);
        let settings = json!({ "command": "settings", "settings": { "indent": 4 } });
        let state = done(&app, settings.clone())["state"].take();
        assert_eq!(state["document"]["text"]["path"], "$.a[0]");
        assert_eq!(rows(&app, "text")[2]["text"], "        1,");
        assert_eq!(settings::load(&file).unwrap()["indent"], 4);
        // What it does not understand is not replaced.
        std::fs::write(&file, "mine").unwrap();
        assert!(send(&app, settings)["error"].is_string());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "mine");
        assert_eq!(
            done(&app, json!({ "command": "boot" }))["data"]["writable"],
            false
        );
    }

    #[test]
    fn a_document_too_large_to_compare_is_refused() {
        let app = app(None, None);
        let settings = json!({ "compareLimitMb": 0 });
        app.workspace().configure(Engine::read(&settings)).unwrap();
        let command = json!({
            "command": "openText", "name": "a", "text": "[1]", "target": "original",
        });
        let reply = send(&app, command);
        assert!(reply["error"].as_str().unwrap().contains("not compared"));
        assert_eq!(reply["state"]["diff"]["original"], Value::Null);
    }

    #[test]
    fn the_source_comes_in_rows_as_wide_as_there_is_room() {
        let app = app(None, None);
        text(&app, "document", "[1,\n22222222]");
        let reply = done(
            &app,
            json!({
                "command": "sourceRows", "target": "document", "columns": 4,
                "start": 0, "end": 9, "find": 9,
            }),
        );
        assert_eq!(
            (&reply["data"]["count"], &reply["data"]["found"]),
            (&json!(4), &json!(2))
        );
        assert_eq!(
            reply["data"]["rows"][1],
            json!({ "line": 2, "start": 4, "text": "2222" })
        );
    }
}
