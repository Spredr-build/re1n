//! A run of values of one fixed size, held in memory or read from a file by position: what an index keeps of each of
//! its parts. In memory a read is a borrow; on disk it reads only the bytes it asks for, and the system's cache keeps
//! the ones read often. Both give the same values, so an index answers the same from either.

use crate::shelf::read_at;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::borrow::Cow;
use std::fs;
use std::io::{self, Write};
use std::ops::Range;
use std::sync::Arc;

/// A value written as its bytes, the lowest first, in a fixed number of them.
pub(crate) trait Fixed: Copy {
    const SIZE: usize;
    fn read(bytes: &[u8]) -> Self;
    fn write(self, out: &mut Vec<u8>);
}

/// The first `N` bytes of `bytes`.
fn array<const N: usize>(bytes: &[u8]) -> [u8; N] {
    let mut out = [0; N];
    out.copy_from_slice(&bytes[..N]);
    out
}

impl Fixed for u8 {
    const SIZE: usize = 1;
    fn read(bytes: &[u8]) -> Self {
        bytes[0]
    }
    fn write(self, out: &mut Vec<u8>) {
        out.push(self);
    }
}

impl Fixed for u32 {
    const SIZE: usize = 4;
    fn read(bytes: &[u8]) -> Self {
        Self::from_le_bytes(array(bytes))
    }
    fn write(self, out: &mut Vec<u8>) {
        out.extend_from_slice(&self.to_le_bytes());
    }
}

impl Fixed for u64 {
    const SIZE: usize = 8;
    fn read(bytes: &[u8]) -> Self {
        Self::from_le_bytes(array(bytes))
    }
    fn write(self, out: &mut Vec<u8>) {
        out.extend_from_slice(&self.to_le_bytes());
    }
}

impl Fixed for (u32, u32) {
    const SIZE: usize = 8;
    fn read(bytes: &[u8]) -> Self {
        (u32::read(bytes), u32::read(&bytes[4..]))
    }
    fn write(self, out: &mut Vec<u8>) {
        self.0.write(out);
        self.1.write(out);
    }
}

/// Where a column was written in a file: its first byte, and how many values it has.
#[derive(Clone, Copy, Debug, Default, Serialize, Deserialize)]
pub(crate) struct Place {
    pub(crate) at: u64,
    pub(crate) len: u64,
}

pub(crate) struct Column<T>(Kept<T>);

enum Kept<T> {
    Held(Vec<T>),
    Disk { file: Arc<fs::File>, at: u64, len: usize },
}

impl<T> Default for Column<T> {
    fn default() -> Self {
        Self(Kept::Held(Vec::new()))
    }
}

impl<T> From<Vec<T>> for Column<T> {
    fn from(values: Vec<T>) -> Self {
        Self(Kept::Held(values))
    }
}

impl<T> Column<T> {
    /// The values, to add to while the column is made in memory.
    ///
    /// # Panics
    ///
    /// On a column read from disk: what was written there is not changed.
    pub(crate) fn held(&mut self) -> &mut Vec<T> {
        match &mut self.0 {
            Kept::Held(values) => values,
            Kept::Disk { .. } => panic!("a column on disk is not added to"),
        }
    }
}

impl<T: Fixed> Column<T> {
    /// The column written at `place` in `file`, read from there when it is asked for.
    ///
    /// # Panics
    ///
    /// Only with more values than memory can number.
    pub(crate) fn on_disk(file: &Arc<fs::File>, place: Place) -> Self {
        let len = usize::try_from(place.len).expect("a column that fits in memory");
        Self(Kept::Disk { file: Arc::clone(file), at: place.at, len })
    }

    /// The column written at `place` in `file`, read whole into memory.
    pub(crate) fn read_whole(file: &fs::File, place: Place) -> io::Result<Vec<T>> {
        let len = usize::try_from(place.len).map_err(io::Error::other)?;
        let mut bytes = vec![0; len * T::SIZE];
        read_at(file, &mut bytes, place.at)?;
        Ok(bytes.chunks_exact(T::SIZE).map(T::read).collect())
    }

    pub(crate) fn len(&self) -> usize {
        match &self.0 {
            Kept::Held(values) => values.len(),
            Kept::Disk { len, .. } => *len,
        }
    }

    /// The value at `at`.
    ///
    /// # Panics
    ///
    /// When `at` is past the end, or the file can no longer be read as it was written.
    pub(crate) fn get(&self, at: usize) -> T {
        match &self.0 {
            Kept::Held(values) => values[at],
            Kept::Disk { .. } => T::read(&self.bytes(at..at + 1)),
        }
    }

