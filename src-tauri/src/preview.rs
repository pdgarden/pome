//! Live preview rendering (EDITOR_SPEC §8, §8.1): `pome-render` runs on one
//! dedicated thread, never on the main thread. Requests carry a stream (one
//! per window and document: each tab's preview, step 22) and a generation
//! number; a request that is older than one of its stream already started,
//! or that is still queued when a newer one of its stream arrives, is
//! answered `Superseded` without being rendered. The result goes back as raw bytes (§8.1 step 6).

use serde::Serialize;
use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::mpsc;
use std::time::Instant;
use tokio::sync::oneshot;

/// What a render request ends with.
#[derive(Debug, PartialEq, Eq)]
pub enum Outcome {
    /// JSON bytes of [`Payload`].
    Done(Vec<u8>),
    /// A newer request was received first; nothing was rendered.
    Superseded,
    /// The renderer panicked (message). The frontend keeps the last good render.
    Failed(String),
}

struct Job {
    stream: String,
    text: String,
    generation: u64,
    reply: oneshot::Sender<Outcome>,
}

type RenderFn = dyn Fn(&str) -> Vec<u8> + Send;

/// Handle to the render thread (Tauri state, one per app).
pub struct RenderService {
    tx: mpsc::Sender<Job>,
}

impl RenderService {
    /// Starts the thread with `render(text) → bytes`.
    pub fn spawn(render: Box<RenderFn>) -> Self {
        let (tx, rx) = mpsc::channel::<Job>();
        std::thread::Builder::new()
            .name("pome-render".into())
            .spawn(move || worker(&rx, &*render))
            .expect("can't start the render thread");
        Self { tx }
    }

    /// The production service: `pome-render` + JSON serialization.
    pub fn markdown() -> Self {
        Self::spawn(Box::new(render_markdown))
    }

    pub async fn render(&self, stream: String, text: String, generation: u64) -> Outcome {
        let (reply, rx) = oneshot::channel();
        if self
            .tx
            .send(Job {
                stream,
                text,
                generation,
                reply,
            })
            .is_err()
        {
            return Outcome::Failed("render thread stopped".into());
        }
        rx.await
            .unwrap_or_else(|_| Outcome::Failed("render thread stopped".into()))
    }
}

fn worker(rx: &mpsc::Receiver<Job>, render: &RenderFn) {
    let mut last_started: HashMap<String, u64> = HashMap::new();
    let mut queue: Vec<Job> = Vec::new();
    loop {
        if queue.is_empty() {
            match rx.recv() {
                Ok(job) => queue.push(job),
                Err(_) => return,
            }
        }
        while let Ok(next) = rx.try_recv() {
            queue.push(next);
        }
        // Keep only the newest queued request of each stream (document).
        let mut newest: Vec<Job> = Vec::with_capacity(queue.len());
        for job in queue.drain(..) {
            match newest.iter().position(|j| j.stream == job.stream) {
                Some(i) => {
                    let older = if job.generation >= newest[i].generation {
                        std::mem::replace(&mut newest[i], job)
                    } else {
                        job
                    };
                    let _ = older.reply.send(Outcome::Superseded);
                }
                None => newest.push(job),
            }
        }
        queue = newest;
        let job = queue.remove(0);
        let last = last_started.entry(job.stream.clone()).or_insert(0);
        if job.generation <= *last {
            let _ = job.reply.send(Outcome::Superseded);
            continue;
        }
        *last = job.generation;
        let outcome = match catch_unwind(AssertUnwindSafe(|| render(&job.text))) {
            Ok(bytes) => Outcome::Done(bytes),
            Err(panic) => Outcome::Failed(panic_message(&*panic)),
        };
        // The frontend may be gone (window closed): nothing to do then.
        let _ = job.reply.send(outcome);
    }
}

fn panic_message(panic: &(dyn std::any::Any + Send)) -> String {
    panic
        .downcast_ref::<&str>()
        .map(|s| (*s).to_owned())
        .or_else(|| panic.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "renderer panicked".into())
}

/// Response body: the render as a list of keyed top-level blocks (the
/// frontend diffs them against its DOM, §8, and parses only the new ones),
/// plus its duration for the timings log (step 05). The whole `html` is not
/// sent: the blocks are the same content.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Payload<'a> {
    render_ms: f64,
    blocks: &'a [pome_render::Block],
    headings: &'a [pome_render::Heading],
    footnotes: &'a [pome_render::Footnote],
    front_matter: &'a Option<pome_render::FrontMatter>,
}

fn render_markdown(text: &str) -> Vec<u8> {
    let start = Instant::now();
    let rendered = pome_render::render(text, &pome_render::RenderOptions::default());
    let render_ms = start.elapsed().as_secs_f64() * 1000.0;
    serde_json::to_vec(&Payload {
        render_ms,
        blocks: &rendered.blocks,
        headings: &rendered.headings,
        footnotes: &rendered.footnotes,
        front_matter: &rendered.front_matter,
    })
    .expect("render result is always serializable")
}

/// Renders the whole document. Empty response = superseded by a newer request;
/// error = the renderer failed (the frontend keeps the last good render).
#[tauri::command]
pub async fn render_preview(
    window: tauri::WebviewWindow,
    service: tauri::State<'_, RenderService>,
    doc: String,
    text: String,
    generation: u64,
) -> Result<tauri::ipc::Response, String> {
    let stream = format!("{}/{doc}", window.label());
    match service.render(stream, text, generation).await {
        Outcome::Done(bytes) => Ok(tauri::ipc::Response::new(bytes)),
        Outcome::Superseded => Ok(tauri::ipc::Response::new(Vec::new())),
        Outcome::Failed(message) => Err(message),
    }
}

