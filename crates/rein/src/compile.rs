//! The work done once, when something is written, so each task reads little: a short note per file, the questions
//! each file answers, and the subjects of each rule. A model does it through [`Ask`]; it never sees a task, and it can
//! be wrong. Compiling again asks only about what changed.

use crate::ask::{Ask, AskError};
use crate::clock;
use crate::lang::Lang;
use crate::store::{Doc, File, Rule, RuleSource, STORE_VERSION, Store, digest};
use crate::text::{is_space, trim};
use serde_json::{Value, json};
use std::collections::HashMap;
use unicode_normalization::UnicodeNormalization;

const CONTENT_MOST: usize = 60_000;
/// A note goes in every context that shows its file, and the model writes past the words it is asked for (up to 71
/// for 12 in the bench). Eight times what is asked never cut a measured note, and bounds one that runs away or that a
/// document talked into saying more.
const NOTE_SLACK: usize = 8;

pub struct Compile<'a> {
    pub docs: &'a [File],
    pub rules: &'a [RuleSource],
    pub lang: Lang,
    pub note_words: usize,
    pub previous: Option<&'a Store>,
}

impl<'a> Compile<'a> {
    pub fn new(docs: &'a [File]) -> Self {
        Self { docs, rules: &[], lang: Lang::Es, note_words: 12, previous: None }
    }

    #[must_use]
    pub fn rules(mut self, rules: &'a [RuleSource]) -> Self {
        self.rules = rules;
        self
    }

    #[must_use]
    pub fn lang(mut self, lang: Lang) -> Self {
        self.lang = lang;
        self
    }

    #[must_use]
    pub fn previous(mut self, previous: Option<&'a Store>) -> Self {
        self.previous = previous;
        self
    }

    pub fn run(self, ask: &mut impl Ask) -> Result<Store, AskError> {
        let say = self.lang.texts();
        let same_lang = self.previous.is_some_and(|store| store.lang == self.lang.code());
        let kept: HashMap<&str, &Doc> = self
            .previous
            .map(|store| store.docs.iter().map(|doc| (doc.path.as_str(), doc)).collect())
            .unwrap_or_default();
        let mut asked = 0;
        let mut docs = Vec::with_capacity(self.docs.len());
        for file in self.docs {
            let hash = digest(&file.text);
            if let Some(before) = kept.get(file.path.as_str()).filter(|before| same_lang && before.hash == hash) {
                docs.push(Doc { text: file.text.clone(), ..(*before).clone() });
                continue;
            }
            let head: String = file.text.chars().take(CONTENT_MOST).collect();
            let content = format!("{}: {}\n\n{head}", say.file, file.path);
            let note = capped(&one_line(&ask.ask(&say.note(self.note_words), &content)?), self.note_words * NOTE_SLACK);
            let questions = trim(&ask.ask(say.questions, &content)?).to_owned();
            asked += 2;
            docs.push(Doc { path: file.path.clone(), hash, text: file.text.clone(), note, questions });
        }

        let kept_rules: HashMap<&str, &Rule> = self
            .previous
            .map(|store| store.rules.iter().map(|rule| (rule.id.as_str(), rule)).collect())
            .unwrap_or_default();
        let changed: Vec<&RuleSource> = self
            .rules
            .iter()
            .filter(|rule| {
                !rule.always && kept_rules.get(rule.id.as_str()).is_none_or(|before| before.hash != digest(&rule.text))
            })
            .collect();
        let mut topics: HashMap<String, Vec<String>> = HashMap::new();
        if !changed.is_empty() {
            let listed =
                changed.iter().map(|rule| format!("{}: {}", rule.id, rule.text)).collect::<Vec<_>>().join("\n");
            let answer = ask.ask_json(say.topics, &listed, &topics_schema())?;
            asked += 1;
            for one in answer["rules"].as_array().into_iter().flatten() {
                let (Some(id), Some(words)) = (one["id"].as_str(), one["topics"].as_array()) else { continue };
                topics.insert(id.to_owned(), words.iter().filter_map(Value::as_str).map(bare).collect());
            }
        }
        let rules = self
            .rules
            .iter()
            .map(|rule| Rule {
                id: rule.id.clone(),
                text: rule.text.clone(),
                always: rule.always,
                hash: digest(&rule.text),
                topics: if rule.always {
                    Vec::new()
                } else {
                    topics
                        .get(&rule.id)
                        .or_else(|| kept_rules.get(rule.id.as_str()).map(|before| &before.topics))
                        .cloned()
                        .unwrap_or_default()
                },
            })
            .collect();

        Ok(Store {
            version: STORE_VERSION,
            lang: self.lang.code().to_owned(),
            note_words: self.note_words,
            compiled_at: clock::now(),
            asked,
            docs,
            rules,
        })
    }
}

fn capped(line: &str, most: usize) -> String {
    line.split(' ').take(most).collect::<Vec<_>>().join(" ")
}

fn one_line(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut in_space = false;
    for c in text.chars() {
        if is_space(c) {
            if !in_space {
                out.push(' ');
            }
            in_space = true;
        } else {
            out.push(c);
            in_space = false;
        }
    }
    trim(&out).to_owned()
}

fn bare(word: &str) -> String {
    word.to_lowercase().nfd().filter(|c| !('\u{300}'..='\u{36F}').contains(c)).collect()
}

fn topics_schema() -> Value {
    json!({
        "type": "object", "additionalProperties": false, "required": ["rules"],
        "properties": { "rules": { "type": "array", "items": {
            "type": "object", "additionalProperties": false, "required": ["id", "topics"],
            "properties": { "id": { "type": "string" }, "topics": { "type": "array", "items": { "type": "string" } } }
        } } }
    })
}
