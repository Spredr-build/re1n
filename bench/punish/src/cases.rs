//! The punishments: requests that make a search fail, each with the files that should come back. Some add files to
//! the store first (copies of a file, two dated versions of another), so a case knows what it is up against.

use std::collections::{HashMap, HashSet};

use rein::File;

use crate::corpus::{self, Postings, words_of};

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Kind {
    /// Words only one file has: the file must come back.
    Control,
    /// Words of a file that has three exact copies: one must come back, and the copies must not fill the context.
    Copies,
    /// Words ten files or more have: the agent should be told it is ambiguous.
    Ambiguous,
    /// Words only one file has, the rarest one mistyped.
    Typo,
    /// Words of two files at once: both must come back.
    TwoFiles,
    /// Words of a file with an older version (2025 against 2026 in the path): the new one must come first.
    Newer,
    /// Words only one file has, some said another way (another language or a synonym).
    Paraphrase,
    /// Words only one file has, and a real word the store does not have but has one a letter away: the file must come
    /// back, and the word must not be read as that other one, since it was not mistyped.
    Absent,
    /// Words only one file has, its key word in the other number (one for many, or many for one), as the store writes it
    /// elsewhere: the file must come back.
    Number,
}

impl Kind {
    pub const ALL: [Self; 9] = [
        Self::Control,
        Self::Copies,
        Self::Ambiguous,
        Self::Typo,
        Self::TwoFiles,
        Self::Newer,
        Self::Paraphrase,
        Self::Absent,
        Self::Number,
    ];

    /// The punishment of this name, as `name` writes it.
    pub fn named(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|kind| kind.name() == name)
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Control => "control",
            Self::Copies => "copies",
            Self::Ambiguous => "ambiguous",
            Self::Typo => "typo",
            Self::TwoFiles => "two_files",
            Self::Newer => "newer",
            Self::Paraphrase => "paraphrase",
            Self::Absent => "absent",
            Self::Number => "number",
        }
    }

    fn count(self) -> usize {
        match self {
            Self::Control => 60,
            Self::Paraphrase => 100,
            Self::Ambiguous | Self::Typo | Self::Absent | Self::Number => 40,
            Self::Copies | Self::TwoFiles | Self::Newer => 30,
        }
    }
}

pub struct Case {
    pub kind: Kind,
    pub text: String,
    /// The files that answer it: one must come back, or every one when `all`.
    pub expect: Vec<String>,
    pub all: bool,
    /// The older version, which must not come before the newer one.
    pub old: Option<String>,
    /// How many files hold every word of the request, as the search reads them.
    pub alike: usize,
    /// The real word the store does not have, as the search reads it, when one was added.
    pub absent: Option<String>,
}

/// The same numbers on every run.
pub struct Seeded(u64);

impl Seeded {
    pub fn new(seed: u64) -> Self {
        Self(seed)
    }

    pub fn below(&mut self, limit: usize) -> usize {
        self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        usize::try_from(self.0 >> 33).expect("31 bits fit") % limit.max(1)
    }
}

