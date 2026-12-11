# Block boundary edge cases

A paragraph with a
lazy continuation line.

> A quote with
lazy continuation.
> and a third line

- item one
continued lazily
- item two

  second paragraph of item two

- item three
1. ordered right after a bullet list
2. second

Setext heading
--------------

Text
---

| a | b |
|---|---|
| 1 | 2 |
lazy row after a table

<div>
block HTML type 6
</div>

<!-- a comment
on two lines -->

<custom-tag>
type 7 block
</custom-tag>

<pre>
type 1 block

with a blank line
</pre>

    indented code
    second line

- list
      indented code inside the list

$$
x^2
$$

Text then
$$
y^2
$$

- item with math
  $$
  z^2
  $$

```
unclosed fence at the end is closed by the document end
```

Final paragraph.
