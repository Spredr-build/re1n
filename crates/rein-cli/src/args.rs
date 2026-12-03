//! `rein <command> [words…] [--flag value…]`: every flag takes a value, and every other word is positional.

pub struct Args {
    pub command: String,
    pub words: Vec<String>,
    flags: Vec<(String, String)>,
}

impl Args {
    pub fn parse(mut raw: impl Iterator<Item = String>) -> Self {
        let command = raw.next().unwrap_or_default();
        let mut words = Vec::new();
        let mut flags = Vec::new();
        while let Some(word) = raw.next() {
            match word.strip_prefix("--") {
                Some(name) => flags.push((name.to_owned(), raw.next().unwrap_or_default())),
                None => words.push(word),
            }
        }
        Self { command, words, flags }
    }

    pub fn flag(&self, name: &str) -> Option<&str> {
        self.flags.iter().find(|(flag, _)| flag == name).map(|(_, value)| value.as_str())
    }
}
