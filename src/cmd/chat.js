// Copyright (C) 2026 Ivan Gaydardzhiev
// Licensed under the GPL-3.0-only
// SPDX-License-Identifier: GPL-3.0-only

(function () {
'use strict';
const P9 = window.P9, K = P9.K, E = P9.E, err = P9.err, S = P9.S;
const cmd = P9.cmd;
const usage = () => Object.assign(new P9.P9Error('usage'), { usage: '' });
const MAX = 1 << 20;

cmd('chatfs', '[-m mountpoint] [-S srvname]', async function (p) {
  const { f, args } = P9.arg(p, 'm:S:');
  if (args.length) throw usage();
  let log = P9.EMPTY, base = 0;
  const waiters = [];
  const wake = () => { for (const w of waiters.splice(0)) w(); };
  const tree = S.dir({
    chat: S.file({
      mode: P9.DMAPPEND | 0o666, qtype: P9.QTAPPEND,
      length: () => base + log.length,
      read: async (f, off, n, signal) => {
        while (off >= base + log.length) {
          await new Promise((res, rej) => {
            const ab = () => rej(err(E.intr));
            if (signal) { if (signal.aborted) return ab(); signal.addEventListener('abort', ab, { once: true }); }
            waiters.push(() => { if (signal) signal.removeEventListener('abort', ab); res(); });
          });
        }
        if (off < base) off = base;
        return log.subarray(off - base, off - base + n);
      },
      write: (f, off, d) => {
        if (d.length > 4096) throw err('chat: a line of at most 4096 bytes');
        let s = P9.str(d).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '');
        if (!s.endsWith('\n')) s += '\n';
        let nl = P9.concat([log, P9.utf8(s)]);
        if (nl.length > MAX) { const cut = nl.length - MAX; base += cut; nl = nl.slice(cut); }
        log = nl;
        wake();
        return d.length;
      },
    }),
  });
  const srv = new P9.Synth('chatfs', 'M', tree);
  await P9.postmountsrv(p, srv, f.S || 'chat', f.m || '/mnt/chat', P9.MREPL, 'chatfs');
  return '';
}, `
NAME
     chatfs, chat - a chat that is a file server

SYNOPSIS
     chatfs [ -m mountpoint ] [ -S srvname ]
     chat [ nick ]

DESCRIPTION
     Chatfs serves one file, chat, at /mnt/chat (posting
     /srv/chat). Each write appends a line to it; a read at the
     end of the file waits until someone writes. That is the
     whole chat system: to share it, export it.

     Chat, an rc script, prints the conversation as it arrives
     and appends each line typed, as nick: line (default $user).
     ^D or an empty line leaves.

     The file keeps its last megabyte; control characters are
     dropped from what is written.

EXAMPLES
     In one tab:
          chatfs
          exportfs -a tab!*!chat /mnt/chat
          chat alice
     In another:
          srv tab!A!chat chat /mnt/chat
          chat bob

SEE ALSO
     exportfs(4), srv(4)
`);
P9.file('/rc/bin/chat', `#!/bin/rc
# chat: print the conversation as it arrives; append what is typed
rfork e
nick=$user
if(! ~ $#* 0) nick=$1
if(! test -f /mnt/chat/chat){
	echo chat: no /mnt/chat/chat: run chatfs, or srv one from another tab >[1=2]
	exit nochat
}
cat /mnt/chat/chat &
reader=$apid
while(){
	line=\`{read}
	if(~ $#line 0){
		echo kill >/proc/$reader/ctl
		exit
	}
	echo $nick: $line >>/mnt/chat/chat
}
`, 0o555);
P9.man['1/chat'] = P9.man['1/chatfs'];
})();
