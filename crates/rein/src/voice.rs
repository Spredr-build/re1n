//! Who says each part of a file, when the store names the voices its files are written in ([`crate::Store::voices`]):
//! a line that starts with a voice and «: » starts that voice's turn, and the turn runs to the next such line.
//!
//! Each turn starts its own piece, so a voice's words never sit at the tail of another voice's piece. A turn shorter
//! than half a piece travels on with the start of the turn after it: a short question stays with the start of its
//! answer. A piece that starts past the first line of a turn says whose it is, so a model that reads it alone still
//! knows who said it. A task can weigh a voice down ([`crate::Options::voices`]); a piece weighs as the heaviest voice
//! it holds, so a voice weighed down never drags down another voice's words.
//!
//! Rein reads no name as a voice by itself: «Note:» or «Title:» open lines in prose and in conversations alike, and
//! only whoever makes the store knows how its files write who speaks.

/// At most this many voices are read: a piece keeps its voice in one byte, 0 for none.
pub(crate) const MOST_VOICES: usize = 255;

/// A piece keeps which of the first this many voices it holds, a bit each; a later voice weighs a piece only as the
/// voice it starts in.
pub(crate) const HELD_VOICES: usize = 16;

/// Where each turn of a text starts, in order: the byte its line starts at, and its voice by its place among the
/// store's voices. Empty with no voices.
pub(crate) fn turns(text: &str, voices: &[String]) -> Vec<(usize, usize)> {
    let mut starts = Vec::new();
    if voices.is_empty() {
        return starts;
    }
    let mut line = 0;
    loop {
        if let Some(voice) = voices.iter().position(|voice| opens(&text[line..], voice)) {
            starts.push((line, voice));
        }
        match text[line..].find('\n') {
            Some(end) => line += end + 1,
            None => return starts,
        }
    }
}

/// The voice whose turn the byte `at` of a text is in, by the text's [`turns`]: none before the first.
pub(crate) fn at(turns: &[(usize, usize)], at: usize) -> Option<usize> {
    let after = turns.partition_point(|&(start, _)| start <= at);
    after.checked_sub(1).map(|last| turns[last].1)
}

/// The voices a piece from byte `from` to byte `to` of a text holds, by the text's [`turns`]: a bit for each of the
/// first [`HELD_VOICES`].
pub(crate) fn held(turns: &[(usize, usize)], from: usize, to: usize) -> u16 {
    let first = turns.partition_point(|&(start, _)| start <= from);
    let last = turns.partition_point(|&(start, _)| start < to);
    turns[first.saturating_sub(1)..last]
        .iter()
        .filter(|&&(start, voice)| start < to && voice < HELD_VOICES)
        .fold(0, |held, &(_, voice)| held | 1 << voice)
}

/// A text cut where its turns start, so each turn starts a run; a run shorter than `short` characters goes on into the
/// next turn. What comes before the first turn is a run as well. No run is empty.
pub(crate) fn runs<'t>(text: &'t str, turns: &[(usize, usize)], short: usize) -> Vec<&'t str> {
    let mut runs = Vec::new();
    let mut from = 0;
    for &(start, _) in turns {
        if start > from && text[from..start].chars().count() >= short {
            runs.push(&text[from..start]);
            from = start;
        }
    }
    runs.push(&text[from..]);
    runs.retain(|run| !run.trim().is_empty());
    runs
}

/// Whether a text starts with this voice and «: », as a turn of it does.
pub(crate) fn opens(text: &str, voice: &str) -> bool {
    text.strip_prefix(voice).is_some_and(|rest| rest.starts_with(": "))
}

/// The voices a store names, as its pieces keep them: none empty, each once, at most [`MOST_VOICES`].
pub(crate) fn kept(voices: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for voice in voices {
        if !voice.is_empty() && !out.contains(voice) && out.len() < MOST_VOICES {
            out.push(voice.clone());
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn voices() -> Vec<String> {
        vec!["user".to_owned(), "assistant".to_owned()]
    }

    #[test]
    fn a_turn_runs_to_the_next_voice_and_a_line_inside_it_is_not_a_voice() {
        let text = "Before.\nuser: I got a piano.\nassistant: Nice.\n\nNote: tune it.\n\nuser: Thanks";
        let turns = turns(text, &voices());
        let line = |words: &str| text.find(words).unwrap();
        assert_eq!(turns, vec![(line("user: I"), 0), (line("assistant"), 1), (line("user: Thanks"), 0)]);
        assert_eq!(at(&turns, 0), None, "before the first turn");
        assert_eq!(at(&turns, text.find("Note").unwrap()), Some(1), "inside the assistant's turn");
        assert_eq!(at(&turns, text.find("Thanks").unwrap()), Some(0));
        assert_eq!(super::turns(text, &[]), Vec::new());
    }

    #[test]
    fn each_turn_starts_a_run_and_a_short_one_goes_on_into_the_next() {
        let text = "user: Short?\nassistant: A long answer here.\nuser: Long, it stands alone.\nassistant: Ok.";
        let turns = turns(text, &voices());
        let runs = runs(text, &turns, 20);
        assert_eq!(
            runs,
            vec!["user: Short?\nassistant: A long answer here.\n", "user: Long, it stands alone.\n", "assistant: Ok."]
        );
        let first = runs[0].len();
        assert_eq!(held(&turns, 0, first), 0b11, "the question and its answer");
        assert_eq!(held(&turns, first, text.len()), 0b11);
        assert_eq!(held(&turns, first, first + 10), 0b01, "inside the user's turn");
        assert_eq!(held(&turns, text.find("answer").unwrap(), first), 0b10, "inside the assistant's turn");
        assert_eq!(super::runs("no turns", &[], 20), vec!["no turns"]);
    }

    #[test]
    fn a_voice_is_its_whole_name_and_a_colon_and_a_space() {
        assert!(opens("user: hi", "user"));
        assert!(!opens("username: hi", "user"));
        assert!(!opens("user:hi", "user"));
        assert_eq!(kept(&["a".into(), String::new(), "a".into(), "b".into()]), vec!["a", "b"]);
    }
}
