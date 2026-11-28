// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

#set page(paper: "a4", margin: 2.2cm)
#set text(font: "New Computer Modern", size: 10.5pt)
#set par(justify: true)
#show raw: set text(size: 9pt)

#align(center)[
  #text(size: 15pt, weight: "bold")[The Network a Page Is Allowed]
  #v(0.3em)
  _phase 7: /net in a browser tab_
]

= What a browser permits

A page cannot open a socket. It can make HTTP requests with `fetch`,
subject to the server's consent (CORS) and to the rule that an https
page uses only https; it can open WebSockets; and later, with help,
WebRTC data channels. Plan 9 puts the network in `/net` as directories
of conversations driven by text written to `ctl` files. The `#I` device
keeps that shape for what the browser offers, and for the rest it
keeps the names and refuses.

= Conversations

Opening `/net/web/clone` creates a conversation `n` and opens its
`ctl`; reading `ctl` gives `n`. The request is written to `ctl` as text:
a request line, then header lines.

#raw(block: true, "{ n=`{read}
  echo GET https://example.com/ >/net/web/$n/ctl
  cat /net/web/$n/data
} <>/net/web/clone")

Anything written to `data` before it is read is the request body; the
first read of `data` or `response` sends the request, and `data` then
streams the body from the response's reader, so a large body is never
held whole. `status`, `response`, `request`, `remote` and `local` are
text. A conversation lives while any of its files is open: when a
program exits or is killed, its descriptors close, the last close
hangs up, the fetch is aborted, and the directory disappears.

`/net/ws` works the same way with `connect wss://...` on `ctl`. A write
on `data` is one message; a read returns one message, or the part of it
that fits, and end of file once the socket closes.

`/net/cs` translates dial strings (`web!url`, `https!host!port`,
`ws!url`, `tcp!host!port`) into a clone file and an argument. `dial` in
the C-library sense is twenty lines over `cs`, `clone`, `ctl` and
`data`, and the programs `hget`, `dial` and `httpfs` use nothing else,
so they would work unchanged on a `/net` imported from another tab.

= Honest failures

`/net/tcp` and `/net/udp` exist, so programs and people find them, and
opening their clone files fails with _cannot dial: browser does not
allow raw tcp_. There is no bridge, hidden or optional.

When `fetch` fails the browser says only that it failed: a server that
refuses other origins and a network that is down look the same to the
page. The error says exactly that, rather than guessing. An https page
asking for http or ws is refused before the browser is asked, with the
reason. Headers the browser owns (Host, Cookie, Origin and others) are
refused when written, instead of being dropped without a word.
Responses show the headers the server exposes, and the manual says why
the others are missing.

= Privacy

Nothing is sent until a program writes a request to a `ctl` file, and
requests go without the browser's cookies (`credentials: 'omit'`). Each
request leaves a line in `/dev/kmesg`. The test harness makes every
request it does not answer itself a test failure, so the suite proves
that booting, using the shell and the editor send nothing.

= A JSON API as a directory

`httpfs url` reads one JSON document through `/net/web` and serves it
as a read-only tree: objects are directories of keys, arrays are
directories numbered from 0, and other values are files holding the
value. `grep -r` and `cat` then work on an API. Keys are made into safe
file names (a slash becomes U+2215, `.` and `..` are prefixed), and
deep documents stop being directories after 64 levels. The server is
the same declarative `Synth` the kernel devices use.

= Testing without a network

Every test answers its own requests with Playwright routes, and mocks
WebSockets with `route_web_socket`. Two findings: Playwright adds an
`Access-Control-Allow-Origin` header to responses it fulfils, so the
CORS refusal is tested against the suite's own local http server, which
is another origin; and Chromium logs every HTTP error status of a fetch
to the console, which the harness had treated as a page error.

= Not done

No DNS over HTTPS, no `/net/ndb`, and no WebRTC; the last belongs to
the next phase, where it carries 9P between browsers. `httpfs` reads
its document once and does not map further URLs to paths.
