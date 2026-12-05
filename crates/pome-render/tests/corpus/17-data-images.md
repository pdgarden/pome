# Data URLs

Inline PNG: ![dot](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==)

JPEG: ![j](data:image/jpeg;base64,/9j/4AAQ)

SVG is refused: ![s](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)

Link is refused: [l](data:image/png;base64,iVBORw0KGgo=)

HTML is refused: [h](data:text/html,<script>alert(1)</script>)

<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="raw gif">

<img src="data:text/html;base64,PHNjcmlwdD4=" alt="raw html">
