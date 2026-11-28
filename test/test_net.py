# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Phase 7: the network as files. Every request is answered by a route in
the test, so nothing leaves the machine; the conftest fails a test that
lets any other request through."""
import json
import re

from conftest import wait_until

CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Expose-Headers': 'X-Served-By'}


def api(page, seen=None):
    """A small HTTP API at https://api.test/ that allows any origin."""
    def handle(route):
        r = route.request
        if seen is not None:
            seen.append({'method': r.method, 'url': r.url, 'headers': r.headers, 'body': r.post_data})
        path = r.url.split('https://api.test', 1)[1]
        if r.method == 'OPTIONS':
            return route.fulfill(status=204, headers=CORS)
        if path == '/hello.txt':
            return route.fulfill(status=200, body='hello, world\n', headers=dict(CORS, **{'Content-Type': 'text/plain', 'X-Served-By': 'test'}))
        if path == '/echo':
            return route.fulfill(status=200, body=(r.method + ' ' + (r.post_data or '') + '\n'), headers=CORS)
        if path == '/users.json':
            doc = {'users': [{'name': 'ken', 'id': 1}, {'name': 'rob', 'id': 2}], 'a/b': True, 'count': 2, 'note': None}
            return route.fulfill(status=200, body=json.dumps(doc), headers=dict(CORS, **{'Content-Type': 'application/json'}))
        return route.fulfill(status=404, body='no such thing\n', headers=CORS)
    page.route('https://api.test/**', handle)


def test_net_layout_and_refusals(sys):
    assert sys.out('ls -p /net').split() == ['cs', 'pm', 'rtc', 'tab', 'tcp', 'udp', 'web', 'ws']
    assert sys.out('ls -p /net/tcp').split() == ['clone', 'stats']
    for proto in ('tcp', 'udp'):
        r = sys.run('cat /net/%s/clone' % proto)
        assert 'cannot dial: browser does not allow raw ' + proto in r['err'], r
    r = sys.run('dial tcp!example.com!80')
    assert r['err'] == 'dial: cannot dial: browser does not allow raw tcp\n' and r['status'] != ''
    assert sys.run('hget gopher://x')['status'] != ''


def test_cs_translates_dial_strings(sys):
    def cs(addr):
        return sys.page.evaluate("a => __t.call('return await p.consolecmd(\"/net/cs\", ' + JSON.stringify(a) + ')')", addr)
    assert cs('web!https://example.com/x') == '/net/web/clone https://example.com/x\n'
    assert cs('https!example.com') == '/net/web/clone https://example.com/\n'
    assert cs('http!example.com!8080') == '/net/web/clone http://example.com:8080/\n'
    assert cs('ws!wss://example.com/s') == '/net/ws/clone wss://example.com/s\n'
    r = sys.run("echo 'tcp!example.com!25' >/net/cs")
    assert 'browser does not allow raw tcp' in r['err']


def test_web_conversation_by_hand(sys):
    seen = []
    api(sys.page, seen)
    out = sys.out("{ n=`{read}; echo GET https://api.test/hello.txt >/net/web/$n/ctl; "
                  "echo 'Accept: text/plain' >/net/web/$n/ctl; "
                  "cat /net/web/$n/data; cat /net/web/$n/status /net/web/$n/response /net/web/$n/request /net/web/$n/remote } <>/net/web/clone")
    lines = out.split('\n')
    assert lines[0] == 'hello, world'
    assert re.match(r'web \d+ 200', lines[1]), out
    assert 'HTTP 200' in out and 'x-served-by: test' in out
    assert 'GET https://api.test/hello.txt\nAccept: text/plain\n' in out
    assert len(seen) == 1 and seen[0]['headers'].get('accept') == 'text/plain'
    assert 'cookie' not in seen[0]['headers']
    assert sys.out('ls -p /net/web').split() == ['clone']
    assert 'net: GET https://api.test/hello.txt' in sys.out('cat /dev/kmesg')


