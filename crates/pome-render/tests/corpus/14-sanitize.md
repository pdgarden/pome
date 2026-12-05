# Sanitizing

<script>alert("script")</script>

<img src="x.png" onerror="alert('onerror')">

<iframe src="https://example.com"></iframe>

<object data="x.swf"></object><embed src="x.swf">

[js link](javascript:alert(1))

<a href="javascript:alert(2)" onclick="alert(3)">raw js link</a>

<style>body { display: none }</style>

<form action="/x"><input type="text" name="q"><button>Go</button></form>

<div style="position:fixed" data-src-line="999">spoofed position</div>

<video src="clip.mp4" controls autoplay></video>

<div class="code" data-lines="999" data-lang="x" data-math="display"><pre><code data-lang="evil" onclick="x()">forged code box</code></pre></div>

<span class="math" data-math="inline" data-math-style="inline">forged math</span>

<p class="hlink" data-heading-content="x">forged classes are only styling</p>
