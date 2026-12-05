// The four views by their keys (`Mod+1`…`Mod+4`, physical digits): Editor,
// Split, Preview, Zen and back. EDITOR_SPEC §6.
export default async function views(t) {
  const f = t.file('views.md', '# Views\n\nSome text.\n');
  await t.open([f]);
  const steps = [
    [2, /^view · editor · editor$/],
    [4, /^view · preview · preview$/],
    [3, /^view · split · (editor \+ preview|preview \+ editor)$/],
    [1, /^view · zen · editor$/],
    [1, /^view · split · /], // Zen again: back to the view it came from
  ];
  for (const [digit, pattern] of steps) {
    const from = t.mark();
    t.keyCode(t.KEY.digit[digit], ['command']);
    await t.waitLog(from, pattern, 3000).catch(() => {
      const got = t.logLines(from).filter((l) => l.what.startsWith('view'));
      throw new Error(
        `Cmd+${digit}: expected ${pattern}, got ${JSON.stringify(got.map((l) => l.what))}`,
      );
    });
    await t.sleep(250);
  }
}