def test_hget(sys):
    seen = []
    api(sys.page, seen)
    assert sys.out('hget https://api.test/hello.txt') == 'hello, world\n'
    r = sys.run('get https!api.test')
    assert r['out'] == 'no such thing\n' and r['status'] == 'http 404'
    r = sys.run('hget -v https://api.test/hello.txt')
    assert r['out'] == 'hello, world\n' and r['err'].startswith('HTTP 200')
    r = sys.run('hget https://api.test/nothing')
    assert r['out'] == 'no such thing\n' and r['status'] == 'http 404' and '404' in r['err']
    assert sys.out("hget -p 'a=1' https://api.test/echo") == 'POST a=1\n'
    assert sys.out("hget -m PUT -p x https://api.test/echo") == 'PUT x\n'
    assert sys.out("hget -H 'X-Token: abc' https://api.test/echo") == 'GET \n'
    assert any(s['headers'].get('x-token') == 'abc' for s in seen)
    sys.out('cd /tmp; hget -o page.txt https://api.test/hello.txt')
    assert sys.out('cat /tmp/page.txt') == 'hello, world\n'
    r = sys.run("hget -H 'Cookie: a=b' https://api.test/echo")
    assert 'set by the browser' in r['err']


def test_cors_and_mixed_content_are_explained(sys, http_url):
    r = sys.run('hget ' + http_url)
    assert 'CORS' in r['err'] and r['status'] != '', r
    st = sys.page.evaluate("__t.call('P9.testproto = \"https:\"; try { P9.cstranslate(\"web!http://example.com/\"); return \"\"; } catch (e) { return e.message; } finally { P9.testproto = null; }')")
    assert 'mixed content' in st
    sys.page.evaluate("P9.testproto = 'https:'")
    r = sys.run('hget http://example.com/')
    assert 'mixed content' in r['err']
    sys.page.evaluate('P9.testproto = null')


def test_interrupting_a_request_hangs_up(sys):
    held = []
    sys.page.route('https://slow.test/**', lambda route: held.append(route))
    sys.out('hget https://slow.test/forever >/dev/null &')
    wait_until(lambda: sys.out('true') == '' and held)
    assert sys.out('ls -p /net/web').split() == ['0', 'clone']
    assert re.match(r'web 0 requesting', sys.out('cat /net/web/0/status'))
    sys.out('echo kill >/proc/$apid/ctl')
    wait_until(lambda: sys.out('ls -p /net/web').split() == ['clone'])


def test_websocket(sys):
    def handler(ws):
        def msg(m):
            if m == 'bye':
                ws.close(code=1000, reason='done')
            else:
                ws.send('echo:' + m)
        ws.on_message(msg)
    sys.page.route_web_socket('wss://echo.test/', handler)
    out = sys.out("{ echo hello; echo world; echo bye } | dial ws!wss://echo.test/")
    assert out == 'echo:hello\necho:world\n', out
    out = sys.out("{ n=`{read}; echo connect wss://echo.test/ >/net/ws/$n/ctl; cat /net/ws/$n/status; "
                  "echo -n ping >/net/ws/$n/data; echo -n bye >/net/ws/$n/data; "
                  "cat /net/ws/$n/data; echo; cat /net/ws/$n/status } <>/net/ws/clone")
    lines = out.split('\n')
    assert re.match(r'ws \d+ (connecting|open)', lines[0]), out
    assert lines[1] == 'echo:ping', out
    assert re.match(r'ws \d+ closed 1000 done', lines[2]), out
    assert sys.out('ls -p /net/ws').split() == ['clone']


def test_websocket_failure(sys):
    sys.page.route_web_socket('wss://down.test/', lambda ws: ws.close(code=1011, reason='down'))
    r = sys.run('dial ws!wss://down.test/')
    assert 'closed 1011 down' in r['status'], r
    r = sys.run('dial ws!https://down.test/')
    assert 'is not ws or wss' in r['err']


def test_httpfs_mounts_json(sys):
    api(sys.page)
    sys.out('httpfs https://api.test/users.json')
    assert sorted(sys.out('ls -p /n/api.test').split()) == ['a∕b', 'count', 'note', 'users']
    assert sys.out('cat /n/api.test/users/1/name') == 'rob\n'
    assert sys.out('cat /n/api.test/count /n/api.test/note /n/api.test/a∕b') == '2\nnull\ntrue\n'
    assert sys.out('ls -p /n/api.test/users').split() == ['0', '1']
    assert sys.run('echo x >/n/api.test/count')['status'] != ''
    assert sys.out('grep -r ken /n/api.test') == '/n/api.test/users/0/name:ken\n'
    sys.out('httpfs -m /tmp/u https://api.test/users.json')
    assert sys.out('cat /tmp/u/users/0/id') == '1\n'
    r = sys.run('httpfs https://api.test/hello.txt')
    assert 'not JSON' in r['err']
