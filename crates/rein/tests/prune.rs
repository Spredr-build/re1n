//! `Search::Adaptive` against reading every word, in whole contexts: a query with a rare word shows the section it
//! names scoring a few pieces, and a query with none is read as `Every` reads it, to the last byte. A store of files
//! with sections long and short, words common and less so, and copies, so the pick reads past its first pieces, fills
//! the last tokens with small ones and names twins.

use rein::{File, Options, Rein, Request, Search, Store};
use serde_json::json;
use std::fmt::Write;

/// A few hundred words, the first ones said by most sections and the others by some.
fn vocabulary() -> Vec<String> {
    let common = ["equipo", "cliente", "planta", "revisión", "falla", "sensor", "bomba", "voltaje", "envío", "guía"];
    common.iter().map(|word| (*word).to_owned()).chain((0..400).map(|at| format!("palabra{at}"))).collect()
}

/// Each section is headed by a word of its own, `serie<file>x<section>`: the rare words.
fn store(files: usize) -> Store {
    let words = vocabulary();
    let mut seed = 11u64;
    let mut next = move || {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        usize::try_from(seed >> 33).expect("fits")
    };
    let mut all = Vec::new();
    for file in 0..files {
        let mut text = format!("# Archivo {file}\n\n");
        for section in 0..(2 + next() % 5) {
            let length = if next() % 4 == 0 { 2 + next() % 6 } else { 20 + next() % 200 };
            let said: Vec<&str> = (0..length)
                .map(|_| {
                    let pick = next() % 1000;
                    let at = if pick < 600 { pick % 10 } else { 10 + (pick * pick + next()) % 400 };
                    words[at].as_str()
                })
                .collect();
            let body =
                if next() % 9 == 0 { "una sección repetida en muchos archivos".to_owned() } else { said.join(" ") };
            write!(text, "## Sección {section} serie{file}x{section}\n\n{body}\n\n").expect("a string takes any text");
        }
        all.push(File::new(format!("archivo/{file}.md"), text));
    }
    Store::uncompiled(all, Vec::new(), "es")
}

/// The context, what the search tool brings next, and what a third search brings, as text.
fn contexts(rein: &Rein, queries: &[&str]) -> Vec<String> {
    queries
        .iter()
        .map(|query| {
            let mut context = rein.context(Request::new(query));
            let searched = context.run("knowledge", &json!({ "query": query }));
            let resumed = rein
                .resume(context.recalled())
                .with_shown(context.shown())
                .run("knowledge", &json!({ "query": query }));
            format!("{}\n{}\n{searched:?}\n{resumed:?}", context.prefix(), context.first)
        })
        .collect()
}

/// One test, not two: what the searches cost is counted for the whole program, and tests run side by side.
#[test]
fn adaptive_shows_the_named_sections_and_reads_common_words_as_every() {
    let store = store(3000);
    let every = Rein::new(store.clone(), Options::default());
    let adaptive = Rein::new(store, Options { search: Search::Adaptive, ..Options::default() });

    let common =
        ["equipo cliente planta", "falla del sensor de voltaje", "bomba", "palabra3 palabra7", "una sección repetida"];
    let _ = rein::effort();
    let read_all = contexts(&every, &common);
    let all_cost = rein::effort();
    assert_eq!(read_all, contexts(&adaptive, &common), "no rare word: read as every word is");
    let fell_back = rein::effort();
    assert_eq!(fell_back.scored, all_cost.scored);
    assert!(fell_back.fallbacks >= common.len() as u64, "{fell_back:?}");

    let named = [
        ("serie42x1", vec!["serie42x1"]),
        ("serie7x0 serie99x1 equipo", vec!["serie7x0", "serie99x1"]),
        ("falla del sensor serie1500x0", vec!["serie1500x0"]),
        ("serie2999x1 palabra12 bomba", vec!["serie2999x1"]),
        ("serie10x0 una sección repetida", vec!["serie10x0"]),
    ];
    for (query, sections) in &named {
        let _ = rein::effort();
        let shown_all = every.context(Request::new(query)).shown();
        let all_cost = rein::effort();
        let shown_some = adaptive.context(Request::new(query)).shown();
        let some_cost = rein::effort();
        for section in sections {
            let id = &every.search(section, 1)[0].piece.id;
            assert!(shown_all.contains(id) && shown_some.contains(id), "«{query}» shows {id}");
        }
        assert_eq!(some_cost.fallbacks, 0, "«{query}»");
        // with a common word, every text that says it is scored by `Every`
        let fewer =
            if query.split_whitespace().count() > sections.len() { some_cost.scored * 10 } else { some_cost.scored };
        assert!(fewer <= all_cost.scored, "«{query}»: {some_cost:?} against {all_cost:?}");
    }
}
