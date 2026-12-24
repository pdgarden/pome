//! `pome-render`: the pure render pipeline of pome (EDITOR_SPEC §8.1, §14).
//!
//! `render(text, options) → { html, headings, footnotes, frontMatter }`, with no
//! dependency on the editor, the UI or the file system. Pipeline:
//!
//! 1. front matter cut ([`front_matter`], §8.1 step 2), rendered as the
//!    first top-level block;
//! 2. comrak parse + pome formatter ([`format`], steps 3–4);
//! 3. ammonia sanitizing on the whole document ([`sanitize`], step 5);
//! 4. source positions on top-level elements ([`positions`], §9), and the
//!    same output split into keyed top-level blocks ([`Block`], §8).

mod format;
mod front_matter;
mod front_matter_comments;
mod positions;
mod sanitize;

pub use positions::Block;
use serde::Serialize;

/// Render options. Nothing to configure yet: the comrak options of §8.1 are
/// fixed. Settings that affect rendering (e.g. remote images, step 15) land here.
#[derive(Debug, Clone, Default)]
#[non_exhaustive]
pub struct RenderOptions {}

/// A heading of the document, for the TOC.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Heading {
    pub level: u8,
    /// Plain text content.
    pub text: String,
    /// The `id` written on the heading element (GitHub slug, deduplicated).
    pub id: String,
    /// 1-based source line (front matter included).
    pub line: u32,
}

/// A footnote definition that is rendered (i.e. referenced), in note order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Footnote {
    /// The `id` of the note's `<li>` in the footnotes section.
    pub id: String,
    /// 1-based source line of the definition.
    pub line: u32,
}

/// A leading YAML (`---`) or TOML (`+++`) block, cut before parsing.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontMatter {
    pub format: FrontMatterFormat,
    /// Text between the delimiters.
    pub raw: String,
    /// Number of source lines the block occupies, delimiters included (offset
    /// for source positions).
    pub line_count: u32,
    /// Parsed key / value tree (keys in source order); `None` when invalid.
    pub data: Option<serde_json::Value>,
    /// Parse error, when `data` is `None`.
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FrontMatterFormat {
    Yaml,
    Toml,
}

/// The result of a whole-document render (§8.1 step 6).
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rendered {
    /// Sanitized HTML. Every top-level node is an element with
    /// `data-src-line` / `data-src-end`.
    pub html: String,
    /// The same content as `html`, one entry per top-level element, for the
    /// preview's keyed diff (EDITOR_SPEC §8). Not part of the serialized
    /// render: the preview sends it instead of `html`.
    #[serde(skip)]
    pub blocks: Vec<Block>,
    pub headings: Vec<Heading>,
    pub footnotes: Vec<Footnote>,
    pub front_matter: Option<FrontMatter>,
}

/// The emoji of a shortcode name (`tada` → 🎉), as the render writes it
/// (comrak's table): the Rich view draws `:tada:` with it (RICH_SPEC §4).
pub fn emoji(shortcode: &str) -> Option<&'static str> {
    emojis::get_by_shortcode(shortcode).map(|e| e.as_str())
}

/// Every `(shortcode, emoji)` of the same table, in its order (emoji with
/// several names give one pair each): the editor's `:` popup (EDITOR_SPEC §5.3).
pub fn emoji_list() -> impl Iterator<Item = (&'static str, &'static str)> {
    emojis::iter().flat_map(|e| e.shortcodes().map(move |s| (s, e.as_str())))
}

/// Renders a whole markdown document.
pub fn render(text: &str, _options: &RenderOptions) -> Rendered {
    let (front_matter, body) = front_matter::split(text);
    let offset = front_matter.as_ref().map_or(0, |f| f.line_count);
    let marker = format::marker_prefix();
    let formatted = format::format(body, &format::comrak_options(), offset, &marker);
    let clean = match &front_matter {
        Some(fm) => {
            let mut doc = front_matter::to_html(fm, &marker);
            doc.push_str(&formatted.html);
            sanitize::sanitize(&doc)
        }
        None => sanitize::sanitize(&formatted.html),
    };
    let (html, blocks) = positions::apply(&clean, offset, &marker);
    Rendered {
        html,
        blocks,
        headings: formatted.headings,
        footnotes: formatted.footnotes,
        front_matter,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emoji_shortcodes_as_rendered() {
        assert_eq!(emoji("tada"), Some("🎉"));
        assert_eq!(emoji("+1"), Some("👍"));
        assert_eq!(emoji("not-an-emoji"), None);
        assert!(
            render(":tada:", &RenderOptions::default())
                .html
                .contains("🎉")
        );
    }

    #[test]
    fn serializes_with_camel_case_keys() {
        let json = serde_json::to_value(render("", &RenderOptions::default())).unwrap();
        let mut keys: Vec<_> = json.as_object().unwrap().keys().cloned().collect();
        keys.sort();
        assert_eq!(keys, ["footnotes", "frontMatter", "headings", "html"]);
    }
}
