//! comrak parse + format (EDITOR_SPEC §8.1 steps 3–4).
//!
//! The pome formatter wraps comrak's default HTML formatter
//! (`format_document_with_formatter`) and overrides the node types whose
//! markup the preview needs in its final shape (RENDERING_SPEC §4, §7–§12), so
//! the preview's JS never replaces a top-level element (keyed diff, §8):
//! - code blocks → `div.code > pre > code` (`r80` / `r120`, `data-lines`,
//!   `language-x` + `data-lang`); ```` ```mermaid ```` → `div.mermaid >
//!   pre.mermaid-src`; ```` ```math ```` and `$$` blocks → `div.math`;
//! - math spans → `span.math[data-math]`;
//! - tables → `div.table > div.table-wrap > table`, column width classes on
//!   cells, `<wbr>` after `/` in inline code of body cells;
//! - headings → GitHub slug id (emoji shortcodes by name), `a.hlink` first;
//! - loose task items → checkbox inside the first `<p>` (as GitHub).
//!
//! Alerts, footnotes and task lists keep comrak's GitHub markup. The formatter
//! also writes a position marker comment before every top-level node (see
//! [`crate::positions`]), so top-level elements built from several blocks
//! (raw HTML such as `<details>`) still get their full source span, and
//! collects headings and footnotes, so their ids are exactly the ones written.

use crate::{Footnote, Heading};
use comrak::html::{ChildRendering, Context, format_document_with_formatter, format_node_default};
use comrak::nodes::{AstNode, NodeTableRow, NodeValue, TableAlignment};
use comrak::options::Plugins;
use comrak::{Arena, Options, parse_document};
use std::fmt::{self, Write};

/// A fresh prefix for the position marker comments `<!--PREFIX START-END-->`.
/// Random per render so raw HTML comments in the document can't forge
/// markers; markers never reach the output, so the HTML stays deterministic.
pub(crate) fn marker_prefix() -> String {
    use std::hash::{BuildHasher, RandomState};
    format!("pome-{:016x}:", RandomState::new().hash_one(0u8))
}

/// comrak options of §8.1 step 3.
pub(crate) fn comrak_options() -> Options<'static> {
    let mut o = Options::default();
    let ext = &mut o.extension;
    ext.strikethrough = true;
    ext.table = true;
    ext.autolink = true;
    ext.tasklist = true;
    ext.footnotes = true;
    ext.alerts = true;
    ext.math_dollars = true;
    // `$$` alone on a line opens a display block (blank lines allowed), as GitHub.
    ext.math_dollars_block = true;
    ext.math_code = true;
    ext.shortcodes = true;
    // GitHub-style slugs, deduplicated `-1`, `-2`…; no prefix.
    ext.header_id_prefix = Some(String::new());
    // Tag filter stays off (default): raw HTML is sanitized by ammonia instead.
    o.render.r#unsafe = true;
    o.render.sourcepos = true;
    // `task-list-item` / `contains-task-list` (github-markdown.css layout).
    o.render.tasklist_classes = true;
    o
}

pub(crate) struct Formatted {
    pub html: String,
    pub headings: Vec<Heading>,
    pub footnotes: Vec<Footnote>,
}

struct State<'m> {
    marker: &'m str,
    offset: u32,
    headings: Vec<Heading>,
    footnotes: Vec<Footnote>,
    /// Width classes of the table being written (GFM tables don't nest).
    columns: Vec<ColumnWidth>,
}

/// Parses and formats `body` (front matter already cut). `offset` = number of
/// lines cut before `body`, added to every source line.
pub(crate) fn format(body: &str, options: &Options, offset: u32, marker: &str) -> Formatted {
    let arena = Arena::new();
    let root = parse_document(&arena, body, options);
    let mut html = String::with_capacity(body.len() * 3 / 2 + 64);
    let state = State {
        marker,
        offset,
        headings: Vec::new(),
        footnotes: Vec::new(),
        columns: Vec::new(),
    };
    let plugins = Plugins::default();
    let state =
        format_document_with_formatter(root, options, &mut html, &plugins, pome_node, state)
            .expect("writing to a String never fails");
    Formatted {
        html,
        headings: state.headings,
        footnotes: state.footnotes,
    }
}