/// Russian words said in English, for a store in Russian asked in English.
const RUSSIAN_WAY: &[(&str, &str)] = &[
    ("город", "city"),
    ("книга", "book"),
    ("война", "war"),
    ("река", "river"),
    ("страна", "country"),
    ("народ", "people"),
    ("земля", "land"),
    ("вода", "water"),
    ("дом", "house"),
    ("школа", "school"),
    ("церковь", "church"),
    ("король", "king"),
    ("армия", "army"),
    ("правительство", "government"),
    ("закон", "law"),
    ("суд", "court"),
    ("музыка", "music"),
    ("фильм", "film"),
    ("песня", "song"),
    ("игра", "game"),
    ("команда", "team"),
    ("клуб", "club"),
    ("сезон", "season"),
    ("матч", "match"),
    ("чемпионат", "championship"),
    ("станция", "station"),
    ("деревня", "village"),
    ("остров", "island"),
    ("озеро", "lake"),
    ("гора", "mountain"),
    ("лес", "forest"),
    ("море", "sea"),
    ("улица", "street"),
    ("мост", "bridge"),
    ("здание", "building"),
    ("завод", "factory"),
    ("компания", "company"),
    ("университет", "university"),
    ("студент", "student"),
    ("учитель", "teacher"),
    ("врач", "doctor"),
    ("больница", "hospital"),
    ("болезнь", "disease"),
    ("смерть", "death"),
    ("жизнь", "life"),
    ("семья", "family"),
    ("отец", "father"),
    ("мать", "mother"),
    ("сын", "son"),
    ("дочь", "daughter"),
    ("брат", "brother"),
    ("жена", "wife"),
    ("муж", "husband"),
    ("женщина", "woman"),
    ("мужчина", "man"),
    ("писатель", "writer"),
    ("поэт", "poet"),
    ("художник", "painter"),
    ("картина", "painting"),
    ("театр", "theatre"),
    ("журнал", "magazine"),
    ("газета", "newspaper"),
    ("язык", "language"),
    ("слово", "word"),
    ("год", "year"),
    ("век", "century"),
    ("день", "day"),
    ("ночь", "night"),
    ("время", "time"),
    ("история", "history"),
    ("искусство", "art"),
    ("наука", "science"),
    ("премия", "award"),
    ("полк", "regiment"),
    ("корабль", "ship"),
    ("самолёт", "aircraft"),
    ("поезд", "train"),
    ("дорога", "road"),
    ("автомобиль", "car"),
    ("район", "district"),
    ("область", "region"),
    ("население", "population"),
    ("выборы", "election"),
    ("партия", "party"),
    ("президент", "president"),
    ("министр", "minister"),
    ("битва", "battle"),
    ("победа", "victory"),
    ("золото", "gold"),
    ("медаль", "medal"),
    ("альбом", "album"),
    ("вид", "species"),
    ("храм", "temple"),
    ("монастырь", "monastery"),
    ("замок", "castle"),
    ("граница", "border"),
    ("столица", "capital"),
];

