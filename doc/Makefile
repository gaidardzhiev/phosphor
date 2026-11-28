# Copyright (C) 2026 Ivan Gaydardzhiev
# Licensed under the GPL-3.0-only
# SPDX-License-Identifier: GPL-3.0-only

TYPST ?= typst
ROOT := ..
SRC := $(wildcard *.typ)
PDF := $(SRC:.typ=.pdf)

all: $(PDF)

%.pdf: %.typ
	$(TYPST) compile --root $(ROOT) $< $@

fileserver.pdf: ../src/cmd/fs.js

clean:
	rm -f $(PDF)

.PHONY: all clean
