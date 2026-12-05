//! Behavior tests of `render()`: source positions (§9), sanitizing (§7),
//! headings, footnotes, front matter.

use pome_render::{FrontMatterFormat, RenderOptions, render};

fn html(text: &str) -> String {
    render(text, &RenderOptions::default()).html
}

/// The blocks, put back with their positions, are the whole HTML (between
/// blocks, only whitespace). Returns an error message otherwise.
fn check_blocks(out: &pome_render::Rendered) -> Result<(), String> {
    let mut rest = out.html.as_str();
    for (i, b) in out.blocks.iter().enumerate() {
        rest = rest.trim_start();
        let whole = b.html_with_positions();
        rest = rest
            .strip_prefix(&whole)
            .ok_or_else(|| format!("block {i} `{whole}` not found at `{:.80}`", rest))?;
        let head = &b.html[..b.html.find('>').unwrap_or(b.html.len())];
        if head.contains("data-src-") {
            return Err(format!("block {i} kept its own positions: {head}"));
        }
    }
    if rest.trim().is_empty() {
        Ok(())
    } else {
        Err(format!("HTML left after the blocks: `{:.80}`", rest))
    }
}

fn keys(text: &str) -> Vec<String> {
    render(text, &RenderOptions::default())
        .blocks
        .into_iter()
        .map(|b| b.key)
        .collect()
}

#[test]
fn blocks_are_the_whole_html() {
    let out = render(
        "# T\n\npara *x*\n\n- a\n- b\n\n<details>\n<summary>s</summary>\n\nin\n\n</details>\n\n<img src=a.png> t\n\n---\n\nn[^1]\n\n[^1]: f\n",
        &RenderOptions::default(),
    );
    check_blocks(&out).unwrap();
    let first = &out.blocks[0];
    assert!(first.html.starts_with("<h1"), "{}", first.html);
    assert!(!first.html.contains("data-src"), "{}", first.html);
    assert_eq!((first.line, first.end), (1, 1));
    assert!(
        out.blocks
            .iter()
            .any(|b| b.html.starts_with("<details") && b.end > b.line + 3)
    );
}

#[test]
fn block_keys_ignore_line_shifts() {
    let doc = "# T\n\npara\n\n- a\n- b\n  c\n\n| a |\n|---|\n| 1 |\n";
    let shifted = format!("\n\n\n{doc}");
    assert_eq!(keys(doc), keys(&shifted));
    let a = render(doc, &RenderOptions::default());
    let b = render(&shifted, &RenderOptions::default());
    for (x, y) in a.blocks.iter().zip(&b.blocks) {
        assert_eq!(y.line, x.line + 3);
    }
}

#[test]
fn equal_blocks_get_equal_keys() {
    let k = keys("same\n\nsame\n\n---\n\n---\n");
    assert_eq!(k[0], k[1]);
    assert_eq!(k[2], k[3]);
    assert_ne!(k[0], k[2]);
}

#[test]
fn block_keys_change_with_content() {
    assert_ne!(keys("para"), keys("parb"));
    assert_ne!(keys("- a\n- b\n"), keys("- a\n- c\n"));
    assert_ne!(keys("# a\n"), keys("## a\n"));
}

#[test]
fn block_keys_see_inner_relative_positions() {
    // Same HTML, but the second item starts one line later in the first doc:
    // the keys differ, so a kept block's inner positions are always right
    // after shifting them by the block's line delta.
    let a = "- A\n  ===\n- c\n";
    let b = "- # A\n- c\n";
    let strip = |t: &str| {
        let h = render(t, &RenderOptions::default()).blocks[0].html.clone();
        let mut out = String::new();
        let mut rest = h.as_str();
        while let Some(p) = rest.find(" data-src-line=\"") {
            out.push_str(&rest[..p]);
            let q = rest[p..].find(" data-src-end=\"").unwrap() + p + 15;
            rest = &rest[q + rest[q..].find('"').unwrap() + 1..];
        }
        out + rest
    };
    assert_eq!(strip(a), strip(b), "test premise: same HTML");
    assert_ne!(keys(a), keys(b));
}