/// Spanish and English words said another way: the other language, or a synonym.
const OTHER_WAY: &[(&str, &str)] = &[
    ("archivo", "file"),
    ("usuario", "user"),
    ("precio", "price"),
    ("pedido", "order"),
    ("cliente", "customer"),
    ("página", "page"),
    ("botón", "button"),
    ("prueba", "test"),
    ("tienda", "store"),
    ("agente", "agent"),
    ("pago", "payment"),
    ("cuenta", "account"),
    ("correo", "email"),
    ("mensaje", "message"),
    ("imagen", "image"),
    ("fecha", "date"),
    ("semana", "week"),
    ("servidor", "server"),
    ("clave", "key"),
    ("cambio", "change"),
    ("regla", "rule"),
    ("herramienta", "tool"),
    ("tarea", "task"),
    ("búsqueda", "search"),
    ("modelo", "model"),
    ("memoria", "memory"),
    ("costo", "cost"),
    ("velocidad", "speed"),
    ("juego", "game"),
    ("nivel", "level"),
    ("pantalla", "screen"),
    ("lista", "list"),
    ("tabla", "table"),
    ("datos", "data"),
    ("código", "code"),
    ("función", "function"),
    ("respuesta", "answer"),
    ("pregunta", "question"),
    ("nombre", "name"),
    ("valor", "value"),
    ("tiempo", "time"),
    ("año", "year"),
    ("día", "day"),
    ("número", "number"),
    ("texto", "text"),
    ("palabra", "word"),
    ("libro", "book"),
    ("empresa", "company"),
    ("dinero", "money"),
    ("venta", "sale"),
    ("envío", "shipping"),
    ("plantilla", "template"),
    ("paso", "step"),
    ("estado", "state"),
    ("salida", "output"),
    ("entrada", "input"),
    ("ventana", "window"),
    ("carpeta", "folder"),
    ("enlace", "link"),
    ("idioma", "language"),
    ("tamaño", "size"),
    ("ancho", "width"),
    ("alto", "height"),
    ("fuente", "font"),
    ("borde", "border"),
    ("informe", "report"),
    ("gasto", "expense"),
    ("factura", "invoice"),
    ("reembolso", "refund"),
    ("descuento", "discount"),
    ("cita", "appointment"),
    ("horario", "schedule"),
    ("reserva", "booking"),
    ("servicio", "service"),
    ("producto", "product"),
    ("equipo", "team"),
    ("proyecto", "project"),
    ("ciudad", "city"),
    ("país", "country"),
    ("riesgo", "risk"),
    ("mercado", "market"),
    ("resultado", "result"),
    ("gobierno", "government"),
    ("annual", "anual"),
    ("management", "gestión"),
    ("employees", "empleados"),
    ("development", "desarrollo"),
    ("research", "investigación"),
    ("growth", "crecimiento"),
    ("revenue", "ingresos"),
    ("profit", "ganancia"),
    ("students", "estudiantes"),
    ("school", "escuela"),
    ("health", "salud"),
    ("water", "agua"),
    ("energy", "energía"),
    ("children", "niños"),
    ("women", "mujeres"),
    ("people", "personas"),
    ("world", "mundo"),
    ("life", "vida"),
    ("family", "familia"),
    ("house", "casa"),
    ("law", "ley"),
    ("court", "tribunal"),
    ("police", "policía"),
    ("war", "guerra"),
    ("king", "rey"),
    ("church", "iglesia"),
    ("music", "música"),
    ("film", "película"),
    ("story", "historia"),
    ("death", "muerte"),
    ("father", "padre"),
    ("mother", "madre"),
    ("friend", "amigo"),
    ("night", "noche"),
    ("city", "ciudad"),
    ("village", "pueblo"),
    ("river", "río"),
    ("sea", "mar"),
    ("doctor", "médico"),
    ("hospital", "hospital"),
    ("patient", "paciente"),
    ("disease", "enfermedad"),
    ("bank", "banco"),
    ("loan", "préstamo"),
    ("tax", "impuesto"),
    ("debt", "deuda"),
    ("price", "costo"),
    ("contract", "contrato"),
    ("agreement", "acuerdo"),
    ("board", "junta"),
    ("shareholders", "accionistas"),
    ("environment", "ambiente"),
    ("climate", "clima"),
    ("emissions", "emisiones"),
    ("safety", "seguridad"),
    ("training", "capacitación"),
    ("quality", "calidad"),
    ("supply", "suministro"),
    ("customers", "clientes"),
    ("letter", "carta"),
    ("voice", "voz"),
    ("eyes", "ojos"),
    ("hand", "mano"),
    ("door", "puerta"),
    ("room", "cuarto"),
    ("delete", "remove"),
    ("create", "make"),
    ("show", "display"),
    ("start", "begin"),
    ("big", "large"),
    ("fix", "repair"),
    ("choose", "select"),
    ("borrar", "eliminar"),
    ("crear", "generar"),
    ("empezar", "comenzar"),
    ("enviar", "mandar"),
    ("arreglar", "reparar"),
    ("elegir", "escoger"),
    ("sesión", "session"),
    ("contraseña", "password"),
    ("perfil", "profile"),
    ("ajustes", "settings"),
    ("permiso", "permission"),
    ("aviso", "notice"),
    ("alerta", "alert"),
    ("evento", "event"),
    ("acción", "action"),
    ("objeto", "object"),
    ("clase", "class"),
    ("método", "method"),
    ("ruta", "path"),
    ("raíz", "root"),
    ("rama", "branch"),
    ("versión", "version"),
    ("despliegue", "deploy"),
    ("compilación", "build"),
    ("fallo", "failure"),
    ("cadena", "string"),
    ("entero", "integer"),
    ("mapa", "map"),
    ("conjunto", "set"),
    ("árbol", "tree"),
    ("nodo", "node"),
    ("peso", "weight"),
    ("longitud", "length"),
    ("fondo", "background"),
    ("sombra", "shadow"),
    ("margen", "margin"),
    ("título", "title"),
    ("encabezado", "header"),
    ("formulario", "form"),
    ("campo", "field"),
    ("sonido", "sound"),
    ("traducción", "translation"),
    ("párrafo", "paragraph"),
    ("línea", "line"),
    ("columna", "column"),
    ("fila", "row"),
    ("celda", "cell"),
    ("hoja", "sheet"),
    ("documento", "document"),
    ("gráfico", "chart"),
    ("punto", "point"),
    ("ángulo", "angle"),
    ("círculo", "circle"),
    ("cuadrado", "square"),
    ("jugador", "player"),
    ("puntaje", "score"),
    ("pelota", "ball"),
    ("bloque", "block"),
    ("pieza", "piece"),
    ("enemigo", "enemy"),
    ("arma", "weapon"),
    ("dibujo", "drawing"),
    ("lienzo", "canvas"),
    ("cámara", "camera"),
    ("luz", "light"),
    ("fuerza", "force"),
    ("movimiento", "movement"),
    ("salto", "jump"),
    ("compra", "purchase"),
    ("carrito", "cart"),
    ("oferta", "offer"),
    ("proveedor", "provider"),
    ("empleado", "employee"),
    ("salario", "salary"),
    ("tarjeta", "card"),
    ("moneda", "currency"),
    ("inversión", "investment"),
    ("pérdida", "loss"),
    ("presupuesto", "budget"),
    ("meta", "goal"),
    ("estrategia", "strategy"),
    ("campaña", "campaign"),
    ("anuncio", "advertisement"),
    ("marca", "brand"),
    ("diseño", "design"),
    ("teléfono", "phone"),
    ("dirección", "address"),
    ("calle", "street"),
    ("tierra", "land"),
    ("montaña", "mountain"),
    ("bosque", "forest"),
    ("flor", "flower"),
    ("perro", "dog"),
    ("gato", "cat"),
    ("caballo", "horse"),
    ("pájaro", "bird"),
    ("pez", "fish"),
    ("comida", "food"),
    ("fuego", "fire"),
    ("aire", "air"),
    ("cielo", "sky"),
    ("sol", "sun"),
    ("luna", "moon"),
    ("estrella", "star"),
    ("mañana", "morning"),
    ("hora", "hour"),
    ("minuto", "minute"),
    ("mes", "month"),
    ("hoy", "today"),
    ("ayer", "yesterday"),
    ("paz", "peace"),
    ("ejército", "army"),
    ("soldado", "soldier"),
    ("reina", "queen"),
    ("dios", "god"),
    ("hombre", "man"),
    ("mujer", "woman"),
    ("niño", "child"),
    ("hermano", "brother"),
    ("hijo", "son"),
    ("cuerpo", "body"),
    ("cabeza", "head"),
    ("ojo", "eye"),
    ("corazón", "heart"),
    ("sangre", "blood"),
    ("universidad", "university"),
    ("estudiante", "student"),
    ("verdad", "truth"),
    ("problema", "problem"),
    ("solución", "solution"),
    ("razón", "reason"),
    ("causa", "cause"),
    ("efecto", "effect"),
    ("juez", "judge"),
    ("crimen", "crime"),
    ("cárcel", "prison"),
    ("industria", "industry"),
    ("fábrica", "factory"),
    ("máquina", "machine"),
    ("coche", "car"),
    ("tren", "train"),
    ("avión", "plane"),
    ("barco", "ship"),
    ("camino", "road"),
    ("puente", "bridge"),
    ("edificio", "building"),
    ("pared", "wall"),
    ("techo", "roof"),
    ("cocina", "kitchen"),
    ("silla", "chair"),
    ("cama", "bed"),
    ("ropa", "clothes"),
    ("zapato", "shoe"),
    ("vaso", "glass"),
    ("leche", "milk"),
    ("pan", "bread"),
    ("carne", "meat"),
    ("fruta", "fruit"),
    ("azúcar", "sugar"),
    ("sal", "salt"),
    ("vino", "wine"),
    ("cerveza", "beer"),
    ("viaje", "trip"),
    ("vuelo", "flight"),
    ("playa", "beach"),
    ("isla", "island"),
    ("lago", "lake"),
    ("lluvia", "rain"),
    ("nieve", "snow"),
    ("viento", "wind"),
    ("piedra", "stone"),
    ("oro", "gold"),
    ("plata", "silver"),
    ("hierro", "iron"),
    ("madera", "wood"),
    ("papel", "paper"),
    ("cuchillo", "knife"),
    ("caja", "box"),
    ("bolsa", "bag"),
    ("regalo", "gift"),
    ("fiesta", "party"),
    ("boda", "wedding"),
    ("canción", "song"),
    ("baile", "dance"),
    ("pintura", "painting"),
    ("obra", "work"),
    ("autor", "author"),
    ("lector", "reader"),
    ("noticia", "news"),
    ("periódico", "newspaper"),
    ("revista", "magazine"),
    ("elección", "election"),
    ("voto", "vote"),
    ("ministro", "minister"),
    ("presidente", "president"),
    ("ciudadano", "citizen"),
    ("puerto", "port"),
    ("barrio", "neighborhood"),
    ("granja", "farm"),
    ("cosecha", "harvest"),
    ("semilla", "seed"),
];

