//! A markdown table piece kept to its header and the rows that share words with the query.

use crate::lang::Texts;
use crate::text::words;
use std::collections::HashSet;

const MOST_ROWS: usize = 6;
const FALLBACK_ROWS: usize = 3;

/// Keeps a table's header and up to six rows that touch the query, saying how many were left out; with no row in
/// common, its first three. Anything that is not a markdown table passes whole.
pub fn trim_rows(text: &str, query: &str, path: &str, say: &Texts) -> String {
    let lines: Vec<&str> = text.split('\n').collect();
    if !lines[0].starts_with('|') || lines.len() <= 3 {
        return text.to_owned();
    }
    let (header, rows) = lines.split_at(2);
    let wanted: HashSet<String> = words(query).into_iter().collect();
    let scored: Vec<(usize, usize)> = rows
        .iter()
        .enumerate()
        .map(|(index, row)| (index, words(row).iter().filter(|word| wanted.contains(*word)).count()))
        .collect();
    let mut kept: Vec<(usize, usize)> = scored.iter().copied().filter(|&(_, score)| score > 0).collect();
    kept.sort_by_key(|&(_, score)| std::cmp::Reverse(score));
    kept.truncate(MOST_ROWS);
    kept.sort_by_key(|&(index, _)| index);
    if kept.is_empty() {
        kept = scored.into_iter().take(FALLBACK_ROWS).collect();
    }
    let left = rows.len() - kept.len();
    let mut out: Vec<String> = header.iter().map(|line| (*line).to_owned()).collect();
    out.extend(kept.iter().map(|&(index, _)| rows[index].to_owned()));
    if left > 0 {
        out.push(say.rows_left(left, path));
    }
    out.join("\n")
}
