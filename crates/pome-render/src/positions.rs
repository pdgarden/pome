//! Source positions (EDITOR_SPEC §9): after sanitizing, every top-level node
//! of the output is an element carrying `data-src-line` / `data-src-end`
//! (1-based, inclusive, front matter included).
//!
//! Input: ammonia's serialized HTML (well-formed: balanced tags, text with `<`
//! escaped, attribute values double-quoted). It still holds the formatter's
//! marker comments `<!--PREFIX START-END-->`, one before each top-level markdown
//! node. A top-level element's span is the union of the last marker before it
//! and every marker inside it, so raw HTML spanning several markdown blocks
//! (`<details>` … `</details>`) gets the span of all of them.
//!
//! The pass also:
//! - turns comrak's `data-sourcepos="l:c-l:c"` on inner block elements (list
//!   items, table rows, nested paragraphs…) into `data-src-line/-end`, and drops
//!   it from inline elements;
//! - wraps runs of top-level inline content (text or inline tags from raw HTML
//!   blocks) in a `<div>`, so the top level only holds elements (what the
//!   keyed diff of step 09 matches); visually the same as the browser's
//!   anonymous block box;
//! - drops every comment.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Span {
    line: u32,
    end: u32,
}

impl Span {
    fn union(self, o: Span) -> Span {
        Span {
            line: self.line.min(o.line),
            end: self.end.max(o.end),
        }
    }
}

enum Token<'a> {
    Text(&'a str),
    Comment(&'a str),
    Start { name: &'a str, raw: &'a str },
    End { raw: &'a str },
}

/// Splits serialized HTML into tokens. Malformed tails become text.
struct Tokens<'a> {
    s: &'a str,
    i: usize,
}

impl<'a> Iterator for Tokens<'a> {
    type Item = Token<'a>;

    fn next(&mut self) -> Option<Token<'a>> {
        let s = self.s;
        let b = s.as_bytes();
        let start = self.i;
        if start >= b.len() {
            return None;
        }
        if b[start] != b'<' {
            let end = memchr(b'<', &b[start..]).map_or(b.len(), |p| start + p);
            self.i = end;
            return Some(Token::Text(&s[start..end]));
        }
        if s[start..].starts_with("<!--") {
            let end = s[start + 4..]
                .find("-->")
                .map_or(b.len(), |p| start + 4 + p + 3);
            self.i = end;
            let inner = s.get(start + 4..end.saturating_sub(3)).unwrap_or("");
            return Some(Token::Comment(inner));
        }
        // Tag: scan to the closing `>`, skipping quoted attribute values.
        let mut j = start + 1;
        let mut quote: Option<u8> = None;
        while j < b.len() {
            match (quote, b[j]) {
                (Some(q), c) if c == q => quote = None,
                (Some(_), _) => {}
                (None, c @ (b'"' | b'\'')) => quote = Some(c),
                (None, b'>') => break,
                _ => {}
            }
            j += 1;
        }
        if j >= b.len() {
            self.i = b.len();
            return Some(Token::Text(&s[start..]));
        }
        self.i = j + 1;
        let raw = &s[start..=j];
        if b.get(start + 1) == Some(&b'/') {
            return Some(Token::End { raw });
        }
        let name_end = raw[1..]
            .find(|c: char| c.is_ascii_whitespace() || c == '>' || c == '/')
            .map_or(raw.len(), |p| p + 1);
        Some(Token::Start {
            name: &raw[1..name_end],
            raw,
        })
    }
}

fn memchr(needle: u8, hay: &[u8]) -> Option<usize> {
    hay.iter().position(|&c| c == needle)
}

fn is_void(name: &str) -> bool {
    matches!(
        name,
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "source"
            | "track"
            | "wbr"
    )
}

/// Elements that are blocks on their own at the top level (and keep their
/// inner source positions). Anything else is inline content.
fn is_block(name: &str) -> bool {
    matches!(
        name,
        "address"
            | "article"
            | "aside"
            | "blockquote"
            | "caption"
            | "center"
            | "colgroup"
            | "dd"
            | "details"
            | "div"
            | "dl"
            | "dt"
            | "figcaption"
            | "figure"
            | "footer"
            | "h1"
            | "h2"
            | "h3"
            | "h4"
            | "h5"
            | "h6"
            | "header"
            | "hgroup"
            | "hr"
            | "li"
            | "nav"
            | "ol"
            | "p"
            | "pre"
            | "section"
            | "summary"
            | "table"
            | "tbody"
            | "td"
            | "tfoot"
            | "th"
            | "thead"
            | "tr"
            | "ul"
    )
}