/// A few words in a row from one line of a file, as a person would type them.
fn phrase(
    text: &str,
    random: &mut Seeded,
    shortest: usize,
    longest: usize,
    keep: impl Fn(&str) -> bool,
) -> Option<String> {
    let lines: Vec<&str> = text.lines().filter(|line| line.split_whitespace().count() >= 6).collect();
    if lines.is_empty() {
        return None;
    }
    let line = lines[random.below(lines.len())];
    let words: Vec<&str> =
        line.split_whitespace().filter(|word| word.chars().any(char::is_alphanumeric) && keep(word)).collect();
    if words.len() < shortest {
        return None;
    }
    let take = (shortest + random.below(longest - shortest + 1)).min(words.len());
    let from = random.below(words.len() - take + 1);
    Some(words[from..from + take].join(" "))
}

/// A request only one file holds, from a file not used yet: the file's place and the words.
fn distinct(
    files: &[File],
    postings: &Postings,
    random: &mut Seeded,
    used: &mut HashSet<usize>,
    (shortest, longest): (usize, usize),
    keep: impl Fn(&str) -> bool + Copy,
) -> Option<(usize, String)> {
    for _ in 0..2000 {
        let at = random.below(files.len());
        if used.contains(&at) {
            continue;
        }
        let Some(text) = phrase(&files[at].text, random, shortest, longest, keep) else { continue };
        let words = words_of(&text);
        if words.len() >= 2 && postings.holding_all(&words) == [u32::try_from(at).expect("fewer than 4 billion files")]
        {
            used.insert(at);
            return Some((at, text));
        }
    }
    None
}