    /// The values in `range`.
    ///
    /// # Panics
    ///
    /// When the range is past the end, or the file can no longer be read as it was written.
    pub(crate) fn slice(&self, range: Range<usize>) -> Cow<'_, [T]> {
        match &self.0 {
            Kept::Held(values) => Cow::Borrowed(&values[range]),
            Kept::Disk { .. } => Cow::Owned(self.bytes(range).chunks_exact(T::SIZE).map(T::read).collect()),
        }
    }

    /// The number of values before the first one `keep` is false for, when it is true for some first run and false for
    /// the rest: found by halving, as [`slice::partition_point`].
    pub(crate) fn partition_point(&self, mut keep: impl FnMut(T) -> bool) -> usize {
        if let Kept::Held(values) = &self.0 {
            return values.partition_point(|&value| keep(value));
        }
        let (mut low, mut high) = (0, self.len());
        while low < high {
            let middle = low + (high - low) / 2;
            if keep(self.get(middle)) {
                low = middle + 1;
            } else {
                high = middle;
            }
        }
        low
    }

    /// Writes the values to `out` from byte `at` on, and where they went.
    pub(crate) fn write_to(&self, out: &mut impl Write, at: &mut u64) -> io::Result<Place> {
        let place = Place { at: *at, len: self.len() as u64 };
        for from in (0..self.len()).step_by(AT_ONCE) {
            write_values(&self.slice(from..(from + AT_ONCE).min(self.len())), out, at)?;
        }
        Ok(place)
    }

    /// The bytes of the values in `range`, from the file.
    fn bytes(&self, range: Range<usize>) -> Vec<u8> {
        let Kept::Disk { file, at, len } = &self.0 else { unreachable!("only a column on disk is read from its file") };
        assert!(range.start <= range.end && range.end <= *len, "a range of the column: {range:?} of {len}");
        let mut bytes = vec![0; (range.end - range.start) * T::SIZE];
        read_at(file, &mut bytes, at + (range.start * T::SIZE) as u64).expect("the index's file, as it was written");
        bytes
    }
}

/// How many values are turned into bytes at a time while they are written.
const AT_ONCE: usize = 1 << 16;

fn write_values<T: Fixed>(values: &[T], out: &mut impl Write, at: &mut u64) -> io::Result<()> {
    let mut bytes = Vec::with_capacity(AT_ONCE.min(values.len()) * T::SIZE);
    for run in values.chunks(AT_ONCE) {
        bytes.clear();
        for &value in run {
            value.write(&mut bytes);
        }
        out.write_all(&bytes)?;
        *at += bytes.len() as u64;
    }
    Ok(())
}

/// Writes values held elsewhere to `out` from byte `at` on, as a column, and where they went.
pub(crate) fn write_slice<T: Fixed>(values: &[T], out: &mut impl Write, at: &mut u64) -> io::Result<Place> {
    let place = Place { at: *at, len: values.len() as u64 };
    write_values(values, out, at)?;
    Ok(place)
}

impl Column<u8> {
    /// The bytes in `range`, in one read when they are on disk.
    pub(crate) fn run(&self, range: Range<usize>) -> Cow<'_, [u8]> {
        match &self.0 {
            Kept::Held(values) => Cow::Borrowed(&values[range]),
            Kept::Disk { .. } => Cow::Owned(self.bytes(range)),
        }
    }

    /// The bytes in `range`, as the text they were written from.
    ///
    /// # Panics
    ///
    /// When they are not UTF-8: the column was not written from text, or its file was changed.
    pub(crate) fn text(&self, range: Range<usize>) -> Cow<'_, str> {
        match self.run(range) {
            Cow::Borrowed(bytes) => Cow::Borrowed(std::str::from_utf8(bytes).expect("a column of text")),
            Cow::Owned(bytes) => Cow::Owned(String::from_utf8(bytes).expect("a column of text")),
        }
    }
}

impl<T: Fixed + Serialize> Serialize for Column<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.slice(0..self.len()).serialize(serializer)
    }
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Column<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Vec::deserialize(deserializer).map(Self::from)
    }
}

/// A column of bytes that hold text, written in an index's JSON as that text.
pub(crate) mod as_text {
    use super::Column;
    use serde::{Deserialize, Deserializer, Serialize, Serializer};

    pub(crate) fn serialize<S: Serializer>(column: &Column<u8>, serializer: S) -> Result<S::Ok, S::Error> {
        column.text(0..column.len()).serialize(serializer)
    }

    pub(crate) fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Column<u8>, D::Error> {
        String::deserialize(deserializer).map(|text| Column::from(text.into_bytes()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_column_reads_the_same_from_disk() {
        let held: Column<(u32, u32)> =
            Column::from((0..200_000u32).map(|at| (at, at.wrapping_mul(7919))).collect::<Vec<_>>());
        let path = std::env::temp_dir().join(format!("rein-column-{}", std::process::id()));
        let (mut out, mut at) = (Vec::new(), 3u64);
        out.extend_from_slice(b"pad");
        let place = held.write_to(&mut out, &mut at).expect("written");
        std::fs::write(&path, &out).expect("written");
        let file = Arc::new(fs::File::open(&path).expect("opened"));
        std::fs::remove_file(&path).expect("removed");
        let disk = Column::<(u32, u32)>::on_disk(&file, place);
        assert_eq!(disk.len(), held.len());
        assert_eq!(disk.get(12_345), held.get(12_345));
        assert_eq!(disk.slice(70_000..70_010), held.slice(70_000..70_010));
        assert_eq!(disk.partition_point(|(at, _)| at < 150_001), 150_001);
        assert_eq!(Column::<(u32, u32)>::read_whole(&file, place).expect("read").len(), 200_000);
    }
}