/// Removes markers that ended up as text: an unclosed raw-text element
/// (`<textarea>`, `<title>`…) swallows the comments after it, and the
/// sanitizer serializes them escaped. Left in, they'd show the random prefix
/// and make the block key depend on line numbers.
fn strip_escaped_markers<'a>(t: &'a str, prefix: &str) -> std::borrow::Cow<'a, str> {
    let open = format!("&lt;!--{prefix}");
    if !t.contains(&open) {
        return t.into();
    }
    let mut out = String::with_capacity(t.len());
    let mut rest = t;
    while let Some(p) = rest.find(&open) {
        out.push_str(&rest[..p]);
        let after = &rest[p + open.len()..];
        let n = after
            .bytes()
            .take_while(|c| c.is_ascii_digit() || *c == b'-')
            .count();
        match after[n..].strip_prefix("&gt;") {
            Some(tail) if after[..n].ends_with("--") => rest = tail,
            _ => {
                out.push_str(&open);
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out.into()
}

fn parse_marker(comment: &str, prefix: &str) -> Option<Span> {
    let rest = comment.strip_prefix(prefix)?;
    let (a, b) = rest.split_once('-')?;
    let line: u32 = a.parse().ok()?;
    let end: u32 = b.parse().ok()?;
    Some(Span {
        line,
        end: end.max(line),
    })
}

/// `data-sourcepos="l:c-l:c"` → span of lines, with `offset` added.
fn parse_sourcepos(v: &str, offset: u32) -> Option<Span> {
    let (a, b) = v.split_once('-')?;
    let line: u32 = a.split(':').next()?.parse().ok()?;
    let end: u32 = b.split(':').next()?.parse().ok()?;
    Some(Span {
        line: line.saturating_add(offset),
        end: end.max(line).saturating_add(offset),
    })
}

/// Rewrites a start tag: `data-sourcepos` becomes `data-src-*` when
/// `keep_pos`, and is dropped otherwise. Writes the tag without its final `>`
/// so the caller can append attributes. Returns where the written
/// `data-src-*` attributes are in `out`, and their span (for the block key).
fn rewrite_start(raw: &str, keep_pos: bool, offset: u32, out: &mut String) -> Option<Mark> {
    const ATTR: &str = " data-sourcepos=\"";
    let body = &raw[..raw.len() - 1];
    let Some(p) = body.find(ATTR) else {
        out.push_str(body);
        return None;
    };
    let vstart = p + ATTR.len();
    let Some(vlen) = body[vstart..].find('"') else {
        out.push_str(body);
        return None;
    };
    out.push_str(&body[..p]);
    let mut mark = None;
    if keep_pos && let Some(span) = parse_sourcepos(&body[vstart..vstart + vlen], offset) {
        let start = out.len();
        push_attrs(out, span);
        mark = Some(Mark {
            start,
            end: out.len(),
            span,
        });
    }
    out.push_str(&body[vstart + vlen + 1..]);
    mark
}

/// Inner `data-src-*` attributes written into an item's body.
struct Mark {
    /// Byte range in the body.
    start: usize,
    end: usize,
    span: Span,
}

fn push_attrs(out: &mut String, span: Span) {
    use std::fmt::Write;
    let _ = write!(
        out,
        " data-src-line=\"{}\" data-src-end=\"{}\"",
        span.line, span.end
    );
}

enum ItemKind {
    /// A top-level element; `head` holds its start tag without `>`.
    Element { head: String },
    /// A run of top-level inline content, wrapped in a `<div>`.
    Run,
}

struct Item {
    kind: ItemKind,
    body: String,
    span: Option<Span>,
    marks: Vec<Mark>,
}

impl Item {
    fn new(kind: ItemKind, body: String, span: Option<Span>) -> Self {
        Self {
            kind,
            body,
            span,
            marks: Vec::new(),
        }
    }

    fn start_tag(&mut self, raw: &str, keep_pos: bool, offset: u32) {
        if let Some(m) = rewrite_start(raw, keep_pos, offset, &mut self.body) {
            self.marks.push(m);
        }
        self.body.push('>');
    }
}

impl Item {
    fn extend(&mut self, s: Span) {
        self.span = Some(self.span.map_or(s, |c| c.union(s)));
    }
}

/// Fallback span when no marker was seen (cannot happen for formatter output).
fn fallback(offset: u32) -> Span {
    Span {
        line: offset + 1,
        end: offset + 1,
    }
}

/// One top-level element of the output, for the preview's keyed diff
/// (EDITOR_SPEC §8).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Block {
    /// Hash of the block's HTML with inner `data-src-*` taken relative to the
    /// block's first line, as 16 hex digits: equal for the same content at
    /// another line, so a moved block is kept; equal keys also mean equal
    /// relative inner positions, so shifting them by the line delta is exact.
    pub key: String,
    /// Source span of the block (1-based, inclusive, front matter included).
    pub line: u32,
    pub end: u32,
    /// Outer HTML **without** the block's own `data-src-line/-end` (inner
    /// blocks keep theirs, absolute).
    pub html: String,
    /// Byte index of the `>` ending the start tag (where the block's own
    /// positions go in the whole-document HTML).
    #[serde(skip)]
    head_len: usize,
}

impl Block {
    /// The block as it appears in [`crate::Rendered::html`].
    pub fn html_with_positions(&self) -> String {
        let mut s = String::with_capacity(self.html.len() + 40);
        s.push_str(&self.html[..self.head_len]);
        push_attrs(
            &mut s,
            Span {
                line: self.line,
                end: self.end,
            },
        );
        s.push_str(&self.html[self.head_len..]);
        s
    }
}

/// Fixed-key 64-bit hash (std's SipHash with zero keys: same value across
/// runs and builds of the same Rust version).
fn block_key(head: &str, body: &str, marks: &[Mark], span: Span) -> String {
    use std::hash::{DefaultHasher, Hasher};
    let mut h = DefaultHasher::new();
    h.write(head.as_bytes());
    h.write_u8(0);
    let mut at = 0;
    for m in marks {
        h.write(&body.as_bytes()[at..m.start]);
        h.write_i64(i64::from(m.span.line) - i64::from(span.line));
        h.write_i64(i64::from(m.span.end) - i64::from(span.line));
        at = m.end;
    }
    h.write(&body.as_bytes()[at..]);
    format!("{:016x}", h.finish())
}

fn finish(out: &mut String, blocks: &mut Vec<Block>, item: Item, offset: u32) {
    let span = item.span.unwrap_or_else(|| fallback(offset));
    let (head, body, rest) = match &item.kind {
        ItemKind::Element { head } => (head.as_str(), item.body.as_str(), ""),
        ItemKind::Run => {
            // Trailing whitespace goes after the wrapper.
            let trimmed = item.body.trim_end();
            ("<div", trimmed, &item.body[trimmed.len()..])
        }
    };
    let close = if matches!(item.kind, ItemKind::Run) {
        "</div>"
    } else {
        ""
    };
    let key = block_key(head, body, &item.marks, span);
    out.push_str(head);
    push_attrs(out, span);
    out.push('>');
    out.push_str(body);
    out.push_str(close);
    out.push_str(rest);
    let mut html = String::with_capacity(head.len() + 1 + body.len() + close.len());
    html.push_str(head);
    html.push('>');
    html.push_str(body);
    html.push_str(close);
    blocks.push(Block {
        key,
        line: span.line,
        end: span.end,
        html,
        head_len: head.len(),
    });
}

/// `marker` is the prefix of the formatter's marker comments. Returns the
/// whole HTML and the same content as a list of top-level blocks.
pub(crate) fn apply(html: &str, offset: u32, marker: &str) -> (String, Vec<Block>) {
    let mut out = String::with_capacity(html.len() + html.len() / 8);
    let mut blocks = Vec::new();
    // Last marker seen at the top level.
    let mut last: Option<Span> = None;
    let mut item: Option<Item> = None;
    // Depth of open tags inside the current item.
    let mut depth = 0usize;

    for tok in (Tokens { s: html, i: 0 }) {
        if depth > 0 {
            let it = item.as_mut().expect("depth > 0 implies an open item");
            match tok {
                Token::Comment(c) => {
                    if let Some(s) = parse_marker(c, marker) {
                        it.extend(s);
                    }
                }
                Token::Text(t) => it.body.push_str(&strip_escaped_markers(t, marker)),
                Token::Start { name, raw } => {
                    it.start_tag(raw, is_block(name), offset);
                    if !is_void(name) {
                        depth += 1;
                    }
                }
                Token::End { raw } => {
                    it.body.push_str(raw);
                    depth -= 1;
                    if depth == 0 && matches!(it.kind, ItemKind::Element { .. }) {
                        finish(
                            &mut out,
                            &mut blocks,
                            item.take().expect("open item"),
                            offset,
                        );
                    }
                }
            }
            continue;
        }

        // Top level (or inside an open inline run, between its tags).
        match tok {
            Token::Comment(c) => {
                if let Some(s) = parse_marker(c, marker) {
                    // A new markdown block starts: close any inline run.
                    if let Some(run) = item.take() {
                        finish(&mut out, &mut blocks, run, offset);
                    }
                    last = Some(s);
                }
            }
            Token::Text(t) => match (item.as_mut(), strip_escaped_markers(t, marker)) {
                (Some(run), t) => run.body.push_str(&t),
                (None, t) if t.trim().is_empty() => out.push_str(&t),
                (None, t) => {
                    item = Some(Item::new(ItemKind::Run, t.into_owned(), last));
                }
            },
            Token::Start { name, raw } if is_block(name) => {
                if let Some(run) = item.take() {
                    finish(&mut out, &mut blocks, run, offset);
                }
                let mut head = String::with_capacity(raw.len());
                rewrite_start(raw, false, offset, &mut head);
                let el = Item::new(ItemKind::Element { head }, String::new(), last);
                if is_void(name) {
                    finish(&mut out, &mut blocks, el, offset);
                } else {
                    item = Some(el);
                    depth = 1;
                }
            }
            Token::Start { name, raw } => {
                let run = item.get_or_insert_with(|| Item::new(ItemKind::Run, String::new(), last));
                run.start_tag(raw, false, offset);
                if !is_void(name) {
                    depth = 1;
                }
            }
            // A stray end tag at the top level (not produced by a serializer).
            Token::End { raw } => match item.as_mut() {
                Some(run) => run.body.push_str(raw),
                None => out.push_str(raw),
            },
        }
    }
    if let Some(it) = item.take() {
        finish(&mut out, &mut blocks, it, offset);
    }
    (out, blocks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn top_level_elements_get_marker_spans() {
        let html = "<!--pome:1-1--><h1 data-sourcepos=\"1:1-1:5\">A</h1>\n<!--pome:3-4--><p data-sourcepos=\"3:1-4:2\">b <em data-sourcepos=\"3:3-3:5\">c</em></p>\n";
        assert_eq!(
            apply(html, 0, "pome:").0,
            "<h1 data-src-line=\"1\" data-src-end=\"1\">A</h1>\n<p data-src-line=\"3\" data-src-end=\"4\">b <em>c</em></p>\n"
        );
    }

    #[test]
    fn inner_blocks_keep_positions_with_offset() {
        let html = "<!--pome:1-2--><ul data-sourcepos=\"1:1-2:3\">\n<li data-sourcepos=\"1:1-1:3\">a</li>\n<li data-sourcepos=\"2:1-2:3\">b</li>\n</ul>\n";
        assert_eq!(
            apply(html, 10, "pome:").0,
            "<ul data-src-line=\"1\" data-src-end=\"2\">\n<li data-src-line=\"11\" data-src-end=\"11\">a</li>\n<li data-src-line=\"12\" data-src-end=\"12\">b</li>\n</ul>\n"
        );
    }

    #[test]
    fn markers_inside_an_element_extend_its_span() {
        let html = "<!--pome:1-2--><details>\n<summary>s</summary>\n<!--pome:4-4--><p>x</p>\n<!--pome:6-6--></details>\n<!--pome:8-8--><p>y</p>";
        assert_eq!(
            apply(html, 0, "pome:").0,
            "<details data-src-line=\"1\" data-src-end=\"6\">\n<summary>s</summary>\n<p>x</p>\n</details>\n<p data-src-line=\"8\" data-src-end=\"8\">y</p>"
        );
    }

    #[test]
    fn inline_runs_are_wrapped_and_comments_dropped() {
        let html = "<!--pome:1-1--><img src=\"a.png\"> text\n<!-- user -->\n<!--pome:3-3--><span>s</span>\n<!--pome:5-5--><hr>\n";
        assert_eq!(
            apply(html, 0, "pome:").0,
            "<div data-src-line=\"1\" data-src-end=\"1\"><img src=\"a.png\"> text</div>\n\n<div data-src-line=\"3\" data-src-end=\"3\"><span>s</span></div>\n<hr data-src-line=\"5\" data-src-end=\"5\">\n"
        );
    }

    #[test]
    fn escaped_markers_in_text_are_removed() {
        let html = "<!--pome:1-1--><p>a &lt;!--pome:5-5--&gt;\n&lt;!--other--&gt; b</p>";
        assert_eq!(
            apply(html, 0, "pome:").0,
            "<p data-src-line=\"1\" data-src-end=\"1\">a \n&lt;!--other--&gt; b</p>"
        );
    }

    #[test]
    fn quoted_gt_in_attributes() {
        let html = "<!--pome:2-2--><p title=\"a > b\">x</p>";
        assert_eq!(
            apply(html, 0, "pome:").0,
            "<p title=\"a > b\" data-src-line=\"2\" data-src-end=\"2\">x</p>"
        );
    }

    #[test]
    fn several_elements_from_one_block_share_its_span() {
        let html = "<!--pome:1-1--><div>a</div><div>b</div>";
        assert_eq!(
            apply(html, 0, "pome:").0,
            "<div data-src-line=\"1\" data-src-end=\"1\">a</div><div data-src-line=\"1\" data-src-end=\"1\">b</div>"
        );
    }
}