fn has_digit(word: &str) -> bool {
    word.chars().any(|letter| letter.is_ascii_digit())
}

/// The days the two versions of a file were written. Every other file is from before both, as in a store where each
/// file says when it was last written.
const NEW_DAY: &str = "2026-03-01";
const OLD_DAY: &str = "2025-03-01";

/// Gives every file a day in 2023 or 2024, from its own sequence, so the cases stay the ones the seed gives.
fn dated(files: &mut [File], seed: u64) {
    let mut random = Seeded::new(seed ^ 0x5eed_da7e);
    for file in files.iter_mut() {
        let day = format!("{}-{:02}-{:02}", 2023 + random.below(2), 1 + random.below(12), 1 + random.below(28));
        file.date = day;
    }
}

/// The text of an older version: every digit one lower, so its figures differ and its words do not.
fn older(text: &str) -> String {
    text.chars()
        .map(|letter| letter.to_digit(10).and_then(|digit| char::from_digit((digit + 9) % 10, 10)).unwrap_or(letter))
        .collect()
}

/// Adds the copies and the dated versions to the store, and returns their cases.
fn add_files(files: &mut Vec<File>, random: &mut Seeded, used: &mut HashSet<usize>) -> Vec<Case> {
    let postings = Postings::of(files);
    let mut cases = Vec::new();
    for number in 0..Kind::Copies.count() {
        let Some((at, text)) = distinct(files, &postings, random, used, (4, 6), |_| true) else { break };
        let path = files[at].path.clone();
        let mut expect = vec![path.clone()];
        for copy in ["a", "b", "c"] {
            let copied = format!("punish/copies/{number}/{copy}/{path}");
            files.push(File::new(copied.clone(), files[at].text.clone()).written(&files[at].date));
            expect.push(copied);
        }
        cases.push(Case { kind: Kind::Copies, text, expect, all: false, old: None, alike: 4, absent: None });
    }
    for number in 0..Kind::Newer.count() {
        let has_figures = |text: &str| text.lines().any(|line| line.split_whitespace().any(has_digit));
        let Some((at, text)) = (0..50).find_map(|_| {
            distinct(files, &postings, random, used, (4, 6), |word| !has_digit(word))
                .filter(|(at, _)| has_figures(&files[*at].text))
        }) else {
            break;
        };
        let path = files[at].path.clone();
        let (new_path, old_path) =
            (format!("punish/versions/{number}/2026/{path}"), format!("punish/versions/{number}/2025/{path}"));
        let (current, earlier) = (files[at].text.clone(), older(&files[at].text));
        // the version that keeps the file's place (and so wins a tie) is the old one half of the time
        let (new, old) = (
            File::new(new_path.clone(), current).written(NEW_DAY),
            File::new(old_path.clone(), earlier).written(OLD_DAY),
        );
        if random.below(2) == 0 {
            files[at] = new;
            files.push(old);
        } else {
            files[at] = old;
            files.push(new);
        }
        cases.push(Case {
            kind: Kind::Newer,
            text,
            expect: vec![new_path],
            all: false,
            old: Some(old_path),
            alike: 2,
            absent: None,
        });
    }
    cases
}

/// Without its key word, at least this many files hold the rest of a request: three times the files a context shows.
const KEY_REST: usize = 30;
/// A request is ambiguous when at least this many files say its words together.
const AMBIGUOUS_FROM: usize = 10;