/// The document's headings with their ids (EDITOR_SPEC §5.6 follow `#anchor`
/// from the source): the renderer's own slugs, even when the preview never
/// rendered (Editor view). Off the main thread, outside the render queue.
#[tauri::command]
pub async fn document_headings(text: String) -> Vec<pome_render::Heading> {
    pome_render::render(&text, &pome_render::RenderOptions::default()).headings
}

/// Emoji of shortcode names (`["tada", "nope"]` → `["🎉", null]`), for
/// the Rich view's `:tada:` (RICH_SPEC §4): the render's own table.
#[tauri::command]
pub fn emoji_shortcodes(names: Vec<String>) -> Vec<Option<&'static str>> {
    names.iter().map(|n| pome_render::emoji(n)).collect()
}

/// Every `(shortcode, emoji)` of the render's table, for the editor's emoji
/// popup (EDITOR_SPEC §5.3): fetched once per window, on its first use.
#[tauri::command]
pub fn emoji_list() -> Vec<(&'static str, &'static str)> {
    pome_render::emoji_list().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn emoji_list_matches_the_render_table() {
        let list = emoji_list();
        assert!(list.len() > 1500, "{}", list.len());
        let tada = list.iter().find(|(n, _)| *n == "tada").expect("tada");
        assert_eq!(Some(tada.1), emoji_shortcodes(vec!["tada".into()])[0]);
        for name in ["+1", "thumbsup", "smile"] {
            assert!(list.iter().any(|(n, _)| *n == name), "{name}");
        }
        assert!(list.iter().all(|(n, e)| pome_render::emoji(n) == Some(*e)));
    }

    fn block_on<F: Future>(f: F) -> F::Output {
        tauri::async_runtime::block_on(f)
    }

    /// A renderer that echoes the text, slowly for texts starting with "slow".
    fn echo_service() -> RenderService {
        RenderService::spawn(Box::new(|text: &str| {
            if text.starts_with("slow") {
                std::thread::sleep(Duration::from_millis(200));
            }
            if text == "panic" {
                panic!("boom");
            }
            text.as_bytes().to_vec()
        }))
    }

    #[test]
    fn renders_the_text() {
        let s = echo_service();
        assert_eq!(
            block_on(s.render("t".into(), "a".into(), 1)),
            Outcome::Done(b"a".to_vec())
        );
    }

    #[test]
    fn queued_requests_are_superseded_by_newer_ones() {
        let s = echo_service();
        block_on(async {
            // 1 is slow and alone in the queue; 2, 3 and 4 queue up behind it.
            let r1 = s.render("t".into(), "slow 1".into(), 1);
            let rest = async {
                std::thread::sleep(Duration::from_millis(50));
                tokio::join!(
                    s.render("t".into(), "2".into(), 2),
                    s.render("t".into(), "3".into(), 3),
                    s.render("t".into(), "4".into(), 4),
                    // Another document's preview: not superseded by them.
                    s.render("u".into(), "u1".into(), 1),
                )
            };
            let (o1, (o2, o3, o4, u1)) = tokio::join!(r1, rest);
            assert_eq!(o1, Outcome::Done(b"slow 1".to_vec()));
            assert_eq!(o2, Outcome::Superseded);
            assert_eq!(o3, Outcome::Superseded);
            assert_eq!(o4, Outcome::Done(b"4".to_vec()));
            assert_eq!(u1, Outcome::Done(b"u1".to_vec()));
        });
    }

    #[test]
    fn an_older_generation_never_renders_after_a_newer_one() {
        let s = echo_service();
        block_on(async {
            let r = |g: u64| s.render("t".into(), g.to_string(), g);
            assert_eq!(r(5).await, Outcome::Done(b"5".to_vec()));
            // Arrives late (IPC reordering): dropped.
            assert_eq!(r(3).await, Outcome::Superseded);
            // Generations are per stream.
            assert_eq!(
                s.render("u".into(), "1".into(), 1).await,
                Outcome::Done(b"1".to_vec())
            );
        });
    }

    #[test]
    fn a_panic_is_caught_and_the_thread_survives() {
        let s = echo_service();
        block_on(async {
            assert_eq!(
                s.render("t".into(), "panic".into(), 1).await,
                Outcome::Failed("boom".into())
            );
            assert_eq!(
                s.render("t".into(), "ok".into(), 2).await,
                Outcome::Done(b"ok".to_vec())
            );
        });
    }

    #[test]
    fn payload_is_the_render_plus_timing() {
        let v: serde_json::Value = serde_json::from_slice(&render_markdown("# a\n")).unwrap();
        assert!(v["renderMs"].as_f64().unwrap() >= 0.0);
        assert!(v.get("html").is_none());
        let block = &v["blocks"][0];
        assert!(block["html"].as_str().unwrap().starts_with("<h1"));
        assert_eq!(block["line"], 1);
        assert_eq!(block["end"], 1);
        assert_eq!(block["key"].as_str().unwrap().len(), 16);
        assert!(v["headings"].is_array());
        assert!(v.get("frontMatter").is_some());
    }
}
