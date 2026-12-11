//! Conversations in a store that names its voices: each piece says whose words it starts in, a task can weigh a voice
//! down without leaving it out, and the files of a pick can be read in the order they were written.

use rein::{File, Options, Rein, Request, Shelving, Store};
use std::path::PathBuf;

fn voices() -> Vec<String> {
    vec!["user".to_owned(), "assistant".to_owned()]
}

/// A conversation whose answer runs long, in paragraphs: cut, most of its pieces start past the answer's first line.
fn conversation() -> String {
    let answer = (1..=30)
        .map(|at| format!("{at}. A digital piano with weighted keys, model {at}, good for practice at home every day."))
        .collect::<Vec<_>>()
        .join("\n\n");
    format!(
        "# Session\n\nuser: I bought a Korg B1 piano last week.\nassistant: Some options:\n\n{answer}\nuser: Thanks!"
    )
}

fn store(files: Vec<File>, voices: Vec<String>) -> Store {
    Store::uncompiled(files, Vec::new(), "en").with_voices(voices)
}

fn opens_with_a_voice(text: &str) -> bool {
    text.starts_with("user: ") || text.starts_with("assistant: ")
}

#[test]
fn every_piece_of_a_turn_says_whose_it_is() {
    let files = || vec![File::new("chat.md", conversation())];
    let before = Rein::new(store(files(), Vec::new()), Options::default());
    let found = before.search("piano weighted keys practice", 100);
    assert!(
        found.iter().any(|found| !opens_with_a_voice(&found.piece.text)),
        "without voices, a piece starts mid-turn"
    );
    let after = Rein::new(store(files(), voices()), Options::default());
    let found = after.search("piano weighted keys practice", 100);
    assert!(found.len() > 2, "the answer is cut in several pieces: {}", found.len());
    for found in &found {
        assert!(opens_with_a_voice(&found.piece.text), "a piece says whose it is: {:?}", found.piece.text);
    }
    // a short question travels with the start of its answer
    let user = found.iter().find(|found| found.piece.text.contains("Korg B1")).expect("the user's turn");
    assert!(
        user.piece.text.starts_with("user: I bought a Korg B1 piano last week.\nassistant: Some options:"),
        "{:?}",
        user.piece.text
    );
    // a turn starts its own piece, so the user's words never sit at the tail of the assistant's
    let thanks = after.search("thanks", 10);
    assert_eq!(thanks.first().map(|found| found.piece.text.as_str()), Some("user: Thanks!"));
    let thanks = before.search("thanks", 10);
    assert_ne!(thanks.first().map(|found| found.piece.text.as_str()), Some("user: Thanks!"), "without voices it does");
}

#[test]
fn a_voice_weighed_down_comes_after_without_being_left_out() {
    let files = || {
        vec![
            File::new("a.md", "assistant: The piano, the piano, the piano: a piano is a piano for piano lessons."),
            // it starts in the assistant's voice, and weighs as the user's words it holds
            File::new("b.md", "assistant: Ok.\nuser: I play the piano on Sundays with my daughter."),
        ]
    };
    let first_file = |options: Options| {
        let rein = Rein::new(store(files(), voices()), Options { whole: Some(0), ..options });
        let first = rein.context(Request::new("piano")).first;
        let (a, b) = (first.find("[a.md]"), first.find("[b.md]"));
        (a, b)
    };
    let (a, b) = first_file(Options::default());
    assert!(a.expect("a.md is shown") < b.expect("b.md is shown"), "by its words alone the assistant comes first");
    let lower = Options { voices: vec![("assistant".to_owned(), 0.2)], ..Options::default() };
    let (a, b) = first_file(lower.clone());
    assert!(b.expect("b.md is shown") < a.expect("a.md is still shown"), "weighed down, it comes after");
    let one = Rein::new(store(files(), voices()), Options { whole: Some(0), pieces: Some(1), ..lower });
    let first = one.context(Request::new("piano")).first;
    assert!(first.contains("[b.md]") && !first.contains("[a.md]"), "with room for one, the user's: {first}");
}

#[test]
fn files_read_in_time_are_shown_oldest_first_and_the_undated_keep_their_place() {
    let files = || {
        vec![
            File::new("march.md", "The piano piano piano recital moved to the hall.").written("2023-03-01"),
            File::new("january.md", "The piano piano lessons start.").written("2023-01-01"),
            File::new("notes.md", "Piano tuner: call on Monday about the piano."),
            File::new("february.md", "Bought a piano bench.").written("2023-02-01"),
        ]
    };
    let order = |options: Options| {
        let rein = Rein::new(store(files(), Vec::new()), Options { whole: Some(0), ..options });
        let first = rein.context(Request::new("piano")).first;
        let mut shown: Vec<(usize, &str)> = ["[march.md]", "[january.md]", "[notes.md]", "[february.md]"]
            .into_iter()
            .map(|path| (first.find(path).expect("every file is shown"), path))
            .collect();
        shown.sort_unstable();
        shown.into_iter().map(|(_, path)| path).collect::<Vec<_>>()
    };
    let ranked = order(Options::default());
    assert_eq!(ranked[0], "[march.md]", "the best piece first: {ranked:?}");
    let in_time = order(Options { in_time: true, ..Options::default() });
    let notes = ranked.iter().position(|&path| path == "[notes.md]").expect("notes.md");
    assert_eq!(in_time[notes], "[notes.md]", "the undated file keeps its place: {in_time:?}");
    let dated: Vec<&str> = in_time.into_iter().filter(|&path| path != "[notes.md]").collect();
    assert_eq!(dated, ["[january.md]", "[february.md]", "[march.md]"], "the dated files oldest first");
}

fn shelf_path(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("rein-voices-{}-{name}", std::process::id()))
}

#[test]
fn the_voices_on_disk_answer_as_in_memory() {
    let build = |disk: bool| {
        let name = if disk { "disk" } else { "memory" };
        let shelf = shelf_path(&format!("{name}.shelf"));
        let mut shelving = Shelving::create(&shelf).expect("a shelf");
        for at in 0..20 {
            shelving.add(File::new(format!("chat-{at}.md"), conversation())).expect("a file on the shelf");
        }
        let (store, kept) = shelving.store(Vec::new(), "en").expect("the store");
        let store = store.with_voices(voices());
        let options = Options { voices: vec![("assistant".to_owned(), 0.5)], ..Options::default() };
        let rein = if disk {
            let index = shelf_path("disk.index");
            let rein = Rein::shelved_on_disk(store, kept, options, &index).expect("the index on disk");
            let _ = std::fs::remove_file(index);
            rein
        } else {
            Rein::shelved(store, kept, options)
        };
        let _ = std::fs::remove_file(shelf);
        rein
    };
    let (memory, disk) = (build(false), build(true));
    for query in ["piano", "Korg B1", "weighted keys model 7", "thanks"] {
        assert_eq!(memory.context(Request::new(query)).first, disk.context(Request::new(query)).first, "{query}");
        let (ours, theirs) = (memory.search(query, 50), disk.search(query, 50));
        assert!(ours.iter().zip(&theirs).all(|(a, b)| a.piece == b.piece), "the pieces found for {query:?}");
    }
}