fn line(n: usize, offset: u32) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX).saturating_add(offset)
}

/// Writes comrak's `data-sourcepos` (turned into `data-src-*` on block
/// elements by [`crate::positions`]).
fn sourcepos(ctx: &mut Context<State<'_>>, node: &AstNode<'_>) -> fmt::Result {
    if ctx.options.render.sourcepos {
        write!(ctx, " data-sourcepos=\"{}\"", node.data().sourcepos)?;
    }
    Ok(())
}

fn pome_node<'a>(
    ctx: &mut Context<State<'_>>,
    node: &'a AstNode<'a>,
    entering: bool,
) -> Result<ChildRendering, fmt::Error> {
    if !entering {
        return leave(ctx, node);
    }

    let (start, end) = {
        let sp = node.data().sourcepos;
        let off = ctx.user.offset;
        let start = line(sp.start.line, off);
        (start, line(sp.end.line, off).max(start))
    };

    let top_level = node
        .parent()
        .is_some_and(|p| matches!(p.data().value, NodeValue::Document));
    if top_level {
        ctx.cr()?;
        let marker = ctx.user.marker;
        write!(ctx, "<!--{marker}{start}-{end}-->")?;
    }

    let data = node.data();
    match data.value {
        NodeValue::CodeBlock(ref ncb) => {
            code_block(ctx, node, &ncb.info, &ncb.literal)?;
            Ok(ChildRendering::HTML)
        }
        NodeValue::MathBlock(ref nmb) => {
            ctx.cr()?;
            math_div(ctx, node, &nmb.literal)?;
            Ok(ChildRendering::HTML)
        }
        NodeValue::Math(ref nm) => {
            let kind = if nm.display_math { "display" } else { "inline" };
            write!(ctx, "<span class=\"math\" data-math=\"{kind}\">")?;
            ctx.escape(&nm.literal)?;
            ctx.write_str("</span>")?;
            Ok(ChildRendering::HTML)
        }
        NodeValue::Code(ref nc) if in_body_cell(node) => {
            // Paths in table cells may break after each `/` (R §8).
            ctx.write_str("<code>")?;
            for (i, part) in nc.literal.split_inclusive('/').enumerate() {
                if i > 0 {
                    ctx.write_str("<wbr>")?;
                }
                ctx.escape(part)?;
            }
            ctx.write_str("</code>")?;
            Ok(ChildRendering::HTML)
        }
        NodeValue::Heading(ref nh) => {
            let level = nh.level;
            drop(data);
            heading(ctx, node, level, start)?;
            Ok(ChildRendering::HTML)
        }
        NodeValue::Table(_) => {
            drop(data);
            ctx.user.columns = column_widths(node);
            ctx.cr()?;
            ctx.write_str("<div class=\"table\"")?;
            sourcepos(ctx, node)?;
            ctx.write_str("><div class=\"table-wrap\"><table>")?;
            ctx.lf()?;
            Ok(ChildRendering::HTML)
        }
        NodeValue::TableCell => {
            drop(data);
            table_cell(ctx, node)?;
            Ok(ChildRendering::HTML)
        }
        NodeValue::TaskItem(_) if first_child_is_loose_paragraph(node) => {
            // Loose task item: the checkbox goes inside the first `<p>` (as
            // GitHub), else the paragraph pushes the text below it.
            drop(data);
            ctx.cr()?;
            ctx.write_str("<li class=\"task-list-item\"")?;
            sourcepos(ctx, node)?;
            ctx.write_str(">")?;
            Ok(ChildRendering::HTML)
        }
        NodeValue::Paragraph if is_loose_task_paragraph(node) => {
            drop(data);
            ctx.cr()?;
            ctx.write_str("<p")?;
            sourcepos(ctx, node)?;
            ctx.write_str(">")?;
            let checked = node.parent().is_some_and(
                |p| matches!(p.data().value, NodeValue::TaskItem(ref t) if t.symbol.is_some()),
            );
            ctx.write_str("<input type=\"checkbox\" class=\"task-list-item-checkbox\"")?;
            if checked {
                ctx.write_str(" checked=\"\"")?;
            }
            ctx.write_str(" disabled=\"\" /> ")?;
            Ok(ChildRendering::HTML)
        }
        NodeValue::FootnoteDefinition(ref nfd) => {
            let mut id = String::from("fn-");
            comrak::html::escape_href(&mut id, &nfd.name, false)?;
            drop(data);
            ctx.user.footnotes.push(Footnote { id, line: start });
            format_node_default(ctx, node, true)
        }
        _ => {
            drop(data);
            format_node_default(ctx, node, true)
        }
    }
}