/// The word that tells the request's file apart: without it, [`KEY_REST`] files or more hold the rest. The punishments that
/// change one word change this one, or the request would still be found by the others.
fn key_place(words: &[&str], postings: &Postings, can: impl Fn(&str) -> bool) -> Option<usize> {
    (0..words.len()).filter(|&place| can(words[place])).find(|&place| {
        let rest: Vec<&str> =
            words.iter().enumerate().filter(|(other, _)| *other != place).map(|(_, word)| *word).collect();
        let rest = words_of(&rest.join(" "));
        !rest.is_empty() && postings.holding_all(&rest).len() >= KEY_REST
    })
}

/// The keys of the keyboards, Latin and Cyrillic, row by row; each row sits half a key to the right of the one above.
const LAYOUTS: [[&str; 3]; 2] = [["qwertyuiop", "asdfghjkl", "zxcvbnm"], ["йцукенгшщзхъ", "фывапролджэ", "ячсмитьбю"]];

/// The alphabets the bench draws words from: a word is of one when every letter of it is.
const ALPHABETS: [&str; 2] = ["abcdefghijklmnopqrstuvwxyz", "абвгдеёжзийклмнопрстуфхцчшщъыьэюя"];

/// The alphabet every letter of a word is in, if one is.
fn alphabet_of(word: &str) -> Option<&'static str> {
    ALPHABETS.into_iter().find(|alphabet| word.chars().all(|letter| alphabet.contains(letter)))
}

/// The keys that touch a letter's: side by side on its row, or on the row above or below, half a key off. None for a
/// letter that is not on the keyboard.
fn touching(letter: char) -> Vec<char> {
    let Some(rows) = LAYOUTS
        .iter()
        .map(|layout| layout.iter().map(|row| row.chars().collect::<Vec<char>>()).collect::<Vec<_>>())
        .find(|rows| rows.iter().any(|keys| keys.contains(&letter)))
    else {
        return Vec::new();
    };
    let found = rows
        .iter()
        .enumerate()
        .find_map(|(row, keys)| keys.iter().position(|&key| key == letter).map(|place| (row, place)));
    let Some((row, place)) = found else { return Vec::new() };
    let around = [
        (Some(row), place.checked_sub(1)),
        (Some(row), Some(place + 1)),
        (row.checked_sub(1), Some(place)),
        (row.checked_sub(1), Some(place + 1)),
        (Some(row + 1), place.checked_sub(1)),
        (Some(row + 1), Some(place)),
    ];
    around.into_iter().filter_map(|(row, place)| rows.get(row?)?.get(place?).copied()).collect()
}

/// The request with its key word changed as a hurried hand would, at any letter, the first too: two side by side
/// swapped, one left out, one doubled, or one changed for a key that touches it.
fn mistyped(text: &str, postings: &Postings, random: &mut Seeded) -> Option<String> {
    let words: Vec<&str> = text.split(' ').collect();
    let place = key_place(&words, postings, |word| word.chars().count() >= 5 && word.chars().all(char::is_alphabetic))?;
    let mut letters: Vec<char> = words[place].chars().collect();
    let at = random.below(letters.len() - 1);
    match random.below(4) {
        0 if letters[at] != letters[at + 1] => letters.swap(at, at + 1),
        1 => {
            letters.remove(at);
        }
        2 => letters.insert(at, letters[at]),
        _ => {
            let keys = touching(letters[at].to_lowercase().next().unwrap_or(letters[at]));
            letters[at] = *keys.get(random.below(keys.len()))?;
        }
    }
    let typed: String = letters.into_iter().collect();
    if words_of(&typed).iter().any(|found| postings.count(found) > 0) {
        return None;
    }
    let mut changed = words.clone();
    changed[place] = &typed;
    Some(changed.join(" "))
}

/// Whether the store has a word one letter away from `term`: one left out, put in or changed, or two side by side
/// swapped, with the letters of the word's own alphabet and the digits.
fn one_letter_away(term: &str, postings: &Postings) -> bool {
    let Some(alphabet) = alphabet_of(term) else { return false };
    let letters_of = format!("{alphabet}0123456789");
    let letters: Vec<char> = term.chars().collect();
    let has = |candidate: Vec<char>| postings.count(&candidate.into_iter().collect::<String>()) > 0;
    (0..letters.len()).any(|at| {
        let mut left = letters.clone();
        left.remove(at);
        let mut swapped = letters.clone();
        if at + 1 < letters.len() {
            swapped.swap(at, at + 1);
        }
        has(left)
            || (swapped != letters && has(swapped))
            || letters_of.chars().any(|letter| {
                let mut changed = letters.clone();
                changed[at] = letter;
                let mut put = letters.clone();
                put.insert(at, letter);
                (changed != letters && has(changed)) || has(put)
            })
    })
}

