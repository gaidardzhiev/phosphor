# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""Regression: the boot log is built from local device probing, any key
skips it, and the prompt then appears."""
from conftest import FILE_URL


def test_boot_log_then_skip(page):
    page.goto(FILE_URL)
    page.wait_for_timeout(1500)
    log = page.inner_text('#terminal')
    cores = page.evaluate('Math.min(navigator.hardwareConcurrency||4,64)')
    assert str(cores) in log
    page.keyboard.press('a')
    page.wait_for_selector('#inputline', state='visible', timeout=10000)


def test_boot_is_skipped_on_reload(page):
    page.goto(FILE_URL)
    page.wait_for_timeout(300)
    page.keyboard.press('a')
    page.wait_for_selector('#inputline', state='visible', timeout=10000)
    page.reload()
    page.wait_for_selector('#inputline', state='visible', timeout=10000)
