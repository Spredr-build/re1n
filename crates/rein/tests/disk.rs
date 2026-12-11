//! An index written to a file and read from there answers as the one built in memory, to the byte: the contexts, the
//! search, the ranking and the words, with the texts on a shelf as re1n keeps them.

use rein::{File, Options, Rein, Request, Search, Shelving};
use std::fmt::Write as _;
use std::path::PathBuf;

const COMMON: &str = "el cliente pide la tarifa del plan y la factura del mes";

/// A store that reaches every part of the index: notes with sections, words said by most pieces (their postings get
/// waypoints), words said once, tables whose rows go out under their header again (kept as copies, not spans), long
/// lines, and a vocabulary of many blocks.
fn files() -> Vec<File> {
    let mut files = Vec::new();
    for at in 0..420 {
        let text = format!(
            "# Nota {at}\n\n## Cobros\n{COMMON}. La palabra única{at} sale aquí, con reembolso{} y moneda{}.\n\n\
             ## Envíos\nEl paquete {at} sale por la ruta{} hacia la bodega{}. {COMMON}.\n",
            at % 7,
            at % 13,
            at % 29,
            at % 41,
        );
        files.push(File::new(format!("notas/{at:03}.md"), text).written(&format!("2026-0{}-1{}", 1 + at % 9, at % 10)));
    }
    for at in 0..12 {
        let mut csv = String::from("cliente,plan,tarifa,ciudad\n");
        for row in 0..90 {
            let _ = writeln!(csv, "cliente{row},plan{},{}.{} USD,ciudad{}", row % 5, row * 3 + at, row % 100, row % 17);
        }
        files.push(File::new(format!("tablas/{at}.csv"), csv));
    }
    let long = (0..400).fold(String::new(), |mut long, at| {
        let _ = write!(long, "linea{at} del registro con el cliente y la tarifa; ");
        long
    });
    files.push(File::new("registro.log", long));
    files
}

fn shelf_path(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("rein-disk-{}-{name}", std::process::id()))
}

/// The same files on a shelf of their own, and Rein over them with the index in memory or on disk.
fn rein(options: &Options, disk: bool) -> Rein {
    let name = format!("{}-{:?}-{}", if disk { "disk" } else { "memory" }, options.search, options.budget);
    let shelf = shelf_path(&format!("{name}.shelf"));
    let mut shelving = Shelving::create(&shelf).expect("a shelf");
    for file in files() {
        shelving.add(file).expect("a file on the shelf");
    }
    let (store, shelf_kept) = shelving.store(Vec::new(), "es").expect("the store");
    let rein = if disk {
        let index = shelf_path(&format!("{name}.index"));
        let rein = Rein::shelved_on_disk(store, shelf_kept, options.clone(), &index).expect("the index on disk");
        let _ = std::fs::remove_file(index);
        rein
    } else {
        Rein::shelved(store, shelf_kept, options.clone())
    };
    let _ = std::fs::remove_file(shelf);
    rein
}

const QUERIES: &[&str] = &[
    "tarifa del plan",
    "cliente factura mes",
    "única17 reembolso3",
    "reembolos",
    "paquete 233 bodega",
    "ciudad11 plan3",
    "cliente44 tarifa",
    "registro linea250",
    "palabra que no está",
    "el la del y",
    "moneda5 ruta28 bodega40 cliente factura tarifa plan",
];

fn same_answers(options: &Options) {
    let (memory, disk) = (rein(options, false), rein(options, true));
    for query in QUERIES {
        let (ours, theirs) = (memory.context(Request::new(query)), disk.context(Request::new(query)));
        assert_eq!(ours.first, theirs.first, "the context for {query:?}");
        let (ours, theirs) = (memory.search(query, 25), disk.search(query, 25));
        assert_eq!(ours.len(), theirs.len(), "the search for {query:?}");
        for (ours, theirs) in ours.iter().zip(&theirs) {
            assert_eq!(ours.piece, theirs.piece, "a piece found for {query:?}");
            assert_eq!(ours.score.to_bits(), theirs.score.to_bits(), "a score for {query:?}");
        }
        let (ours, theirs) = (memory.rank(query, usize::MAX), disk.rank(query, usize::MAX));
        assert!(
            ours.len() == theirs.len()
                && ours.iter().zip(&theirs).all(|(a, b)| a.index == b.index && a.score.to_bits() == b.score.to_bits()),
            "the ranking for {query:?}"
        );
    }
    let words = |rein: &Rein| rein.words().map(|(word, said)| (word.into_owned(), said)).collect::<Vec<_>>();
    let listed = words(&memory);
    assert!(listed.len() > 4 * 128, "the words fill many blocks: {}", listed.len());
    assert_eq!(listed, words(&disk), "the words of the index");
}

#[test]
fn the_index_on_disk_answers_as_in_memory() {
    same_answers(&Options::default());
}

#[test]
fn the_index_on_disk_answers_as_in_memory_when_only_rare_words_are_read() {
    same_answers(&Options { search: Search::Adaptive, ..Options::default() });
}

#[test]
fn the_index_on_disk_answers_as_in_memory_with_little_room() {
    same_answers(&Options { budget: 300, ..Options::default() });
}

/// With two files of one path, the path names the last one: to read it whole, and as the file its pieces are near.
#[test]
fn two_files_of_one_path_read_as_the_last_one_either_way() {
    for disk in [false, true] {
        let name = format!("twice-{disk}");
        let shelf = shelf_path(&format!("{name}.shelf"));
        let mut shelving = Shelving::create(&shelf).expect("a shelf");
        shelving.add(File::new("a.md", "# A\n\nEl primero habla de la marea.")).expect("a file");
        shelving.add(File::new("doble.md", "# Viejo\n\nLa versión vieja dice faro.")).expect("a file");
        shelving.add(File::new("doble.md", "# Nuevo\n\nLa versión nueva dice muelle.")).expect("a file");
        shelving.add(File::new("z.md", "# Z\n\nEl último habla del puerto.")).expect("a file");
        let (store, kept) = shelving.store(Vec::new(), "es").expect("the store");
        let rein = if disk {
            let index = shelf_path(&format!("{name}.index"));
            let rein = Rein::shelved_on_disk(store, kept, Options::default(), &index).expect("the index on disk");
            let _ = std::fs::remove_file(index);
            rein
        } else {
            Rein::shelved(store, kept, Options::default())
        };
        let _ = std::fs::remove_file(shelf);
        let mut task = rein.context(Request::new("muelle"));
        let read = task.run("knowledge", &serde_json::json!({ "path": "doble.md" })).expect("the file is read");
        assert!(read.contains("muelle") && !read.contains("faro"), "the last file of the path, on disk {disk}: {read}");
        assert!(rein.search("faro", 1)[0].piece.path == "doble.md", "the old one is still found by its words");
    }
}
