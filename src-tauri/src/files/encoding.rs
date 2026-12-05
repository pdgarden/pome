//! Text encodings (EDITOR_SPEC §4.2): UTF-8 with or without BOM, UTF-16 LE /
//! BE with a BOM, and any `encoding_rs` encoding chosen by the user through
//! "Reopen with encoding…". No heuristic detection: without a BOM, a file is
//! UTF-8 or it opens read-only.

use encoding_rs::{Encoding, UTF_8, UTF_16BE, UTF_16LE};

const UTF8_BOM: &[u8] = b"\xEF\xBB\xBF";
const UTF16LE_BOM: &[u8] = b"\xFF\xFE";
const UTF16BE_BOM: &[u8] = b"\xFE\xFF";

/// A decoded file.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Decoded {
    /// Text without the BOM. Lossy (U+FFFD) when `malformed`.
    pub text: String,
    /// `encoding_rs` name (`UTF-8`, `UTF-16LE`, `windows-1252`…).
    pub encoding: &'static str,
    pub bom: bool,
    /// Bytes invalid in `encoding`: the buffer must stay read-only, saving
    /// it would replace them.
    pub malformed: bool,
}

/// Resolves a name or WHATWG label (`utf-8`, `latin1`, `Shift_JIS`…).
pub fn lookup(label: &str) -> Option<&'static Encoding> {
    Encoding::for_label(label.trim().as_bytes())
}

fn bom_of(enc: &'static Encoding) -> &'static [u8] {
    if enc == UTF_8 {
        UTF8_BOM
    } else if enc == UTF_16LE {
        UTF16LE_BOM
    } else if enc == UTF_16BE {
        UTF16BE_BOM
    } else {
        b""
    }
}

/// Decodes `bytes`: with `forced`, in that encoding (its BOM, if any, is
/// stripped and remembered); otherwise by BOM, else as UTF-8.
pub fn decode(bytes: &[u8], forced: Option<&'static Encoding>) -> Decoded {
    let (enc, bom) = match forced {
        Some(enc) => {
            let bom = bom_of(enc);
            (enc, !bom.is_empty() && bytes.starts_with(bom))
        }
        None => {
            if bytes.starts_with(UTF8_BOM) {
                (UTF_8, true)
            } else if bytes.starts_with(UTF16LE_BOM) {
                (UTF_16LE, true)
            } else if bytes.starts_with(UTF16BE_BOM) {
                (UTF_16BE, true)
            } else {
                (UTF_8, false)
            }
        }
    };
    let body = if bom {
        &bytes[bom_of(enc).len()..]
    } else {
        bytes
    };
    let (text, malformed) = match enc.decode_without_bom_handling_and_without_replacement(body) {
        Some(text) => (text.into_owned(), false),
        None => (enc.decode_without_bom_handling(body).0.into_owned(), true),
    };
    Decoded {
        text,
        encoding: enc.name(),
        bom,
        malformed,
    }
}

/// Encodes `text` for saving. Fails, naming the first offending character,
/// when the encoding can't represent it (never writes `&#…;` or `?`).
pub fn encode(text: &str, enc: &'static Encoding, bom: bool) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(text.len() + 3);
    if bom {
        out.extend_from_slice(bom_of(enc));
    }
    if enc == UTF_8 {
        out.extend_from_slice(text.as_bytes());
    } else if enc == UTF_16LE {
        out.extend(text.encode_utf16().flat_map(u16::to_le_bytes));
    } else if enc == UTF_16BE {
        out.extend(text.encode_utf16().flat_map(u16::to_be_bytes));
    } else {
        let (bytes, _, unmappable) = enc.encode(text);
        if unmappable {
            let c = text
                .chars()
                .find(|c| enc.encode(c.encode_utf8(&mut [0; 4])).2)
                .unwrap_or('\u{fffd}');
            return Err(format!(
                "“{c}” (U+{:04X}) can't be saved in {}. Reopen the file as UTF-8 or remove the character.",
                c as u32,
                enc.name()
            ));
        }
        out.extend_from_slice(&bytes);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn round_trip(bytes: &[u8]) -> Decoded {
        let d = decode(bytes, None);
        let enc = lookup(d.encoding).unwrap();
        assert_eq!(encode(&d.text, enc, d.bom).unwrap(), bytes, "{d:?}");
        d
    }

    #[test]
    fn utf8_with_and_without_bom() {
        let d = round_trip("caf\u{e9}\n".as_bytes());
        assert_eq!((d.encoding, d.bom, d.malformed), ("UTF-8", false, false));
        let d = round_trip(b"\xEF\xBB\xBF# a\r\n");
        assert_eq!((d.encoding, d.bom), ("UTF-8", true));
        assert_eq!(d.text, "# a\r\n");
    }

    #[test]
    fn utf16_le_and_be_with_bom() {
        let le = [
            &[0xFF, 0xFE][..],
            &[b'h', 0, 0xE9, 0, b'\n', 0, 0x3D, 0xD8, 0x00, 0xDE],
        ]
        .concat();
        let d = round_trip(&le);
        assert_eq!((d.encoding, d.bom), ("UTF-16LE", true));
        assert_eq!(d.text, "h\u{e9}\n\u{1F600}");
        let be = [&[0xFE, 0xFF][..], &[0, b'h', 0, 0xE9]].concat();
        let d = round_trip(&be);
        assert_eq!((d.encoding, d.text.as_str()), ("UTF-16BE", "h\u{e9}"));
    }

    #[test]
    fn invalid_utf8_is_malformed_not_guessed() {
        let d = decode(b"caf\xe9\n", None);
        assert!(d.malformed);
        assert_eq!(d.encoding, "UTF-8");
        assert_eq!(d.text, "caf\u{fffd}\n");
    }

    #[test]
    fn reopen_in_a_legacy_encoding_round_trips() {
        let enc = lookup("windows-1252").unwrap();
        let d = decode(b"caf\xe9 \x80\n", Some(enc));
        assert!(!d.malformed && !d.bom);
        assert_eq!(d.text, "caf\u{e9} \u{20ac}\n");
        assert_eq!(encode(&d.text, enc, false).unwrap(), b"caf\xe9 \x80\n");
        let sjis = lookup("shift_jis").unwrap();
        let d = decode(b"\x82\xa0", Some(sjis));
        assert_eq!(d.text, "\u{3042}");
        assert!(decode(b"\x82", Some(sjis)).malformed);
    }

    #[test]
    fn unmappable_character_is_an_error() {
        let enc = lookup("latin1").unwrap();
        let err = encode("ok \u{3042}", enc, false).unwrap_err();
        assert!(err.contains("U+3042"), "{err}");
    }

    #[test]
    fn forced_utf16_without_bom() {
        let d = decode(&[b'a', 0], Some(UTF_16LE));
        assert_eq!((d.text.as_str(), d.bom), ("a", false));
        assert!(decode(b"a", Some(UTF_16LE)).malformed);
    }
}