/// `(tag, data-src-line, data-src-end)` of each top-level element.
fn top_level(html: &str) -> Vec<(String, u32, u32)> {
    let mut out = Vec::new();
    let mut depth = 0i32;
    let mut rest = html;
    while let Some(p) = rest.find('<') {
        rest = &rest[p..];
        let end = rest.find('>').unwrap();
        let tag = &rest[..=end];
        if tag.starts_with("</") {
            depth -= 1;
        } else {
            let name: String = tag[1..]
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric())
                .collect();
            if depth == 0 {
                let attr = |a: &str| -> u32 {
                    let k = format!("{a}=\"");
                    let i = tag
                        .find(&k)
                        .unwrap_or_else(|| panic!("{a} missing on {tag}"))
                        + k.len();
                    tag[i..i + tag[i..].find('"').unwrap()].parse().unwrap()
                };
                out.push((name.clone(), attr("data-src-line"), attr("data-src-end")));
            }
            let void = matches!(
                name.as_str(),
                "hr" | "img" | "br" | "input" | "source" | "wbr"
            );
            if !void {
                depth += 1;
            }
        }
        rest = &rest[end + 1..];
    }
    out
}

fn tl(v: &[(&str, u32, u32)]) -> Vec<(String, u32, u32)> {
    v.iter()
        .map(|(t, a, b)| ((*t).to_owned(), *a, *b))
        .collect()
}

#[test]
fn positions_basic_blocks() {
    let text = "# Title\n\nPara one\ncontinued\n\n---\n\n- a\n- b\n";
    assert_eq!(
        top_level(&html(text)),
        tl(&[("h1", 1, 1), ("p", 3, 4), ("hr", 6, 6), ("ul", 8, 9)])
    );
}

#[test]
fn positions_include_front_matter_offset() {
    let text = "---\ntitle: x\nlist: [1]\n---\n# H\n\npara\n";
    let out = render(text, &RenderOptions::default());
    assert_eq!(
        top_level(&out.html),
        tl(&[("details", 1, 4), ("h1", 5, 5), ("p", 7, 7)])
    );
    assert_eq!(out.headings.len(), 1, "front matter is not a heading");
    assert_eq!(out.headings[0].line, 5);
    let fm = out.front_matter.unwrap();
    assert_eq!(fm.format, FrontMatterFormat::Yaml);
    assert_eq!(fm.line_count, 4);
}

#[test]
fn positions_after_a_long_fence() {
    let mut text = String::from("```\n");
    for i in 0..200 {
        text.push_str(&format!("line {i}\n\n"));
    }
    text.push_str("```\n\nafter\n\n## H2\n");
    // Fence: lines 1..=402; "after" on 404; heading on 406.
    assert_eq!(
        top_level(&html(&text)),
        tl(&[("div", 1, 402), ("p", 404, 404), ("h2", 406, 406)])
    );
}

#[test]
fn positions_of_nested_lists_and_items() {
    let text = "- a\n  - b\n    - c\n\n      para in c\n- d\n\n1. x\n";
    let h = html(text);
    assert_eq!(top_level(&h), tl(&[("ul", 1, 6), ("ol", 8, 8)]));
    // Inner list items carry their own lines.
    assert!(
        h.contains("<li data-src-line=\"3\" data-src-end=\"5\">"),
        "{h}"
    );
    assert!(
        h.contains("<li data-src-line=\"6\" data-src-end=\"6\">"),
        "{h}"
    );
    assert!(
        h.contains("<p data-src-line=\"5\" data-src-end=\"5\">para in c</p>"),
        "{h}"
    );
}

#[test]
fn positions_of_details_spanning_blocks() {
    let text = "<details>\n<summary>S</summary>\n\ninside\n\n</details>\n\nafter\n";
    assert_eq!(
        top_level(&html(text)),
        tl(&[("details", 1, 6), ("p", 8, 8)])
    );
}