/// The real words, as the search reads them, that the store does not have but has one a letter away: the words a
/// search could take for typos.
fn absent_words(pool: &[String], postings: &Postings) -> Vec<String> {
    let mut found: Vec<String> = pool
        .iter()
        .filter_map(|word| match words_of(word).as_slice() {
            [term]
                if term.chars().count() >= 4
                    && alphabet_of(term).is_some()
                    && postings.count(term) == 0
                    && one_letter_away(term, postings) =>
            {
                Some(term.clone())
            }
            _ => None,
        })
        .collect();
    found.sort();
    found.dedup();
    found
}

/// The endings a Russian noun changes between its numbers, longest first; the empty one is a stem that ends the word.
const CYRILLIC_ENDINGS: [&str; 10] = ["ов", "ей", "а", "я", "о", "е", "ы", "и", "ь", ""];

/// The same word in the other number, as the store writes it somewhere: with an «s» or «es» more, or one less; in
/// Cyrillic, with another of the endings («книга», «книги»; «стол», «столы»).
fn other_number(word: &str, written: &HashSet<String>) -> Option<String> {
    if alphabet_of(word) == Some(ALPHABETS[1]) {
        let stem = CYRILLIC_ENDINGS.iter().find_map(|ending| word.strip_suffix(ending)).unwrap_or(word);
        return CYRILLIC_ENDINGS
            .iter()
            .map(|ending| format!("{stem}{ending}"))
            .find(|other| other != word && other.chars().count() >= 3 && written.contains(other));
    }
    let more = [format!("{word}s"), format!("{word}es")];
    // the second «s» of «ss» is not a plural's: «timeliness» less one is «timelines», another word
    let less = [word.strip_suffix("es"), word.strip_suffix('s').filter(|_| !word.ends_with("ss"))]
        .into_iter()
        .flatten()
        .map(str::to_owned);
    more.into_iter().chain(less).find(|other| other.chars().count() >= 3 && written.contains(other))
}

/// The request with its key word in the other number.
fn numbered(text: &str, postings: &Postings, written: &HashSet<String>) -> Option<String> {
    let words: Vec<&str> = text.split(' ').collect();
    let can = |word: &str| {
        let word = bare(word);
        word.chars().count() >= 4 && word.chars().all(char::is_alphabetic) && other_number(&word, written).is_some()
    };
    let place = key_place(&words, postings, can)?;
    let mut changed: Vec<String> = words.iter().map(|word| (*word).to_owned()).collect();
    changed[place] = other_number(&bare(words[place]), written)?;
    Some(changed.join(" "))
}

fn bare(word: &str) -> String {
    word.trim_matches(|letter: char| !letter.is_alphanumeric()).to_lowercase()
}

/// The request with its key word said the other way: in the other language, or a synonym.
fn said_otherwise(text: &str, postings: &Postings, other_way: &HashMap<&str, &str>) -> Option<String> {
    let words: Vec<&str> = text.split(' ').collect();
    let place = key_place(&words, postings, |word| other_way.contains_key(bare(word).as_str()))?;
    let mut changed: Vec<String> = words.iter().map(|word| (*word).to_owned()).collect();
    changed[place] = (*other_way.get(bare(words[place]).as_str())?).to_owned();
    Some(changed.join(" "))
}