/// A task item of a loose list whose first block is a paragraph (written
/// as `<p>`, so the checkbox must go inside it).
fn first_child_is_loose_paragraph<'a>(item: &'a AstNode<'a>) -> bool {
    item.first_child()
        .is_some_and(|c| matches!(c.data().value, NodeValue::Paragraph))
        && item
            .parent()
            .is_some_and(|l| matches!(l.data().value, NodeValue::List(ref nl) if !nl.tight))
}

/// First paragraph of a loose task item (see [`first_child_is_loose_paragraph`]).
fn is_loose_task_paragraph<'a>(node: &'a AstNode<'a>) -> bool {
    node.previous_sibling().is_none()
        && node.parent().is_some_and(|item| {
            matches!(item.data().value, NodeValue::TaskItem(_))
                && first_child_is_loose_paragraph(item)
        })
}

/// Closing side of the overrides in [`pome_node`]. Overridden leaf nodes
/// (code blocks, math, inline code) write nothing here, like comrak's.
fn leave<'a>(
    ctx: &mut Context<State<'_>>,
    node: &'a AstNode<'a>,
) -> Result<ChildRendering, fmt::Error> {
    let level = match node.data().value {
        NodeValue::Heading(ref nh) => Some(nh.level),
        _ => None,
    };
    if let Some(level) = level {
        write!(ctx, "</h{level}>")?;
        ctx.lf()?;
        return Ok(ChildRendering::HTML);
    }
    let table = matches!(node.data().value, NodeValue::Table(_));
    let rendering = format_node_default(ctx, node, false)?;
    if table {
        ctx.cr()?;
        ctx.write_str("</div></div>")?;
        ctx.lf()?;
    }
    Ok(rendering)
}

/// Code fence or indented block (R §7, §10, §12):
/// - ```` ```math ```` → display math `<div class="math">`;
/// - ```` ```mermaid ```` → `<div class="mermaid"><pre class="mermaid-src">`;
/// - else `<div class="code"><pre><code>`, with the facts that need no layout.
fn code_block(
    ctx: &mut Context<State<'_>>,
    node: &AstNode<'_>,
    info: &str,
    literal: &str,
) -> fmt::Result {
    ctx.cr()?;
    let lang = info_language(info);
    if ctx.options.extension.math_code && lang == "math" {
        return math_div(ctx, node, literal);
    }
    if lang.eq_ignore_ascii_case("mermaid") {
        ctx.write_str("<div class=\"mermaid\"")?;
        sourcepos(ctx, node)?;
        ctx.write_str("><pre class=\"mermaid-src\">")?;
        ctx.escape(literal)?;
        ctx.write_str("</pre></div>")?;
        return ctx.lf();
    }
    let stats = code_stats(literal);
    ctx.write_str("<div class=\"code")?;
    if stats.longest > 80 {
        ctx.write_str(" r80")?;
    }
    if stats.longest > 120 {
        ctx.write_str(" r120")?;
    }
    write!(ctx, "\" data-lines=\"{}\"", stats.lines)?;
    sourcepos(ctx, node)?;
    ctx.write_str("><pre><code")?;
    if !lang.is_empty() {
        ctx.write_str(" class=\"language-")?;
        ctx.escape(lang)?;
        ctx.write_str("\" data-lang=\"")?;
        ctx.escape(lang)?;
        ctx.write_str("\"")?;
    }
    ctx.write_str(">")?;
    ctx.escape(literal)?;
    ctx.write_str("</code></pre></div>")?;
    ctx.lf()
}

/// Display math block, read by Temml in step 13.
fn math_div(ctx: &mut Context<State<'_>>, node: &AstNode<'_>, literal: &str) -> fmt::Result {
    ctx.write_str("<div class=\"math\" data-math=\"display\"")?;
    sourcepos(ctx, node)?;
    ctx.write_str(">")?;
    ctx.escape(literal)?;
    ctx.write_str("</div>")?;
    ctx.lf()
}

