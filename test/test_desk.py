# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 11: overlapping windows (rio -w): separate shells, rio's menu by
mouse, wctl, focus, and screenshots compared with a tolerance."""
from conftest import wait_until


def desk(sys):
    sys.line('rio -w')
    wait_until(lambda: sys.page.evaluate("!!document.getElementById('desk')"))
    sys.page.wait_for_timeout(100)


def wins(sys):
    return sys.page.evaluate("[...P9.W.wins.values()].filter(w => w.box).map(w => ({id: w.id, rect: w.rect, hidden: !!w.hidden, cur: w === P9.W.cur}))")


def text(sys, id):
    return sys.page.evaluate('id => P9.W.wins.get(id).text()', id)


def rmenu(sys, x, y, item):
    sys.page.mouse.click(x, y, button='right')
    sys.page.wait_for_selector('#rmenu')
    sys.page.click('#rmenu div:text-is("%s")' % item)


def new(sys, x0, y0, x1, y1):
    rmenu(sys, 900, 600, 'New')
    sys.page.mouse.move(x0, y0)
    sys.page.mouse.down(button='right')
    sys.page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2)
    sys.page.mouse.move(x1, y1)
    sys.page.mouse.up(button='right')


def wait_prompt(sys, id):
    wait_until(lambda: text(sys, id).rstrip().endswith('%'), timeout=8)


def type_in(sys, id, line):
    sys.page.evaluate('id => P9.W.wins.get(id).el.UI.focus()', id)
    sys.page.keyboard.type(line)
    sys.page.keyboard.press('Enter')


def test_windows_with_their_own_shells(sys):
    desk(sys)
    assert [w['id'] for w in wins(sys)] == [1]
    new(sys, 520, 300, 960, 640)
    wait_until(lambda: len(wins(sys)) == 2)
    w2 = wins(sys)[1]
    wait_prompt(sys, w2['id'])
    assert w2['cur'] and abs(w2['rect'][2] - w2['rect'][0] - 440) < 30, w2
    sys.page.keyboard.type('cd /tmp; echo two $pid')
    sys.page.keyboard.press('Enter')
    wait_until(lambda: '\ntwo ' in text(sys, w2['id']))
    assert '\ntwo ' not in text(sys, 1)
    sys.page.mouse.click(100, 100)
    wait_until(lambda: wins(sys)[0]['cur'])
    sys.page.keyboard.type('pwd')
    sys.page.keyboard.press('Enter')
    wait_until(lambda: '\n/usr/glenda\n' in text(sys, 1))
    type_in(sys, w2['id'], "bind /tmp /n; echo bound")
    wait_until(lambda: '\nbound\n' in text(sys, w2['id']))
    assert '/n/dump' in sys.out('ls -d /n/dump')
    sys.page.keyboard.press('Alt+`')
    wait_until(lambda: wins(sys)[1]['cur'])


def test_menu_move_resize_hide_delete(sys):
    desk(sys)
    new(sys, 500, 320, 900, 600)
    wait_until(lambda: len(wins(sys)) == 2)
    wid = wins(sys)[1]['id']
    wait_prompt(sys, wid)
    r0 = wins(sys)[1]['rect']
    rmenu(sys, 950, 680, 'Move')
    sys.page.mouse.move(600, 400)
    sys.page.mouse.down()
    sys.page.mouse.move(500, 350)
    sys.page.mouse.up()
    r1 = wins(sys)[1]['rect']
    assert r1[2] - r1[0] == r0[2] - r0[0] and r1[0] < r0[0], (r0, r1)
    rmenu(sys, 950, 680, 'Resize')
    sys.page.mouse.click(r1[0] + 50, r1[1] + 50)
    sys.page.mouse.move(300, 300)
    sys.page.mouse.down(button='right')
    sys.page.mouse.move(500, 500)
    sys.page.mouse.up(button='right')
    r2 = wins(sys)[1]['rect']
    assert 180 < r2[2] - r2[0] < 220 and 180 < r2[3] - r2[1] < 220, r2
    rmenu(sys, 950, 680, 'Hide')
    sys.page.mouse.click(r2[0] + 30, r2[1] + 30)
    assert wins(sys)[1]['hidden']
    rmenu(sys, 950, 680, '%d rc' % wid)
    assert not wins(sys)[1]['hidden']
    rmenu(sys, 950, 680, 'Delete')
    sys.page.mouse.click(r2[0] + 30, r2[1] + 30)
    wait_until(lambda: len(wins(sys)) == 1)
    wait_until(lambda: sys.page.evaluate('id => P9.W.wins.get(id).el === null', wid))


def test_wctl(sys):
    assert 'needs window mode' in sys.run('echo move -minx 10 >/dev/wctl')['err']
    desk(sys)
    sys.page.evaluate("P9.W.newdeskwin([400, 300, 800, 600])")
    wait_until(lambda: len(wins(sys)) == 2)
    wid = wins(sys)[1]['id']
    wait_prompt(sys, wid)
    type_in(sys, wid, 'echo resize -r 10 20 410 320 >/dev/wctl; cat /dev/wctl')
    wait_until(lambda: '410' in text(sys, wid).split('cat /dev/wctl')[-1])
    assert wins(sys)[1]['rect'] == [10, 20, 410, 320]
    line = text(sys, wid).split('cat /dev/wctl\n')[-1].split()
    assert line[:6] == ['10', '20', '410', '320', 'current', 'visible'], line
    type_in(sys, wid, 'echo move -minx 100 -miny 50 >/dev/wctl')
    wait_until(lambda: wins(sys)[1]['rect'] == [100, 50, 500, 350])
    type_in(sys, wid, 'echo hide >/dev/wctl')
    wait_until(lambda: wins(sys)[1]['hidden'])
    sys.out('echo unhide >/mnt/wsys/%d/wctl' % wid)
    assert not wins(sys)[1]['hidden']
    assert str(wid) in sys.out('ls /mnt/wsys')


SHOT = '''async ([a, b, box]) => {
  const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + src; });
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  const c = document.createElement('canvas'); c.width = box[2]; c.height = box[3];
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(ia, box[0], box[1], box[2], box[3], 0, 0, box[2], box[3]); const da = g.getImageData(0, 0, box[2], box[3]).data;
  g.clearRect(0, 0, box[2], box[3]);
  g.drawImage(ib, box[4], box[5], box[2], box[3], 0, 0, box[2], box[3]); const db = g.getImageData(0, 0, box[2], box[3]).data;
  let diff = 0; for (let i = 0; i < da.length; i += 4) diff += Math.abs(da[i] - db[i]) + Math.abs(da[i+1] - db[i+1]) + Math.abs(da[i+2] - db[i+2]);
  return diff / (da.length / 4) / 3;
}'''


def test_screenshots_of_a_moved_window(sys):
    """A window moved by wctl looks, pixel for pixel within a tolerance
    (the CRT grain differs from frame to frame), as it did before."""
    import base64
    desk(sys)
    sys.page.evaluate("P9.W.newdeskwin([420, 260, 820, 520])")
    wait_until(lambda: len(wins(sys)) == 2)
    wid = wins(sys)[1]['id']
    wait_prompt(sys, wid)
    type_in(sys, wid, 'echo a picture of a window')
    wait_until(lambda: '\na picture of a window\n' in text(sys, wid))
    sys.page.evaluate('() => document.activeElement.blur()')
    sys.page.wait_for_timeout(300)
    off = sys.page.evaluate("(() => { const r = document.getElementById('desk').getBoundingClientRect(); return [r.left, r.top]; })()")
    a = base64.b64encode(sys.page.screenshot()).decode()
    sys.out('echo move -minx 60 -miny 40 >/mnt/wsys/%d/wctl' % wid)
    sys.page.wait_for_timeout(300)
    b = base64.b64encode(sys.page.screenshot()).decode()
    ox, oy = int(off[0]), int(off[1])
    box = [ox + 420 + 2, oy + 260 + 2, 380, 240, ox + 60 + 2, oy + 40 + 2]
    same = sys.page.evaluate(SHOT, [a, b, box])
    assert same < 6, same
    other = sys.page.evaluate(SHOT, [a, b, box[:4] + box[:2]])
    assert other > same + 1, (same, other)


READ = r'''id => {
  // read a window's text back off the canvas: each cell matched against
  // the font's glyphs, by the pixels it lights
  const PX = P9.W.pix, F = PX.font, cv = document.getElementById('pix'), g = cv.getContext('2d');
  const w = P9.W.wins.get(id), [x0, y0, x1, y1] = w.rect, cw = F.chars[0].width, lh = F.h + 4;
  const rows = Math.max(1, Math.floor((y1 - y0 - lh - 8) / lh)), cols = Math.max(1, Math.floor((x1 - x0 - 16) / cw));
  const glyphs = [];
  for (let k = 0; k < F.n; k++) {
    const b = [];
    for (let y = 0; y < F.h; y++) for (let x = 0; x < cw; x++) b.push(F.img[y * F.w + F.chars[k].x + x] > 110 ? 1 : 0);
    glyphs.push(b);
  }
  const out = [];
  for (let r = 0; r < rows; r++) {
    const d = g.getImageData(x0 + 8, y0 + lh + 6 + r * lh, cols * cw, F.h).data;
    let line = '';
    for (let c = 0; c < cols; c++) {
      const b = [];
      for (let y = 0; y < F.h; y++) for (let x = 0; x < cw; x++) b.push(d[(y * cols * cw + c * cw + x) * 4 + 1] > 110 ? 1 : 0);
      if (!b.some(v => v)) { line += ' '; continue; }
      let best = 0, bd = 1e9;
      for (let k = 0; k < glyphs.length; k++) { let dd = 0; const G = glyphs[k]; for (let i = 0; i < b.length; i++) dd += b[i] !== G[i]; if (dd < bd) { bd = dd; best = k; } }
      line += String.fromCharCode(F.lo + best);
    }
    out.push(line.trimEnd());
  }
  return out.join('\n');
}'''


def test_pixel_rio(sys):
    sys.line('rio -p')
    wait_until(lambda: sys.page.evaluate("!!(P9.W.pix && P9.W.pix.on)"), timeout=8)
    font = sys.out('cat /lib/font/vt323/vt323.18.font').split('\n')
    assert font[1] == '0x0020 0x007e vt323.18' and len(font[0].split()) == 2, font
    sf = sys.page.evaluate("__t.call('const F = P9.parsesubfont(await p.readfile(\"/lib/font/vt323/vt323.18\")); return [F.n, F.height, F.chars.length, F.chars[F.n].x === F.w]')")
    assert sf[0] == 95 and sf[2] == 96 and sf[3], sf
    assert sys.page.evaluate("getComputedStyle(document.querySelector('.rwin')).opacity") == '0'
    sys.page.keyboard.type('echo PIXELS on a canvas')
    sys.page.keyboard.press('Enter')
    wait_until(lambda: 'PIXELS on a canvas\n' in sys.page.evaluate('P9.W.wins.get(1).text()'))
    wait_until(lambda: 'PIXELS on a canvas' in sys.page.evaluate(READ, 1).split('echo PIXELS on a canvas')[-1], timeout=5)
    seen = sys.page.evaluate(READ, 1)
    assert 'echo PIXELS on a canvas' in seen, seen
    sys.page.evaluate("P9.W.newdeskwin([500, 300, 900, 560])")
    wait_until(lambda: sys.page.evaluate("[...P9.W.wins.values()].filter(w => w.box).length") == 2)
    wid = sys.page.evaluate("[...P9.W.wins.values()].filter(w => w.box)[1].id")
    wait_until(lambda: sys.page.evaluate('id => P9.W.wins.get(id).text()', wid).rstrip().endswith('%'), timeout=8)
    sys.out('echo move -minx 40 -miny 300 >/mnt/wsys/%d/wctl' % wid)
    sys.page.keyboard.type('echo second')
    sys.page.keyboard.press('Enter')
    wait_until(lambda: '\nsecond' in sys.page.evaluate(READ, wid), timeout=5)
    f0 = sys.page.evaluate('P9.W.pix.frame')
    sys.page.wait_for_timeout(600)
    assert sys.page.evaluate('P9.W.pix.frame') - f0 <= 1
