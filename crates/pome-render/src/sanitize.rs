//! Sanitizing (EDITOR_SPEC §7 "Raw HTML", §8.1 step 5) with ammonia, on the
//! whole formatted document.
//!
//! **The allowlist lives here, and only here.** It starts from ammonia's
//! defaults (no `script` / `style` / `iframe` / `object` / `embed` / forms, no
//! event handlers, no `javascript:` URLs) and adds what pome's own markup and
//! GitHub-style READMEs need. `data-src-line` / `data-src-end` are *not*
//! allowed: user HTML can't set them; pome writes them after this step
//! ([`crate::positions`]).

use std::sync::LazyLock;

/// Tags added to ammonia's defaults.
const EXTRA_TAGS: &[&str] = &[
    "section", // footnotes section
    "input",   // task list checkboxes (forced to disabled checkboxes below)
    "picture", "source", "video", "audio", "track", // media
];

/// Attributes allowed on every tag, added to ammonia's (`lang`, `title`).
const GENERIC_ATTRIBUTES: &[&str] = &[
    "class",
    "id",
    "align",
    "dir",
    "aria-hidden",
    "aria-label",
    // comrak source positions, rewritten into data-src-* by `positions`.
    "data-sourcepos",
    // comrak markup for footnotes.
    "data-footnotes",
    "data-footnote-ref",
    "data-footnote-backref",
    "data-footnote-backref-idx",
];

/// Extra attributes per tag.
const TAG_ATTRIBUTES: &[(&str, &[&str])] = &[
    ("a", &["name"]),
    // pome formatter markup (`format.rs`): code language, code line count,
    // math kind. Raw HTML may set them too: the preview treats them as hints
    // (styling, which renderer to try), never as trusted content.
    ("code", &["data-lang"]),
    ("div", &["data-lines", "data-math"]),
    ("span", &["data-math"]),
    ("details", &["open"]),
    ("img", &["srcset", "sizes", "loading", "decoding"]),
    ("input", &["type", "checked", "disabled"]),
    ("source", &["src", "srcset", "type", "media", "sizes"]),
    (
        "video",
        &[
            "src",
            "controls",
            "width",
            "height",
            "poster",
            "loop",
            "muted",
            "playsinline",
            "preload",
        ],
    ),
    ("audio", &["src", "controls", "loop", "muted", "preload"]),
    ("track", &["src", "kind", "srclang", "label", "default"]),
];

/// URL attributes whose `data:` values are checked by [`data_url_filter`].
const URL_ATTRIBUTES: &[&str] = &["href", "src", "srcset", "poster", "cite"];

/// Image types allowed as `data:` URLs on `<img src>` (inline base64 images).
/// Not SVG: an SVG document is the one image type that can carry markup.
const DATA_IMAGE_TYPES: &[&str] = &["png", "jpeg", "gif", "webp", "avif"];

/// `data:` URLs pass only as `<img src="data:image/(png|jpeg|gif|webp|avif)…">`;
/// on any other URL attribute (links, media, `srcset`) they are dropped.
fn data_url_filter<'u>(
    element: &str,
    attribute: &str,
    value: &'u str,
) -> Option<std::borrow::Cow<'u, str>> {
    let v = value.trim_start();
    let is_data = v.get(..5).is_some_and(|p| p.eq_ignore_ascii_case("data:"));
    if !is_data || !URL_ATTRIBUTES.contains(&attribute) {
        return Some(value.into());
    }
    let allowed = element == "img"
        && attribute == "src"
        && v[5..]
            .get(..6)
            .is_some_and(|p| p.eq_ignore_ascii_case("image/"))
        && {
            let rest = &v[11..];
            let end = rest.find([';', ',']).unwrap_or(rest.len());
            DATA_IMAGE_TYPES
                .iter()
                .any(|t| rest[..end].eq_ignore_ascii_case(t))
        };
    allowed.then(|| value.into())
}

static BUILDER: LazyLock<ammonia::Builder<'static>> = LazyLock::new(|| {
    let mut b = ammonia::Builder::default();
    b.add_tags(EXTRA_TAGS)
        .add_generic_attributes(GENERIC_ATTRIBUTES)
        // Position markers written by the formatter must survive; every other
        // comment is dropped by `positions`.
        .strip_comments(false)
        // Raw `<input>` can only ever be a disabled checkbox.
        .set_tag_attribute_value("input", "type", "checkbox")
        .set_tag_attribute_value("input", "disabled", "")
        .add_url_schemes(["data"])
        .attribute_filter(data_url_filter);
    for (tag, attrs) in TAG_ATTRIBUTES {
        b.add_tag_attributes(*tag, attrs.iter());
    }
    b
});

pub(crate) fn sanitize(html: &str) -> String {
    BUILDER.clean(html).to_string()
}

#[cfg(test)]
mod tests {
    use super::sanitize;

    #[test]
    fn data_images_only_on_img_src() {
        let ok = [
            "data:image/png;base64,iVBORw0KGgo=",
            "data:image/jpeg;base64,AAAA",
            "DATA:image/GIF;base64,R0lG",
            "data:image/webp,xx",
            "data:image/avif;base64,AAAA",
        ];
        for url in ok {
            let h = sanitize(&format!("<img src=\"{url}\">"));
            assert!(h.contains(url), "{url} dropped: {h}");
        }
        for (html, bad) in [
            ("<img src=\"data:image/svg+xml;base64,PHN2Zz4=\">", "svg"),
            ("<img src=\"data:text/html,<b>x</b>\">", "text/html"),
            ("<img src=\"data:image/pngx;base64,AA\">", "pngx"),
            ("<a href=\"data:image/png;base64,AA\">l</a>", "data:"),
            ("<a href=\"data:text/html,x\">l</a>", "data:"),
            ("<img srcset=\"data:image/png;base64,AA 1x\">", "data:"),
            (
                "<video poster=\"data:image/png;base64,AA\"></video>",
                "data:",
            ),
            ("<source src=\"data:video/mp4;base64,AA\">", "data:"),
        ] {
            let h = sanitize(html);
            assert!(!h.contains(bad), "{html} → {h}");
        }
        // Non-URL attributes are left alone.
        assert!(sanitize("<p title=\"data: x\">t</p>").contains("title=\"data: x\""));
    }

    #[test]
    fn formatter_attributes_only_where_written() {
        let h = sanitize(
            "<div class=\"code\" data-lines=\"2\" data-math=\"display\"><code data-lang=\"x\">a</code><span data-math=\"inline\" data-lang=\"y\">b</span><p data-lines=\"3\">c</p></div>",
        );
        assert_eq!(
            h,
            "<div class=\"code\" data-lines=\"2\" data-math=\"display\"><code data-lang=\"x\">a</code><span data-math=\"inline\">b</span><p>c</p></div>"
        );
    }
}