/// Every case, after adding to the store the files the punishments need.
pub fn build(files: &mut Vec<File>, seed: u64, pools: &[Vec<String>]) -> Vec<Case> {
    dated(files, seed);
    let mut random = Seeded::new(seed);
    let mut used = HashSet::new();
    let mut cases = add_files(files, &mut random, &mut used);
    let postings = Postings::of(files);
    let paths: Vec<String> = files.iter().map(|file| file.path.clone()).collect();
    let one = |kind, at: usize, text| Case {
        kind,
        text,
        expect: vec![paths[at].clone()],
        all: false,
        old: None,
        alike: 1,
        absent: None,
    };

    for _ in 0..Kind::Control.count() {
        let Some((at, text)) = distinct(files, &postings, &mut random, &mut used, (4, 6), |_| true) else { break };
        cases.push(one(Kind::Control, at, text));
    }
    let mut ambiguous = 0;
    for _ in 0..20_000 {
        if ambiguous == Kind::Ambiguous.count() {
            break;
        }
        let at = random.below(files.len());
        let Some(text) = phrase(&files[at].text, &mut random, 3, 5, |_| true) else { continue };
        let words = words_of(&text);
        if words.len() < 2 {
            continue;
        }
        // ambiguous when ten files or more say the words together, in one passage: files that only hold them here
        // and there do not answer the request alike
        let holding: Vec<u32> = postings
            .holding_all(&words)
            .into_iter()
            .filter(|&place| corpus::together(&files[place as usize].text, &words))
            .collect();
        if holding.len() >= AMBIGUOUS_FROM {
            let expect = holding.iter().map(|&place| paths[place as usize].clone()).collect();
            cases.push(Case {
                kind: Kind::Ambiguous,
                text,
                expect,
                all: false,
                old: None,
                alike: holding.len(),
                absent: None,
            });
            ambiguous += 1;
        }
    }
    let mut typos = 0;
    while typos < Kind::Typo.count() {
        let Some((at, text)) = distinct(files, &postings, &mut random, &mut used, (4, 6), |_| true) else { break };
        if let Some(typed) = mistyped(&text, &postings, &mut random) {
            let alike = postings.holding_all(&words_of(&typed)).len();
            cases.push(Case { alike, ..one(Kind::Typo, at, typed) });
            typos += 1;
        }
    }
    for _ in 0..Kind::TwoFiles.count() {
        let first = distinct(files, &postings, &mut random, &mut used, (3, 4), |_| true);
        let second = distinct(files, &postings, &mut random, &mut used, (3, 4), |_| true);
        let (Some((one_at, one_text)), Some((other_at, other_text))) = (first, second) else { break };
        let expect = vec![paths[one_at].clone(), paths[other_at].clone()];
        cases.push(Case {
            kind: Kind::TwoFiles,
            text: format!("{one_text} {other_text}"),
            expect,
            all: true,
            old: None,
            alike: 0,
            absent: None,
        });
    }
    // the Russian words only one way, so the requests in Spanish and English are drawn as without them
    let other_way: HashMap<&str, &str> = OTHER_WAY
        .iter()
        .flat_map(|&(one_word, other)| [(one_word, other), (other, one_word)])
        .chain(RUSSIAN_WAY.iter().copied())
        .collect();
    let mut paraphrases = 0;
    // a request whose key word is one of the pairs is rare: about one draw in 400
    for _ in 0..100_000 {
        if paraphrases == Kind::Paraphrase.count() {
            break;
        }
        let Some((at, text)) = distinct(files, &postings, &mut random, &mut used, (4, 6), |_| true) else { break };
        if let Some(said) = said_otherwise(&text, &postings, &other_way) {
            let alike = postings.holding_all(&words_of(&said)).len();
            cases.push(Case { alike, ..one(Kind::Paraphrase, at, said) });
            paraphrases += 1;
        } else {
            used.remove(&at);
        }
    }
    // the words of each list in turns, so a long list does not drown a short one
    let absent: Vec<Vec<String>> = pools.iter().map(|pool| absent_words(pool, &postings)).collect();
    for turn in 0..Kind::Absent.count() {
        let Some((at, text)) = distinct(files, &postings, &mut random, &mut used, (4, 6), |_| true) else { break };
        let list = &absent[turn % absent.len().max(1)];
        let Some(word) = list.get(random.below(list.len())).cloned() else { break };
        cases.push(Case { absent: Some(word.clone()), ..one(Kind::Absent, at, format!("{text} {word}")) });
    }
    // the words as the files write them, to say a word in the other number only as the store itself does
    let written: HashSet<String> = files
        .iter()
        .flat_map(|file| rein::tokens(&file.text))
        .filter(|token| token.chars().count() >= 3 && token.chars().all(char::is_alphabetic))
        .collect();
    let mut numbers = 0;
    for _ in 0..20_000 {
        if numbers == Kind::Number.count() {
            break;
        }
        let Some((at, text)) = distinct(files, &postings, &mut random, &mut used, (4, 6), |_| true) else { break };
        if let Some(said) = numbered(&text, &postings, &written) {
            let alike = postings.holding_all(&words_of(&said)).len();
            cases.push(Case { alike, ..one(Kind::Number, at, said) });
            numbers += 1;
        } else {
            used.remove(&at);
        }
    }
    cases
}