/// First word of a fence info string (the rest is ignored).
pub(crate) fn info_language(info: &str) -> &str {
    info.split(|c: char| c.is_ascii_whitespace())
        .next()
        .unwrap_or("")
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct CodeStats {
    pub lines: usize,
    /// Longest line, in characters.
    pub longest: usize,
}

pub(crate) fn code_stats(literal: &str) -> CodeStats {
    let body = literal.strip_suffix('\n').unwrap_or(literal);
    let mut stats = CodeStats {
        lines: 0,
        longest: 0,
    };
    for l in body.split('\n') {
        stats.lines += 1;
        stats.longest = stats
            .longest
            .max(l.strip_suffix('\r').unwrap_or(l).chars().count());
    }
    stats
}

/// Heading with its GitHub slug id and mdv's `#` link first (R §4).
fn heading<'a>(
    ctx: &mut Context<State<'_>>,
    node: &'a AstNode<'a>,
    level: u8,
    line: u32,
) -> fmt::Result {
    let (slug_source, text) = heading_text(node);
    let id = ctx.anchorizer.anchorize(&slug_source);
    ctx.cr()?;
    write!(ctx, "<h{level} id=\"")?;
    ctx.escape(&id)?;
    ctx.write_str("\"")?;
    sourcepos(ctx, node)?;
    ctx.write_str("><a class=\"hlink\" href=\"#")?;
    ctx.escape(&id)?;
    ctx.write_str("\" aria-label=\"Link to this section\">#</a>")?;
    ctx.user.headings.push(Heading {
        level,
        text,
        id,
        line,
    });
    Ok(())
}

/// `(slug source, display text)` of a heading: like comrak's `collect_text`,
/// but an emoji shortcode counts as its name for the slug (`:tada:` → `tada`,
/// as GitHub) and as the emoji for the text.
pub(crate) fn heading_text<'a>(node: &'a AstNode<'a>) -> (String, String) {
    let mut slug = String::new();
    let mut text = String::new();
    let mut stack = vec![node];
    while let Some(n) = stack.pop() {
        match n.data().value {
            NodeValue::Text(ref s) => {
                slug.push_str(s);
                text.push_str(s);
            }
            NodeValue::Code(ref c) => {
                slug.push_str(&c.literal);
                text.push_str(&c.literal);
            }
            NodeValue::Math(ref m) => {
                slug.push_str(&m.literal);
                text.push_str(&m.literal);
            }
            NodeValue::LineBreak | NodeValue::SoftBreak => {
                slug.push(' ');
                text.push(' ');
            }
            NodeValue::ShortCode(ref sc) => {
                slug.push_str(&sc.code);
                text.push_str(&sc.emoji);
            }
            _ => stack.extend(n.reverse_children()),
        }
    }
    (slug, text)
}

/// Column width class from the longest cell text of the column (R §8).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ColumnWidth {
    /// ≤ 20 characters: cells don't wrap.
    Nowrap,
    /// 21–80: header min width 10em.
    Mid,
    /// > 80: header min width 18em.
    Prose,
}

pub(crate) fn column_width(longest: usize) -> ColumnWidth {
    match longest {
        0..=20 => ColumnWidth::Nowrap,
        21..=80 => ColumnWidth::Mid,
        _ => ColumnWidth::Prose,
    }
}

/// Width class of each column of a table, from its cells' trimmed text.
fn column_widths<'a>(table: &'a AstNode<'a>) -> Vec<ColumnWidth> {
    let mut longest: Vec<usize> = Vec::new();
    for row in table.children() {
        for (i, cell) in row.children().enumerate() {
            let len = heading_text(cell).1.trim().chars().count();
            match longest.get_mut(i) {
                Some(l) => *l = (*l).max(len),
                None => longest.push(len),
            }
        }
    }
    longest.into_iter().map(column_width).collect()
}

