# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

"""The tutorials' sessions, run as printed: a line '% cmd' is typed, the
lines up to the next '%' are the expected output."""
import pathlib
import re

import pytest

DOC = pathlib.Path(__file__).resolve().parent.parent / 'doc'


def sessions(name):
    text = (DOC / name).read_text()
    out = []
    for block in re.findall(r'```session\n(.*?)```', text, re.S):
        steps = []
        for line in block.rstrip('\n').split('\n'):
            if line.startswith('% '):
                steps.append([line[2:], []])
            else:
                steps[-1][1].append(line)
        out.extend(steps)
    return out


@pytest.mark.parametrize('doc', ['namespaces.typ', 'fileserver.typ'])
def test_tutorial_sessions(sys, doc):
    steps = sessions(doc)
    assert steps
    for cmd, want in steps:
        r = sys.run(cmd)
        got = r['out']
        assert got == ''.join(l + '\n' for l in want), (doc, cmd, got, r['err'])
