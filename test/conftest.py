# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Shared fixtures. Every test gets a fresh browser context (so storage is
empty) and fails on any page error or console error."""
import os, pathlib, threading, http.server, functools, time
import pytest
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
CHROMIUM = os.environ.get('CHROMIUM', '/usr/bin/chromium')
FILE_URL = ROOT.joinpath('index.html').as_uri()


@pytest.fixture(scope='session')
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=CHROMIUM)
        yield b
        b.close()


@pytest.fixture(scope='session')
def http_url():
    """Serve the repository over http for tests that need a real origin."""
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    h = functools.partial(Quiet, directory=str(ROOT))
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), h)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield 'http://127.0.0.1:%d/index.html' % srv.server_address[1]
    srv.shutdown()


class Sys:
    """A running system in one page."""

    def __init__(self, page, errors):
        self.page, self.errors = page, errors

    def boot(self, url=FILE_URL, query='test'):
        self.page.goto(url + ('?' + query if query else ''))
        self.page.wait_for_function('window.__t && window.__t.ready', timeout=15000)
        return self

    def reload(self):
        self.page.reload()
        self.page.wait_for_function('window.__t && window.__t.ready', timeout=15000)

    def run(self, cmd):
        """Run a command line in the shell; returns dict out, err, status
        (status is rc style: empty string means success)."""
        return self.page.evaluate('''c => Promise.race([window.__t.run(c),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout running: ' + c)), 10000))])''', cmd)

    def out(self, cmd):
        r = self.run(cmd)
        assert r['err'] == '', 'stderr from %r: %r' % (cmd, r['err'])
        return r['out']

    def screen(self):
        return self.page.evaluate('window.__t.screen()')

    def keys(self, *seq):
        """Type text and press named keys through the real keyboard."""
        for k in seq:
            if k.startswith('<') and k.endswith('>') and len(k) > 2:
                self.page.keyboard.press(k[1:-1])
            else:
                self.page.keyboard.type(k)

    def line(self, text):
        """Type a command line at the prompt, as a user would."""
        self.page.keyboard.type(text)
        self.page.keyboard.press('Enter')


def watch(ctx, pg, errors, route=True):
    """Fail on page errors and console errors; allow no external requests."""
    if route:
        guard(ctx, errors)
    pg.on('pageerror', lambda e: errors.append('pageerror: %s' % e))
    pg.on('console', lambda m: m.type == 'error' and not m.text.startswith(('Failed to load resource', 'Access to fetch at')) and errors.append('console: %s' % m.text))
    pg._errors = errors


def guard(ctx, errors):
    font = pathlib.Path(os.environ.get('PHOSPHOR_VENV', os.path.expanduser('~/.cache/phosphor-venv'))) / 'vt323.woff2'

    def external(route):
        url = route.request.url
        if url.startswith('https://fonts.gstatic.com/') and font.exists():
            route.fulfill(status=200, body=font.read_bytes(), content_type='font/woff2')
        else:
            errors.append('external request: ' + url)
            route.abort()
    ctx.route(lambda u: not (u.startswith('file:') or u.startswith('http://127.0.0.1') or u.startswith('data:') or u.startswith('blob:')), external)


@pytest.fixture
def page(browser):
    ctx = browser.new_context(viewport={'width': 1000, 'height': 700})
    pg = ctx.new_page()
    errors = []
    watch(ctx, pg, errors)
    yield pg
    ctx.close()
    assert not errors, '\n'.join(errors)


@pytest.fixture
def tabs(browser):
    """Two tabs of one browser: same origin, separate systems."""
    ctx = browser.new_context(viewport={'width': 1000, 'height': 700})
    errors = []
    out = []
    for _ in range(2):
        pg = ctx.new_page()
        watch(ctx, pg, errors, route=not out)
        out.append(Sys(pg, errors).boot())
    yield out
    ctx.close()
    assert not errors, '\n'.join(errors)


@pytest.fixture
def sys(page):
    return Sys(page, page._errors).boot()


def wait_until(fn, timeout=5.0, step=0.02):
    end = time.time() + timeout
    while True:
        v = fn()
        if v:
            return v
        if time.time() > end:
            raise AssertionError('timed out waiting')
        time.sleep(step)