fn table_cell<'a>(ctx: &mut Context<State<'_>>, node: &'a AstNode<'a>) -> fmt::Result {
    let row = node.parent();
    let header = row.is_some_and(|r| {
        matches!(
            r.data().value,
            NodeValue::TableRow(NodeTableRow { header: true, .. })
        )
    });
    let index = node.preceding_siblings().count() - 1;
    let align = row
        .and_then(|r| r.parent())
        .and_then(|t| match t.data().value {
            NodeValue::Table(ref nt) => nt.alignments.get(index).copied(),
            _ => None,
        });
    ctx.cr()?;
    ctx.write_str(if header { "<th" } else { "<td" })?;
    sourcepos(ctx, node)?;
    match (ctx.user.columns.get(index), header) {
        (Some(ColumnWidth::Nowrap), _) => ctx.write_str(" class=\"nowrap\"")?,
        (Some(ColumnWidth::Mid), true) => ctx.write_str(" class=\"mid\"")?,
        (Some(ColumnWidth::Prose), true) => ctx.write_str(" class=\"prose\"")?,
        _ => {}
    }
    match align {
        Some(TableAlignment::Left) => ctx.write_str(" align=\"left\"")?,
        Some(TableAlignment::Center) => ctx.write_str(" align=\"center\"")?,
        Some(TableAlignment::Right) => ctx.write_str(" align=\"right\"")?,
        _ => {}
    }
    ctx.write_str(">")
}

/// Inline code in a body cell of a table (not the header row, as mdv).
fn in_body_cell<'a>(node: &'a AstNode<'a>) -> bool {
    node.ancestors().any(|a| {
        matches!(a.data().value, NodeValue::TableCell)
            && a.parent().is_some_and(|r| {
                matches!(
                    r.data().value,
                    NodeValue::TableRow(NodeTableRow { header: false, .. })
                )
            })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn info_string_first_word_is_the_language() {
        assert_eq!(info_language("rust"), "rust");
        assert_eq!(info_language("python title=\"x.py\""), "python");
        assert_eq!(info_language("c++\tx"), "c++");
        assert_eq!(info_language(""), "");
    }

    #[test]
    fn code_stats_count_lines_and_longest() {
        assert_eq!(
            code_stats(""),
            CodeStats {
                lines: 1,
                longest: 0
            }
        );
        assert_eq!(
            code_stats("a\n"),
            CodeStats {
                lines: 1,
                longest: 1
            }
        );
        assert_eq!(
            code_stats("ab\r\nc\n"),
            CodeStats {
                lines: 2,
                longest: 2
            }
        );
        assert_eq!(
            code_stats("é😀\n\n"),
            CodeStats {
                lines: 2,
                longest: 2
            }
        );
        let long = format!("{}\nx", "y".repeat(121));
        assert_eq!(code_stats(&long).longest, 121);
    }

    #[test]
    fn column_width_boundaries() {
        assert_eq!(column_width(0), ColumnWidth::Nowrap);
        assert_eq!(column_width(20), ColumnWidth::Nowrap);
        assert_eq!(column_width(21), ColumnWidth::Mid);
        assert_eq!(column_width(80), ColumnWidth::Mid);
        assert_eq!(column_width(81), ColumnWidth::Prose);
    }

    fn ids(md: &str) -> Vec<(String, String)> {
        let arena = Arena::new();
        let root = parse_document(&arena, md, &comrak_options());
        let mut a = comrak::Anchorizer::new();
        root.children()
            .filter(|n| matches!(n.data().value, NodeValue::Heading(_)))
            .map(|h| {
                let (slug, text) = heading_text(h);
                (a.anchorize(&slug), text)
            })
            .collect()
    }

    #[test]
    fn heading_slugs_like_github() {
        let got = ids(concat!(
            "# :tada: Heading\n",
            "# Emoji :tada: heading\n",
            "# Hello, World!\n",
            "# Ünïcödé Straße\n",
            "# `code` and *em*\n",
            "# 🎉 typed emoji\n",
            "# a_b-c d\n",
            "# Hello, World!\n",
            "# Hello, World!\n",
        ));
        let slugs: Vec<_> = got.iter().map(|(s, _)| s.as_str()).collect();
        assert_eq!(
            slugs,
            [
                "tada-heading",
                "emoji-tada-heading",
                "hello-world",
                "ünïcödé-straße",
                "code-and-em",
                "-typed-emoji",
                "a_b-c-d",
                "hello-world-1",
                "hello-world-2",
            ]
        );
        assert_eq!(got[0].1, "🎉 Heading");
    }
}