#[test]
fn footnotes_section_spans_its_definitions() {
    let text = "a[^1] b[^2]\n\n[^2]: two\n\n[^1]: one\n";
    let out = render(text, &RenderOptions::default());
    assert_eq!(top_level(&out.html), tl(&[("p", 1, 1), ("section", 3, 5)]));
    // Notes in reference order.
    let ids: Vec<_> = out
        .footnotes
        .iter()
        .map(|f| (f.id.as_str(), f.line))
        .collect();
    assert_eq!(ids, [("fn-1", 5), ("fn-2", 3)]);
}

#[test]
fn every_top_level_node_is_a_positioned_element() {
    let text = "<img src=\"a.png\">\n\n<!-- c -->\n\n<br>\ntail\n\ntext\n";
    let h = html(text);
    assert_eq!(
        top_level(&h),
        tl(&[("div", 1, 1), ("div", 5, 6), ("p", 8, 8)])
    );
    assert!(!h.contains("<!--"), "{h}");
}

#[test]
fn heading_ids_deduplicated() {
    let out = render("# A\n## A\n### A\n# A-1\n", &RenderOptions::default());
    let ids: Vec<_> = out.headings.iter().map(|h| h.id.as_str()).collect();
    assert_eq!(ids, ["a", "a-1", "a-2", "a-1-1"]);
    for id in ids {
        assert!(out.html.contains(&format!("id=\"{id}\"")), "{id}");
    }
    assert_eq!(out.headings[1].level, 2);
    assert_eq!(out.headings[1].text, "A");
}

#[test]
fn sanitizer_removes_dangerous_content() {
    let text = concat!(
        "<script>alert(1)</script>\n\n",
        "<img src=\"x.png\" onerror=\"alert(2)\">\n\n",
        "<iframe src=\"https://example.com\"></iframe>\n\n",
        "<object data=\"x\"></object><embed src=\"y\">\n\n",
        "[a](javascript:alert(3))\n\n",
        "<a href=\"javascript:alert(4)\" onclick=\"alert(5)\">b</a>\n\n",
        "<div data-src-line=\"999\" style=\"position:fixed\">c</div>\n",
    );
    let h = html(text);
    for bad in [
        "<script",
        "alert(1)",
        "onerror",
        "<iframe",
        "<object",
        "<embed",
        "javascript:",
        "onclick",
        "999",
        "position",
    ] {
        assert!(!h.contains(bad), "{bad:?} in {h}");
    }
    assert!(h.contains("<img src=\"x.png\""), "{h}");
}

#[test]
fn sanitizer_keeps_wanted_content() {
    let text = "<details open>\n<summary>S</summary>\n\n![i](a.png)\n\n</details>\n\n- [x] t\n\n| a |\n|:-:|\n| b |\n";
    let h = html(text);
    for good in [
        "<details open=\"\"",
        "<summary>S</summary>",
        "<img src=\"a.png\" alt=\"i\">",
        "<li class=\"task-list-item\" data-src-line=\"8\" data-src-end=\"8\"><input type=\"checkbox\" class=\"task-list-item-checkbox\" checked=\"\" disabled=\"\">",
        "<ul class=\"contains-task-list\"",
        "data-src-line=",
        "align=\"center\"",
    ] {
        assert!(h.contains(good), "{good:?} missing in {h}");
    }
}

/// The top-level element of each feature is the final wrapper (step 10): the
/// preview's JS never replaces one.
#[test]
fn top_level_wrappers_are_final() {
    let text = concat!(
        "---\ntitle: T\n---\n",          // 1-3
        "# H\n\n",                       // 4
        "```rust\nfn x() {}\n```\n\n",   // 6-8
        "```mermaid\ngraph TD\n```\n\n", // 10-12
        "```math\nx\n```\n\n",           // 14-16
        "$$\na\n\nb\n$$\n\n",            // 18-22
        "| a |\n|---|\n| `x/y` |\n\n",   // 24-26
        "> [!NOTE]\n> n\n",              // 28-29
    );
    let h = html(text);
    assert_eq!(
        top_level(&h),
        tl(&[
            ("details", 1, 3),
            ("h1", 4, 4),
            ("div", 6, 8),
            ("div", 10, 12),
            ("div", 14, 16),
            ("div", 18, 22),
            ("div", 24, 26),
            ("div", 28, 29),
        ])
    );
    for want in [
        "<details class=\"front-matter\" data-src-line=\"1\" data-src-end=\"3\"><summary>T</summary>",
        "<h1 id=\"h\" data-src-line=\"4\" data-src-end=\"4\"><a class=\"hlink\" href=\"#h\" aria-label=\"Link to this section\" rel=\"noopener noreferrer\">#</a>H</h1>",
        "<div class=\"code\" data-lines=\"1\" data-src-line=\"6\" data-src-end=\"8\"><pre><code class=\"language-rust\" data-lang=\"rust\">fn x() {}\n</code></pre></div>",
        "<div class=\"mermaid\" data-src-line=\"10\" data-src-end=\"12\"><pre class=\"mermaid-src\">graph TD\n</pre></div>",
        "<div class=\"math\" data-math=\"display\" data-src-line=\"14\" data-src-end=\"16\">x\n</div>",
        "<div class=\"math\" data-math=\"display\" data-src-line=\"18\" data-src-end=\"22\">a\n\nb\n</div>",
        "<div class=\"table\" data-src-line=\"24\" data-src-end=\"26\"><div class=\"table-wrap\"><table>",
        "<td data-src-line=\"26\" data-src-end=\"26\" class=\"nowrap\"><code>x/<wbr>y</code></td>",
    ] {
        assert!(h.contains(want), "{want:?} missing in {h}");
    }
}

#[test]
fn nested_wrappers_keep_inner_positions() {
    let text = "- item\n\n  ```sh\n  ls\n  ```\n\n  | a |\n  |---|\n  | b |\n";
    let h = html(text);
    assert_eq!(top_level(&h), tl(&[("ul", 1, 9)]));
    assert!(
        h.contains("<div class=\"code\" data-lines=\"1\" data-src-line=\"3\" data-src-end=\"5\">"),
        "{h}"
    );
    assert!(
        h.contains("<div class=\"table\" data-src-line=\"7\" data-src-end=\"9\">"),
        "{h}"
    );
}

#[test]
fn table_column_classes_from_longest_cell() {
    let long = "w".repeat(81);
    let mid = "m".repeat(21);
    let text = format!("| s | {mid} | p |\n|---|---|---|\n| x | y | {long} |\n");
    let h = html(&text);
    assert!(
        h.contains("<th data-src-line=\"1\" data-src-end=\"1\" class=\"nowrap\">s</th>"),
        "{h}"
    );
    assert!(h.contains("class=\"mid\">m"), "{h}");
    assert!(h.contains("class=\"prose\">p</th>"), "{h}");
    // Only the short column's body cells get a class.
    assert!(
        h.contains("<td data-src-line=\"3\" data-src-end=\"3\" class=\"nowrap\">x</td>"),
        "{h}"
    );
    assert!(
        h.contains("<td data-src-line=\"3\" data-src-end=\"3\">y</td>"),
        "{h}"
    );
}

#[test]
fn code_rulers_from_longest_line() {
    let h81 = html(&format!("```\n{}\n```\n", "a".repeat(81)));
    assert!(
        h81.contains("<div class=\"code r80\" data-lines=\"1\""),
        "{h81}"
    );
    let h121 = html(&format!("```\nx\n{}\n```\n", "a".repeat(121)));
    assert!(
        h121.contains("<div class=\"code r80 r120\" data-lines=\"2\""),
        "{h121}"
    );
    let h80 = html(&format!("    {}\n", "a".repeat(80)));
    assert!(
        h80.contains("<div class=\"code\" data-lines=\"1\""),
        "{h80}"
    );
    assert!(!h80.contains("language-"), "{h80}");
}

#[test]
fn inline_math_spans() {
    let h = html("a $x$ b $`y`$ c $$z$$ d\n");
    for want in [
        "<span class=\"math\" data-math=\"inline\">x</span>",
        "<span class=\"math\" data-math=\"inline\">y</span>",
        "<span class=\"math\" data-math=\"display\">z</span>",
    ] {
        assert!(h.contains(want), "{want:?} missing in {h}");
    }
}

#[test]
fn emoji_heading_slugs() {
    let out = render(
        "# :tada: Heading\n## Emoji :tada: heading\n## :tada: Heading\n",
        &RenderOptions::default(),
    );
    let ids: Vec<_> = out.headings.iter().map(|h| h.id.as_str()).collect();
    assert_eq!(
        ids,
        ["tada-heading", "emoji-tada-heading", "tada-heading-1"]
    );
    assert_eq!(out.headings[0].text, "🎉 Heading");
}

#[test]
fn raw_inputs_become_disabled_checkboxes() {
    let h = html("<input type=\"text\" value=\"x\">\n");
    assert!(h.contains("<input type=\"checkbox\" disabled=\"\">"), "{h}");
}

#[test]
fn empty_and_whitespace_documents() {
    assert_eq!(html(""), "");
    assert_eq!(html("\n\n  \n").trim(), "");
}

mod props {
    use super::*;
    use proptest::prelude::*;

    /// Markdown-ish text: block markers, inline markup, raw HTML fragments.
    fn markdownish() -> impl Strategy<Value = String> {
        let piece = prop_oneof![
            Just("\n".to_owned()),
            Just("\n\n".to_owned()),
            Just("# ".to_owned()),
            Just("- ".to_owned()),
            Just("1. ".to_owned()),
            Just("> ".to_owned()),
            Just("> [!NOTE]\n".to_owned()),
            Just("```\n".to_owned()),
            Just("---\n".to_owned()),
            Just("+++\n".to_owned()),
            Just("| a | b |\n|---|---|\n".to_owned()),
            Just("[^1]".to_owned()),
            Just("[^1]: note\n".to_owned()),
            Just("$x$".to_owned()),
            Just("<details>\n".to_owned()),
            Just("</details>\n".to_owned()),
            Just("<div>".to_owned()),
            Just("</div>".to_owned()),
            Just("<!-- c -->".to_owned()),
            Just("<!--pome:5-3-->".to_owned()),
            Just("<img src=x>".to_owned()),
            Just("<textarea>".to_owned()),
            Just("*".to_owned()),
            Just("`".to_owned()),
            "[a-z ]{1,8}",
        ];
        prop::collection::vec(piece, 0..40).prop_map(|v| v.concat())
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(512))]

        #[test]
        fn top_level_is_always_positioned(text in markdownish()) {
            let out = render(&text, &RenderOptions::default());
            let lines = u32::try_from(text.lines().count().max(1)).unwrap();
            for (tag, line, end) in top_level(&out.html) {
                prop_assert!(line >= 1 && line <= end, "{tag} {line}-{end}");
                prop_assert!(end <= lines + 1, "{tag} {line}-{end} > {lines}");
            }
        }

        #[test]
        fn blocks_reproduce_the_html(text in markdownish()) {
            let out = render(&text, &RenderOptions::default());
            if let Err(e) = check_blocks(&out) {
                prop_assert!(false, "{e}");
            }
        }

        #[test]
        fn keys_survive_prepended_blank_lines(text in markdownish()) {
            prop_assume!(!text.starts_with("---") && !text.starts_with("+++"));
            // An unclosed `<textarea>` swallows the rest of the document as
            // text, comrak's `data-sourcepos` included: the visible content
            // then really depends on line numbers.
            prop_assume!(!text.contains("<textarea>"));
            let a = render(&text, &RenderOptions::default());
            let b = render(&format!("\n\n{text}"), &RenderOptions::default());
            let ka: Vec<_> = a.blocks.iter().map(|b| &b.key).collect();
            let kb: Vec<_> = b.blocks.iter().map(|b| &b.key).collect();
            prop_assert_eq!(ka, kb);
        }
    }
}
